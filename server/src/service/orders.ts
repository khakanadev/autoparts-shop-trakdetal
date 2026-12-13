// Сценарии заказа. Списание остатков и создание заказа выполняются в одной транзакции:
// при нехватке любой позиции не меняется ничего ("всё или ничего").
import type { Pool, PoolClient } from "pg";
import { newAccessCode, normalizeAccessCode, verifyAccessCode } from "../domain/accessCode.js";
import { MAX_QTY } from "../domain/input.js";
import {
  checkStock, canTransition, orderTotal, parseOrderRequest, returnsStock, type OrderStatus, type StockInfo,
} from "../domain/order.js";

export class DomainError extends Error {
  constructor(public readonly errors: string[], public readonly status = 400) {
    super(errors.join("; "));
  }
}

export async function inTransaction<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export interface PlacedOrder {
  id: number;
  total: number;
  /** Код доступа к заказу: показывается покупателю один раз, в базе остаётся только его хеш */
  accessCode: string;
}

/**
 * Оформление заказа по принципу «всё или ничего». Принцип взят из примера руководителя t26_autoparts
 * (core.py, Shop.place_order; тест test_order_is_all_or_nothing): проверка остатков и списание в одной
 * транзакции, при нехватке любой позиции - откат, отказ с текстом «недостаточно …: на складе …, нужно …».
 * Изменено: PostgreSQL вместо SQLite и блокировка строк остатка SELECT … FOR UPDATE в порядке id вместо
 * общей блокировки процесса Python - работает и между несколькими экземплярами сервера; все позиции
 * проверяются до первой записи, и покупатель получает весь список нехваток, а не первую; сумма считается
 * в копейках целыми числами; каждое списание пишется в журнал stock_movement; ответ на нехватку - 409.
 * input - тело запроса как есть: типы и значения проверяет parseOrderRequest.
 */
