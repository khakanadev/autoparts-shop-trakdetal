// Карточка товара: то, что редактируется в админке и в 1С (остаток сюда не входит - его ведёт сайт).
// Хеш карточки показывает, менялась ли она после последней синхронизации с 1С.
import { createHash } from "node:crypto";
import { SKU, parseFits, type Directory, type Fit } from "./priceList.js";

export interface Card {
  sku: string;
  name: string;
  category: string;
  brand: string;
  oem: string | null;
  price: number;
  active: boolean;
  fits: Fit[];
}

/** Данные карточки в том виде, как они приходят из формы или из 1С: ещё не проверены. */
export interface CardInput {
  sku: unknown;
  name: unknown;
  category: unknown;
  brand: unknown;
  oem?: unknown;
  price: unknown;
  /** Применимость строкой: "Volvo FH 2012-2020|Scania R 2010-" (допускаются разделители | ; ,) */
  fits?: unknown;
  active?: unknown;
}

/** Предел столбца NUMERIC(10, 2) */
export const MAX_PRICE = 99_999_999.99;

export function fitText(f: Fit): string {
  const years = f.yearFrom === null && f.yearTo === null ? "" : ` ${f.yearFrom ?? ""}-${f.yearTo ?? ""}`;
  return `${f.make} ${f.model}${years}`;
}

export function sortFits(fits: Fit[]): Fit[] {
  return [...fits].sort((a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model));
}

export function fitsToText(fits: Fit[], separator = "|"): string {
  return sortFits(fits).map(fitText).join(separator);
}

/** Хеш не зависит от порядка применимости и формы записи цены. */
export function cardHash(c: Card): string {
  const data = [c.sku, c.name, c.category, c.brand, c.oem ?? "", c.price.toFixed(2), c.active, sortFits(c.fits).map(fitText)];
  return createHash("sha1").update(JSON.stringify(data)).digest("hex");
}

const text = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

function toPrice(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  const s = text(v).replace(",", ".");
  return /^\d{1,8}(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

export function validateCard(input: CardInput, dir: Directory, now: Date = new Date()): { card?: Card; errors: string[] } {
  const errors: string[] = [];
  const sku = text(input.sku).toUpperCase();
  const name = text(input.name);
  const category = text(input.category);
  const brand = text(input.brand);
  const oem = text(input.oem);

  if (!SKU.test(sku)) errors.push(`артикул "${text(input.sku)}": 3-32 символа, латиница, цифры и дефис`);
  if (name.length < 3) errors.push("пустое или слишком короткое наименование");
  if (name.length > 200) errors.push("наименование длиннее 200 символов");
  if (!category) errors.push("не указана категория");
  if (!brand) errors.push("не указан производитель");

  const price = toPrice(input.price);
  if (price === null) errors.push(`цена "${text(input.price)}" не является числом`);
  else if (price <= 0) errors.push("цена должна быть больше нуля");
  else if (price > MAX_PRICE) errors.push("слишком большая цена");

  const parsed = parseFits(text(input.fits).split(/[|;,]/).join("|"), now);
  errors.push(...parsed.errors);
  const fits: Fit[] = [];
  const seen = new Set<string>();
  for (const f of parsed.fits) {
    const models = dir.models.get(f.make);
    if (!models) errors.push(`неизвестная марка "${f.make}"`);
    else if (!models.has(f.model)) errors.push(`у марки ${f.make} нет модели "${f.model}"`);
    // одна модель - одна строка применимости (так устроена таблица fitment)
    const key = `${f.make}\u0000${f.model}`;
    if (!seen.has(key)) {
      seen.add(key);
      fits.push(f);
    }
  }

  if (errors.length) return { errors };
  return {
    errors,
    card: { sku, name, category, brand, oem: oem || null, price: price!, active: input.active !== false, fits },
  };
}
