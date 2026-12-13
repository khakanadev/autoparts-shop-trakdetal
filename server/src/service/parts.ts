// Создание и правка карточки товара из админки. В 1С изменения уйдут сами при следующем обмене:
// хеш карточки перестанет совпадать с последним согласованным.
import type { Pool } from "pg";
import { validateCard, type CardInput } from "../domain/card.js";
import { MAX_QTY } from "../domain/input.js";
import { loadDirectory } from "../repository/catalog.js";
import { saveCard } from "../repository/cards.js";
import { DomainError, inTransaction } from "./orders.js";

export interface PartForm extends Omit<CardInput, "active"> {
  isActive?: unknown;
  qty?: unknown;
  minQty?: unknown;
}

/** Остаток из формы: поле ввода присылает строку, поэтому число из строки допускается. */
const intOrUndefined = (v: unknown, what: string, errors: string[]) => {
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > MAX_QTY) errors.push(`${what} - целое число от 0 до ${MAX_QTY}`);
  return n;
};

export async function createPart(pool: Pool, form: PartForm): Promise<number> {
  return inTransaction(pool, async (c) => {
    const { card, errors } = validateCard({ ...form, active: form.isActive !== false }, await loadDirectory(c));
    const qty = intOrUndefined(form.qty, "начальный остаток", errors);
    const minQty = intOrUndefined(form.minQty, "минимальный остаток", errors);
    if (!card || errors.length) throw new DomainError(errors);
    const exists = await c.query("SELECT 1 FROM part WHERE sku = $1", [card.sku]);
    if (exists.rowCount) throw new DomainError([`товар с артикулом ${card.sku} уже есть`], 409);
    return (await saveCard(c, card, { initialQty: qty, minQty })).id;
  });
}

/** Артикул - ключ обмена с 1С, поэтому при правке он не меняется. */
export async function editPart(pool: Pool, id: number, form: PartForm): Promise<boolean> {
  return inTransaction(pool, async (c) => {
    const cur = await c.query<{ sku: string; active: boolean }>(
      "SELECT sku, is_active AS active FROM part WHERE id = $1 FOR UPDATE", [id]);
    if (!cur.rowCount) return false;
    const { sku, active } = cur.rows[0];
    const { card, errors } = validateCard(
      { ...form, sku, active: form.isActive === undefined ? active : form.isActive !== false },
      await loadDirectory(c),
    );
    const minQty = intOrUndefined(form.minQty, "минимальный остаток", errors);
    if (!card || errors.length) throw new DomainError(errors);
    await saveCard(c, card, { minQty });
    return true;
  });
}
