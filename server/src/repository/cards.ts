// Карточки товаров целиком (с категорией и применимостью) и состояние обмена с 1С.
import type { Card } from "../domain/card.js";
import type { Fit } from "../domain/priceList.js";
import type { Db } from "./catalog.js";

export interface StoredCard {
  id: number;
  card: Card;
  /** Хеш карточки на момент последней синхронизации с 1С; null - с 1С ещё не согласована. */
  syncHash: string | null;
  qty: number;
}

/** Карточки по артикулам (без списка - все). Ключ результата - артикул. */
export async function loadCards(db: Db, skus?: string[]): Promise<Map<string, StoredCard>> {
  const r = await db.query<{
    id: number; sku: string; name: string; category: string; brand: string; oem: string | null;
    price: number; active: boolean; syncHash: string | null; qty: number | null; fits: Fit[];
  }>(
    `SELECT p.id, p.sku, p.name, c.name AS category, p.brand, p.oem_number AS oem, p.price,
            p.is_active AS active, p.sync_hash AS "syncHash", s.qty,
            COALESCE(json_agg(json_build_object('make', mk.name, 'model', md.name,
                                                'yearFrom', f.year_from, 'yearTo', f.year_to))
                     FILTER (WHERE f.part_id IS NOT NULL), '[]') AS fits
     FROM part p
     JOIN category c ON c.id = p.category_id
     LEFT JOIN stock s ON s.part_id = p.id
     LEFT JOIN fitment f ON f.part_id = p.id
     LEFT JOIN model md ON md.id = f.model_id
     LEFT JOIN make mk ON mk.id = md.make_id
     WHERE $1::text[] IS NULL OR p.sku = ANY($1)
     GROUP BY p.id, c.name, s.qty
     ORDER BY p.sku`,
    [skus ?? null],
  );
  return new Map(r.rows.map((x) => [x.sku, {
    id: x.id,
    syncHash: x.syncHash,
    qty: x.qty ?? 0,
    card: { sku: x.sku, name: x.name, category: x.category, brand: x.brand, oem: x.oem, price: x.price, active: x.active, fits: x.fits },
  }]));
}

/**
 * Добавляет или обновляет товар по артикулу вместе с применимостью. Остаток не трогает:
 * новому товару заводится строка остатка с initialQty (приход пишется в журнал движения).
 * Категория, которой ещё нет, создаётся - так в каталог попадают новые группы из 1С.
 */
export async function saveCard(
  db: Db,
  card: Card,
  opts: { initialQty?: number; minQty?: number } = {},
): Promise<{ id: number; created: boolean }> {
  await db.query("INSERT INTO category (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [card.category]);
  const r = await db.query<{ id: number; inserted: boolean }>(
    `INSERT INTO part (sku, name, category_id, brand, oem_number, price, is_active)
     VALUES ($1, $2, (SELECT id FROM category WHERE name = $3), $4, $5, $6, $7)
     ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, category_id = EXCLUDED.category_id,
       brand = EXCLUDED.brand, oem_number = EXCLUDED.oem_number, price = EXCLUDED.price, is_active = EXCLUDED.is_active
     RETURNING id, (xmax = 0) AS inserted`,
    [card.sku, card.name, card.category, card.brand, card.oem, card.price, card.active],
  );
  const { id, inserted } = r.rows[0];

  const qty = inserted ? (opts.initialQty ?? 0) : 0;
  await db.query("INSERT INTO stock (part_id, qty) VALUES ($1, $2) ON CONFLICT (part_id) DO NOTHING", [id, qty]);
  if (qty > 0) await db.query("INSERT INTO stock_movement (part_id, delta, reason) VALUES ($1, $2, 'receipt')", [id, qty]);
  if (opts.minQty !== undefined) await db.query("UPDATE stock SET min_qty = $2 WHERE part_id = $1", [id, opts.minQty]);

  await db.query("DELETE FROM fitment WHERE part_id = $1", [id]);
  for (const f of card.fits) {
    await db.query(
      `INSERT INTO fitment (part_id, model_id, year_from, year_to)
       SELECT $1, md.id, $4, $5 FROM model md JOIN make mk ON mk.id = md.make_id
       WHERE mk.name = $2 AND md.name = $3
       ON CONFLICT (part_id, model_id) DO NOTHING`,
      [id, f.make, f.model, f.yearFrom, f.yearTo],
    );
  }
  return { id, created: inserted };
}

export async function setSyncHash(db: Db, sku: string, hash: string): Promise<void> {
  await db.query("UPDATE part SET sync_hash = $2 WHERE sku = $1", [sku, hash]);
}

export async function logOneC(db: Db, sku: string, direction: "from1c" | "to1c", action: string): Promise<void> {
  await db.query("INSERT INTO onec_log (sku, direction, action) VALUES ($1, $2, $3)", [sku, direction, action]);
}

export async function touchOneC(db: Db, errors: unknown[]): Promise<void> {
  await db.query(
    `INSERT INTO onec_state (id, last_seen_at, last_errors) VALUES (1, now(), $1)
     ON CONFLICT (id) DO UPDATE SET last_seen_at = now(), last_errors = EXCLUDED.last_errors`,
    [JSON.stringify(errors)],
  );
}

export async function oneCState(db: Db) {
  const s = await db.query<{ lastSeenAt: Date | null; errors: unknown[] }>(
    `SELECT last_seen_at AS "lastSeenAt", last_errors AS errors FROM onec_state WHERE id = 1`,
  );
  const log = await db.query<{ id: number; sku: string; direction: string; action: string; createdAt: Date }>(
    `SELECT id, sku, direction, action, created_at AS "createdAt" FROM onec_log ORDER BY id DESC LIMIT 50`,
  );
  return { lastSeenAt: s.rows[0]?.lastSeenAt ?? null, errors: s.rows[0]?.errors ?? [], log: log.rows };
}
