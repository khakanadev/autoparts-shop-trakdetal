// Запросы для отчётов: группировка, соединение, фильтр по времени (методичка 4, задание).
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

export async function stockMovements(db: Db, partId: number) {
  const r = await db.query(
    `SELECT id, delta, reason, order_id AS "orderId", created_at AS "createdAt"
     FROM stock_movement WHERE part_id = $1 ORDER BY id DESC LIMIT 100`,
    [partId],
  );
  return r.rows;
}
