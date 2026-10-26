// Загрузка прайс-листа поставщика: корректные строки обновляют каталог и остатки,
// отклонённые сохраняются в import_rejected вместе с причиной.
import type { Pool } from "pg";
import { parsePriceList } from "../domain/priceList.js";
import { loadDirectory } from "../repository/catalog.js";
import { inTransaction } from "./orders.js";

export interface ImportResult {
  accepted: number;
  created: number;
  rejected: number;
}

export async function importPriceList(pool: Pool, sourceName: string, text: string, now = new Date()): Promise<ImportResult> {
  const dir = await loadDirectory(pool);
  const { valid, rejected } = parsePriceList(text, dir, now);
  let created = 0;

  await inTransaction(pool, async (c) => {
    for (const row of valid) {
      const r = await c.query<{ id: number; inserted: boolean }>(
        `INSERT INTO part (sku, name, category_id, brand, oem_number, price)
         VALUES ($1, $2, (SELECT id FROM category WHERE name = $3), $4, $5, $6)
         ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, category_id = EXCLUDED.category_id,
           brand = EXCLUDED.brand, oem_number = EXCLUDED.oem_number, price = EXCLUDED.price, is_active = TRUE
         RETURNING id, (xmax = 0) AS inserted`,
        [row.sku, row.name, row.category, row.brand, row.oem, row.price],
      );
      const { id, inserted } = r.rows[0];
      if (inserted) created++;

      // Остаток из прайс-листа - это фактическое наличие у поставщика: фиксируем разницу как приход
      const old = await c.query<{ qty: number }>("SELECT qty FROM stock WHERE part_id = $1 FOR UPDATE", [id]);
      const before = old.rows[0]?.qty ?? 0;
      await c.query(
        `INSERT INTO stock (part_id, qty) VALUES ($1, $2) ON CONFLICT (part_id) DO UPDATE SET qty = EXCLUDED.qty`,
        [id, row.qty],
      );
      if (row.qty !== before) {
        await c.query("INSERT INTO stock_movement (part_id, delta, reason) VALUES ($1, $2, 'receipt')",
          [id, row.qty - before]);
      }

      await c.query("DELETE FROM fitment WHERE part_id = $1", [id]);
      for (const f of row.fits) {
        await c.query(
          `INSERT INTO fitment (part_id, model_id, year_from, year_to)
           SELECT $1, md.id, $4, $5 FROM model md JOIN make mk ON mk.id = md.make_id
           WHERE mk.name = $2 AND md.name = $3
           ON CONFLICT (part_id, model_id) DO NOTHING`,
          [id, f.make, f.model, f.yearFrom, f.yearTo],
        );
      }
    }
    for (const rej of rejected) {
      await c.query("INSERT INTO import_rejected (source_file, line_no, raw, reason) VALUES ($1, $2, $3, $4)",
        [sourceName, rej.lineNo, rej.raw, rej.reason]);
    }
  });

  return { accepted: valid.length, created, rejected: rejected.length };
}
