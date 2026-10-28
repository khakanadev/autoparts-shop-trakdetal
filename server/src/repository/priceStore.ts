// Хранилище для загрузки прайс-листа. Сервису нужны три операции: справочники для сверки,
// запись корректной строки и запись отклонённой. Реализаций две: PostgreSQL и в памяти (для тестов).
import type { Pool, PoolClient } from "pg";
import type { Directory, PriceRow, RejectedRow } from "../domain/priceList.js";
import { loadDirectory } from "./catalog.js";

export interface PriceStoreTx {
  /** Добавляет или обновляет товар по артикулу; created = true, если товар новый. */
  upsertPart(row: PriceRow): Promise<{ created: boolean }>;
  saveRejected(source: string, rej: RejectedRow): Promise<void>;
}

export interface PriceStore {
  directory(): Promise<Directory>;
  /** Все записи одной загрузки выполняются вместе: при сбое не остаётся половины прайс-листа. */
  transaction<T>(fn: (tx: PriceStoreTx) => Promise<T>): Promise<T>;
}

class PgPriceStoreTx implements PriceStoreTx {
  constructor(private c: PoolClient) {}

  async upsertPart(row: PriceRow) {
    const c = this.c;
    const r = await c.query<{ id: number; inserted: boolean }>(
      `INSERT INTO part (sku, name, category_id, brand, oem_number, price)
       VALUES ($1, $2, (SELECT id FROM category WHERE name = $3), $4, $5, $6)
       ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, category_id = EXCLUDED.category_id,
         brand = EXCLUDED.brand, oem_number = EXCLUDED.oem_number, price = EXCLUDED.price, is_active = TRUE
       RETURNING id, (xmax = 0) AS inserted`,
      [row.sku, row.name, row.category, row.brand, row.oem, row.price],
    );
    const { id, inserted } = r.rows[0];

    // Остаток из прайс-листа - фактическое наличие: разницу фиксируем в журнале как приход
    const old = await c.query<{ qty: number }>("SELECT qty FROM stock WHERE part_id = $1 FOR UPDATE", [id]);
    const before = old.rows[0]?.qty ?? 0;
    await c.query(
      "INSERT INTO stock (part_id, qty) VALUES ($1, $2) ON CONFLICT (part_id) DO UPDATE SET qty = EXCLUDED.qty",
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
    return { created: inserted };
  }

  async saveRejected(source: string, rej: RejectedRow) {
    await this.c.query("INSERT INTO import_rejected (source_file, line_no, raw, reason) VALUES ($1, $2, $3, $4)",
      [source, rej.lineNo, rej.raw, rej.reason]);
  }
}

export class PgPriceStore implements PriceStore {
  constructor(private pool: Pool) {}

  directory() {
    return loadDirectory(this.pool);
  }

  async transaction<T>(fn: (tx: PriceStoreTx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(new PgPriceStoreTx(client));
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}

/** Хранилище в памяти: сервис проверяется без базы, а поведение совпадает с PostgreSQL. */
export class InMemoryPriceStore implements PriceStore, PriceStoreTx {
  parts = new Map<string, PriceRow>();
  rejected: (RejectedRow & { source: string })[] = [];

  constructor(private dir: Directory) {}

  async directory() {
    return this.dir;
  }

  async transaction<T>(fn: (tx: PriceStoreTx) => Promise<T>): Promise<T> {
    // имитация отката: при ошибке возвращаем состояние до начала загрузки
    const parts = new Map(this.parts);
    const rejected = [...this.rejected];
    try {
      return await fn(this);
    } catch (err) {
      this.parts = parts;
      this.rejected = rejected;
      throw err;
    }
  }

  async upsertPart(row: PriceRow) {
    const created = !this.parts.has(row.sku);
    this.parts.set(row.sku, row);
    return { created };
  }

  async saveRejected(source: string, rej: RejectedRow) {
    this.rejected.push({ ...rej, source });
  }
}