export async function placeOrder(pool: Pool, input: unknown): Promise<PlacedOrder> {
  const { order: req, errors } = parseOrderRequest(input);
  if (!req) throw new DomainError(errors);

  return inTransaction(pool, async (c) => {
    // FOR UPDATE блокирует строки остатков до конца транзакции: два покупателя
    // не смогут одновременно купить последнюю единицу. Порядок по id исключает взаимоблокировки.
    const ids = req.items.map((i) => i.partId);
    const r = await c.query<StockInfo>(
      `SELECT p.id AS "partId", p.sku, p.price, s.qty, p.is_active AS "isActive"
       FROM part p JOIN stock s ON s.part_id = p.id
       WHERE p.id = ANY($1::int[]) ORDER BY p.id FOR UPDATE OF s`,
      [ids],
    );
    const stock = new Map(r.rows.map((row) => [row.partId, row]));
    const stockErrors = checkStock(req.items, stock);
    if (stockErrors.length) throw new DomainError(stockErrors, 409);

    // Карточка покупателя находится по телефону и из формы заказа не меняется: иначе любой, кто знает
    // чужой номер, переписал бы имя во всех заказах этого покупателя. Имя, телефон и почта на момент
    // оформления сохраняются в самом заказе. DO UPDATE ничего не меняет - он нужен, чтобы вернуть id.
    const { name, phone } = req.customer;
    const email = req.customer.email ?? null;
    const cust = await c.query<{ id: number }>(
      `INSERT INTO customer (name, phone, email) VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET phone = customer.phone
       RETURNING id`,
      [name, phone, email],
    );
    const access = newAccessCode();
    const order = await c.query<{ id: number }>(
      `INSERT INTO orders (customer_id, vin, customer_name, customer_phone, customer_email, access_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [cust.rows[0].id, req.vin ?? null, name, phone, email, access.hash],
    );
    const orderId = order.rows[0].id;
    for (const line of req.items) {
      const s = stock.get(line.partId)!;
      await c.query("INSERT INTO order_item (order_id, part_id, qty, price) VALUES ($1, $2, $3, $4)",
        [orderId, line.partId, line.qty, s.price]);
      await c.query("UPDATE stock SET qty = qty - $2 WHERE part_id = $1", [line.partId, line.qty]);
      await c.query("INSERT INTO stock_movement (part_id, delta, reason, order_id) VALUES ($1, $2, 'order', $3)",
        [line.partId, -line.qty, orderId]);
    }
    return { id: orderId, total: orderTotal(req.items, stock), accessCode: access.code };
  });
}

export async function changeStatus(pool: Pool, orderId: number, to: OrderStatus): Promise<OrderStatus> {
  return inTransaction(pool, async (c) => {
    const r = await c.query<{ status: OrderStatus }>("SELECT status FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (!r.rows[0]) throw new DomainError([`заказ ${orderId} не найден`], 404);
    const from = r.rows[0].status;
    if (!canTransition(from, to)) throw new DomainError([`переход ${from} -> ${to} запрещён`]);
    await c.query("UPDATE orders SET status = $2 WHERE id = $1", [orderId, to]);
    if (returnsStock(from, to)) {
      const items = await c.query<{ partId: number; qty: number }>(
        `SELECT part_id AS "partId", qty FROM order_item WHERE order_id = $1 ORDER BY part_id`, [orderId]);
      for (const it of items.rows) {
        await c.query("UPDATE stock SET qty = qty + $2 WHERE part_id = $1", [it.partId, it.qty]);
        await c.query("INSERT INTO stock_movement (part_id, delta, reason, order_id) VALUES ($1, $2, 'cancel', $3)",
          [it.partId, it.qty, orderId]);
      }
    }
    return to;
  });
}

/** Приход или корректировка остатка с записью в журнал движения. */
export async function adjustStock(pool: Pool, partId: number, delta: unknown, reason: "receipt" | "adjust") {
  if (typeof delta !== "number" || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_QTY) {
    throw new DomainError([`изменение остатка - ненулевое целое число от -${MAX_QTY} до ${MAX_QTY}`]);
  }
  return inTransaction(pool, async (c) => {
    const r = await c.query<{ qty: number }>("SELECT qty FROM stock WHERE part_id = $1 FOR UPDATE", [partId]);
    if (!r.rows[0]) throw new DomainError([`товар ${partId} не найден`], 404);
    if (r.rows[0].qty + delta < 0) {
      throw new DomainError([`остаток не может стать отрицательным: сейчас ${r.rows[0].qty}`]);
    }
    await c.query("UPDATE stock SET qty = qty + $2 WHERE part_id = $1", [partId, delta]);
    await c.query("INSERT INTO stock_movement (part_id, delta, reason) VALUES ($1, $2, $3)", [partId, delta, reason]);
    return r.rows[0].qty + delta;
  });
}

export async function listOrders(pool: Pool, status?: OrderStatus) {
  const r = await pool.query(
    `SELECT o.id, o.status, o.vin, o.created_at AS "createdAt", o.customer_name AS customer, o.customer_phone AS phone,
            SUM(oi.qty * oi.price)::numeric(12,2) AS total, SUM(oi.qty)::int AS units
     FROM orders o JOIN order_item oi ON oi.order_id = o.id
     WHERE $1::text IS NULL OR o.status = $1
     GROUP BY o.id ORDER BY o.id DESC LIMIT 200`,
    [status ?? null],
  );
  return r.rows;
}

/**
 * Заказ для покупателя - только с верным кодом доступа. Без кода, с чужим кодом и для несуществующего
 * номера результат одинаковый (null), поэтому перебором номеров нельзя узнать даже то, что заказ есть.
 * Персональные данные читаются из базы только после проверки кода.
 */
export async function getOrderByCode(pool: Pool, id: number, code: unknown) {
  if (normalizeAccessCode(code) === null) return null;
  const r = await pool.query<{ hash: string | null }>("SELECT access_hash AS hash FROM orders WHERE id = $1", [id]);
  if (!verifyAccessCode(code, r.rows[0]?.hash)) return null;
  return getOrder(pool, id);
}

/** Заказ целиком, без проверки кода: для администратора и для внутренних сценариев. */
export async function getOrder(pool: Pool, id: number) {
  const o = await pool.query(
    `SELECT o.id, o.status, o.vin, o.created_at AS "createdAt",
            o.customer_name AS customer, o.customer_phone AS phone, o.customer_email AS email
     FROM orders o WHERE o.id = $1`, [id]);
  if (!o.rows[0]) return null;
  const items = await pool.query(
    `SELECT p.id AS "partId", p.sku, p.name, oi.qty, oi.price
     FROM order_item oi JOIN part p ON p.id = oi.part_id WHERE oi.order_id = $1 ORDER BY p.sku`, [id]);
  return { ...o.rows[0], items: items.rows };
}
