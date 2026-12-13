// Запросы к каталогу. Значения передаются только параметрами ($1, $2...), без склейки строк.
import type { Pool, PoolClient } from "pg";
import type { Directory } from "../domain/priceList.js";

export type Db = Pool | PoolClient;

export interface PartFilter {
  text?: string;
  categoryId?: number;
  makeId?: number;
  modelId?: number;
  year?: number;
  inStock?: boolean;
  includeInactive?: boolean;
  limit?: number;
}

export interface PartRow {
  id: number;
  sku: string;
  name: string;
  category: string;
  categoryId: number;
  brand: string;
  oemNumber: string | null;
  price: number;
  qty: number;
  minQty: number;
  isActive: boolean;
  fits: string[];
  /** Применимость в формате формы и прайс-листа: "Volvo FH 2012-2020|Scania R" */
  fitsText: string;
}

const PART_SELECT = `
  SELECT p.id, p.sku, p.name, c.name AS category, p.category_id AS "categoryId", p.brand,
         p.oem_number AS "oemNumber", p.price, s.qty, s.min_qty AS "minQty", p.is_active AS "isActive",
         COALESCE((
           SELECT array_agg(mk.name || ' ' || md.name || CASE
                    WHEN f2.year_from IS NULL AND f2.year_to IS NULL THEN ', все годы'
                    WHEN f2.year_to IS NULL THEN ', с ' || f2.year_from || ' г.'
                    WHEN f2.year_from IS NULL THEN ', до ' || f2.year_to || ' г.'
                    ELSE ', ' || f2.year_from || '–' || f2.year_to || ' гг.' END
                  ORDER BY mk.name, md.name)
           FROM fitment f2 JOIN model md ON md.id = f2.model_id JOIN make mk ON mk.id = md.make_id
           WHERE f2.part_id = p.id), '{}') AS fits,
         COALESCE((
           SELECT string_agg(mk.name || ' ' || md.name || CASE
                    WHEN f3.year_from IS NULL AND f3.year_to IS NULL THEN ''
                    ELSE ' ' || COALESCE(f3.year_from::text, '') || '-' || COALESCE(f3.year_to::text, '') END,
                  '|' ORDER BY mk.name, md.name)
           FROM fitment f3 JOIN model md ON md.id = f3.model_id JOIN make mk ON mk.id = md.make_id
           WHERE f3.part_id = p.id), '') AS "fitsText"
  FROM part p
  JOIN category c ON c.id = p.category_id
  JOIN stock s ON s.part_id = p.id`;

export async function findParts(db: Db, f: PartFilter): Promise<PartRow[]> {
  const where: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    args.push(value);
    where.push(sql.replace("?", `$${args.length}`));
  };
  if (!f.includeInactive) where.push("p.is_active");
  if (f.text) {
    args.push(`%${f.text.trim().toLowerCase()}%`);
    const n = `$${args.length}`;
    where.push(`(lower(p.name) LIKE ${n} OR lower(p.sku) LIKE ${n} OR lower(coalesce(p.oem_number, '')) LIKE ${n})`);
  }
  if (f.categoryId) add("p.category_id = ?", f.categoryId);
  if (f.inStock) where.push("s.qty > 0");
  if (f.makeId || f.modelId || f.year) {
    const fit: string[] = [];
    if (f.modelId) {
      args.push(f.modelId);
      fit.push(`f.model_id = $${args.length}`);
    }
    if (f.makeId) {
      args.push(f.makeId);
      fit.push(`md.make_id = $${args.length}`);
    }
    if (f.year) {
      // условие на годы с открытыми границами - как в find_parts примера руководителя t26_autoparts
      args.push(f.year);
      const n = `$${args.length}`;
      fit.push(`(f.year_from IS NULL OR f.year_from <= ${n}) AND (f.year_to IS NULL OR f.year_to >= ${n})`);
    }
    where.push(`EXISTS (SELECT 1 FROM fitment f JOIN model md ON md.id = f.model_id
                        WHERE f.part_id = p.id AND ${fit.join(" AND ")})`);
  }
  args.push(Math.min(f.limit ?? 200, 500));
  const sql = `${PART_SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""}
               ORDER BY c.name, p.name LIMIT $${args.length}`;
  return (await db.query<PartRow>(sql, args)).rows;
}

export async function getPart(db: Db, id: number): Promise<PartRow | null> {
  const r = await db.query<PartRow>(`${PART_SELECT} WHERE p.id = $1`, [id]);
  return r.rows[0] ?? null;
}

export async function listMakes(db: Db) {
  return (await db.query<{ id: number; name: string }>("SELECT id, name FROM make ORDER BY name")).rows;
}

export async function listModels(db: Db, makeId?: number) {
  const r = await db.query<{ id: number; makeId: number; name: string }>(
    `SELECT id, make_id AS "makeId", name FROM model
     WHERE $1::int IS NULL OR make_id = $1 ORDER BY name`,
    [makeId ?? null],
  );
  return r.rows;
}

export async function listCategories(db: Db) {
  return (await db.query<{ id: number; name: string }>("SELECT id, name FROM category ORDER BY name")).rows;
}

export async function wmiMap(db: Db): Promise<Record<string, string>> {
  const r = await db.query<{ code: string; make: string }>(
    "SELECT w.code, m.name AS make FROM wmi w JOIN make m ON m.id = w.make_id",
  );
  return Object.fromEntries(r.rows.map((x) => [x.code, x.make]));
}

export async function loadDirectory(db: Db): Promise<Directory> {
  const cats = await listCategories(db);
  const r = await db.query<{ make: string; model: string }>(
    "SELECT mk.name AS make, md.name AS model FROM model md JOIN make mk ON mk.id = md.make_id",
  );
  const models = new Map<string, Set<string>>();
  for (const { make, model } of r.rows) {
    if (!models.has(make)) models.set(make, new Set());
    models.get(make)!.add(model);
  }
  return { categories: new Set(cats.map((c) => c.name)), models };
}

export async function updatePart(
  db: Db,
  id: number,
  patch: { price?: number; isActive?: boolean; minQty?: number },
): Promise<boolean> {
  const r = await db.query(
    `UPDATE part SET price = COALESCE($2, price), is_active = COALESCE($3, is_active) WHERE id = $1`,
    [id, patch.price ?? null, patch.isActive ?? null],
  );
  if (patch.minQty !== undefined) {
    await db.query("UPDATE stock SET min_qty = $2 WHERE part_id = $1", [id, patch.minQty]);
  }
  return (r.rowCount ?? 0) > 0;
}
