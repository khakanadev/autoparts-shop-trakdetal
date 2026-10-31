// Запросы для отчётов: группировка, соединение, фильтр по времени (методичка 4, задание).
import type { SummaryRow } from "../domain/summary.js";
import type { Db } from "./catalog.js";

export async function salesByCategory(db: Db) {
  return (await db.query("SELECT * FROM v_sales_by_category ORDER BY revenue DESC, category")).rows;
}

export async function lowStock(db: Db) {
  return (await db.query("SELECT * FROM v_low_stock ORDER BY qty, sku")).rows;
}

export async function salesByDay(db: Db, days = 30) {
  const r = await db.query(
    `SELECT to_char(date_trunc('day', o.created_at), 'YYYY-MM-DD') AS day,
            COUNT(DISTINCT o.id)::int AS orders, SUM(oi.qty * oi.price)::numeric(12,2) AS revenue
     FROM orders o JOIN order_item oi ON oi.order_id = o.id
     WHERE o.status <> 'cancelled' AND o.created_at >= now() - make_interval(days => $1)
     GROUP BY 1 ORDER BY 1`,
    [days],
  );
  return r.rows;
}

export async function topParts(db: Db, limit = 10) {
  const r = await db.query(
    `SELECT p.sku, p.name, SUM(oi.qty)::int AS units, SUM(oi.qty * oi.price)::numeric(12,2) AS revenue
     FROM order_item oi JOIN orders o ON o.id = oi.order_id JOIN part p ON p.id = oi.part_id
     WHERE o.status <> 'cancelled'
     GROUP BY p.id ORDER BY units DESC, p.sku LIMIT $1`,
    [limit],
  );
  return r.rows;
}

export async function rejectedImports(db: Db, limit = 50) {
  const r = await db.query(
    `SELECT id, source_file AS "sourceFile", line_no AS "lineNo", raw, reason, created_at AS "createdAt"
     FROM import_rejected ORDER BY id DESC LIMIT $1`,
    [limit],
  );
  return r.rows;
}

/** LEFT JOIN: позиция без продаж тоже попадает в сводку - с нулём. */
export async function stockSummary(db: Db): Promise<SummaryRow[]> {
  const r = await db.query<SummaryRow>(
    `SELECT p.sku, p.name, c.name AS category, s.qty, s.min_qty AS "minQty", COALESCE(sold.units, 0)::int AS sold
     FROM part p
     JOIN category c ON c.id = p.category_id
     JOIN stock s ON s.part_id = p.id
     LEFT JOIN (
       SELECT oi.part_id, SUM(oi.qty) AS units
       FROM order_item oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status IN ('shipped', 'completed')
       GROUP BY oi.part_id
     ) sold ON sold.part_id = p.id
     WHERE p.is_active
     ORDER BY p.sku`,
  );
  return r.rows;
}

export async function stockMovements(db: Db, partId: number) {
  const r = await db.query(
    `SELECT id, delta, reason, order_id AS "orderId", created_at AS "createdAt"
     FROM stock_movement WHERE part_id = $1 ORDER BY id DESC LIMIT 100`,
    [partId],
  );
  return r.rows;
}
