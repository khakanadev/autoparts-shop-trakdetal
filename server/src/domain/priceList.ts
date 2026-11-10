// Разбор и проверка прайс-листа поставщика (CSV, разделитель ";").
// Формат: sku;name;category;brand;oem;price;qty;fits
// fits: "Volvo FH 2012-2020|Scania R 2010-" (год "по" можно не указывать)

export interface Fit {
  make: string;
  model: string;
  yearFrom: number | null;
  yearTo: number | null;
}

export interface PriceRow {
  lineNo: number;
  sku: string;
  name: string;
  category: string;
  brand: string;
  oem: string | null;
  price: number;
  qty: number;
  fits: Fit[];
}

export interface RejectedRow {
  lineNo: number;
  raw: string;
  reason: string;
}

/** Справочники, по которым сверяется строка: категории и модели по маркам. */
export interface Directory {
  categories: Set<string>;
  models: Map<string, Set<string>>;
}

export const HEADER = ["sku", "name", "category", "brand", "oem", "price", "qty", "fits"];
export const SKU = /^[A-Z0-9][A-Z0-9-]{2,31}$/;
const PRICE = /^\d{1,8}([.,]\d{1,2})?$/;
const QTY = /^\d{1,6}$/;
const MIN_YEAR = 1950;

export function parseFits(text: string, now: Date = new Date()): { fits: Fit[]; errors: string[] } {
  const fits: Fit[] = [];
  const errors: string[] = [];
  const maxYear = now.getFullYear() + 1;
  for (const chunk of text.split("|").map((s) => s.trim()).filter(Boolean)) {
    const m = chunk.match(/^(.+?)\s+(\S+)(?:\s+(\d{4})?-(\d{4})?)?$/);
    if (!m) {
      errors.push(`применимость "${chunk}": ожидается "Марка Модель ГГГГ-ГГГГ"`);
      continue;
    }
    const yearFrom = m[3] ? Number(m[3]) : null;
    const yearTo = m[4] ? Number(m[4]) : null;
    for (const y of [yearFrom, yearTo]) {
      if (y !== null && (y < MIN_YEAR || y > maxYear)) errors.push(`год ${y} вне диапазона ${MIN_YEAR}-${maxYear}`);
    }
    if (yearFrom !== null && yearTo !== null && yearTo < yearFrom) {
      errors.push(`применимость "${chunk}": год окончания раньше года начала`);
    }
    fits.push({ make: m[1], model: m[2], yearFrom, yearTo });
  }
  return { fits, errors };
}

export function validateRow(cells: string[], lineNo: number, dir: Directory, now: Date = new Date()): {
  row?: PriceRow;
  errors: string[];
} {
  const errors: string[] = [];
  if (cells.length !== HEADER.length) {
    return { errors: [`ожидалось ${HEADER.length} полей, получено ${cells.length}`] };
  }
  const [skuRaw, name, category, brand, oem, priceRaw, qtyRaw, fitsRaw] = cells.map((c) => c.trim());
  const sku = skuRaw.toUpperCase();
  if (!SKU.test(sku)) errors.push(`артикул "${skuRaw}": 3-32 символа, латиница, цифры и дефис`);
  if (name.length < 3) errors.push("пустое или слишком короткое наименование");
  if (!dir.categories.has(category)) errors.push(`неизвестная категория "${category}"`);
  if (!brand) errors.push("не указан производитель");
  if (!PRICE.test(priceRaw)) {
    errors.push(`цена "${priceRaw}" не является числом`);
  } else if (Number(priceRaw.replace(",", ".")) <= 0) {
    errors.push("цена должна быть больше нуля");
  }
  if (!QTY.test(qtyRaw)) errors.push(`остаток "${qtyRaw}": целое число не меньше 0`);

  const parsed = parseFits(fitsRaw, now);
  errors.push(...parsed.errors);
  if (parsed.fits.length === 0 && parsed.errors.length === 0) errors.push("не указана применимость");
  for (const f of parsed.fits) {
    const models = dir.models.get(f.make);
    if (!models) errors.push(`неизвестная марка "${f.make}"`);
    else if (!models.has(f.model)) errors.push(`у марки ${f.make} нет модели "${f.model}"`);
  }

  if (errors.length) return { errors };
  return {
    errors,
    row: {
      lineNo, sku, name, category, brand,
      oem: oem || null,
      price: Number(priceRaw.replace(",", ".")),
      qty: Number(qtyRaw),
      fits: parsed.fits,
    },
  };
}

/** Делит файл на корректные строки и отклонённые с причиной. Повтор артикула в файле - отклонение. */
export function parsePriceList(text: string, dir: Directory, now: Date = new Date()): {
  valid: PriceRow[];
  rejected: RejectedRow[];
} {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const valid: PriceRow[] = [];
  const rejected: RejectedRow[] = [];
  const seen = new Set<string>();
  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    if (!raw.trim()) return;
    const cells = raw.split(";");
    if (lineNo === 1 && cells[0].trim().toLowerCase() === "sku") return; // заголовок
    const { row, errors } = validateRow(cells, lineNo, dir, now);
    if (!row) {
      rejected.push({ lineNo, raw, reason: errors.join("; ") });
    } else if (seen.has(row.sku)) {
      rejected.push({ lineNo, raw, reason: `артикул ${row.sku} повторяется в файле` });
    } else {
      seen.add(row.sku);
      valid.push(row);
    }
  });
  return { valid, rejected };
}
