import { cardHash, fitsToText, sortFits, type Card, type CardInput } from "./card.js";

export interface OneCItem {
  Артикул?: unknown;
  Наименование?: unknown;
  Категория?: unknown;
  Производитель?: unknown;
  Цена?: unknown;
  Описание?: unknown;
  ПометкаУдаления?: unknown;
}

export interface OneCCard {
  Артикул: string;
  Наименование: string;
  НаименованиеПолное: string;
  Категория: string;
  Производитель: string;
  Марка: string;
  Цена: number;
  Описание: string;
  ПометкаУдаления: boolean;
  Остаток: number;
  Хеш: string;
}

export const UNIVERSAL_MAKE = "Универсальная";

const makesOf = (c: Card) => [...new Set(sortFits(c.fits).map((f) => f.make))];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function oneCName(c: Card): string {
  const makes = makesOf(c);
  return `${c.name} ${c.brand}${makes.length ? ` (${makes.join(", ")})` : ""}`;
}

export function siteName(name1c: string, brand: string): string {
  const name = name1c.trim();
  if (!brand.trim()) return name;
  const m = name.match(new RegExp(`^(.*\\S)\\s+${escapeRe(brand.trim())}(?:\\s+\\([^()]*\\))?$`));
  return m ? m[1] : name;
}

export function oneCDescription(c: Card): string {
  const parts: string[] = [];
  if (c.fits.length) parts.push(`Применимость: ${fitsToText(c.fits, ", ")}`);
  if (c.oem) parts.push(`OEM: ${c.oem}`);
  return parts.join(". ");
}

export function parseDescription(description: string): { fits: string; oem: string | null } {
  const d = description ?? "";
  const oem = d.match(/OEM:\s*(\S+)/i)?.[1].replace(/[.,;]+$/, "") ?? null;
  let fits = "";
  const i = d.search(/Применимость:/i);
  if (i >= 0) {
    fits = d.slice(i + "Применимость:".length).split(/OEM:|\r?\n/i)[0];
    fits = fits.trim().replace(/[\s.;,]+$/, "");
    if (fits === "—" || fits === "-") fits = "";
  }
  return { fits, oem: oem || null };
}

export function toOneC(c: Card, qty: number): OneCCard {
  const makes = makesOf(c);
  return {
    Артикул: c.sku,
    Наименование: oneCName(c),
    НаименованиеПолное: `${c.name}, ${c.brand}, арт. ${c.sku}`,
    Категория: c.category,
    Производитель: c.brand,
    Марка: makes.length === 1 ? makes[0] : UNIVERSAL_MAKE,
    Цена: c.price,
    Описание: oneCDescription(c),
    ПометкаУдаления: !c.active,
    Остаток: qty,
    Хеш: cardHash(c),
  };
}

export function fromOneC(item: OneCItem, known?: Card): CardInput {
  const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
  const brand = item.Производитель === undefined && known ? known.brand : str(item.Производитель);
  const desc = item.Описание === undefined && known
    ? { fits: fitsToText(known.fits), oem: known.oem }
    : parseDescription(str(item.Описание));
  const price = Number(item.Цена);
  return {
    sku: item.Артикул,
    name: siteName(str(item.Наименование), brand),
    category: item.Категория,
    brand,
    oem: desc.oem,
    price: Number.isFinite(price) && price > 0 ? price : (known?.price ?? 0),
    fits: desc.fits,
    active: item.ПометкаУдаления !== true,
  };
}
