// Проверка данных, пришедших по HTTP: в JSON и в адресе может оказаться что угодно - число вместо
// строки, null вместо объекта, номер больше, чем помещается в столбец базы. Чистые функции:
// возвращают значение или понятную ошибку, а ответ 400 формирует HTTP-слой.

/** Предел столбцов INT и SERIAL в PostgreSQL: номер больше вызвал бы ошибку базы, а не «не найдено». */
export const INT_MAX = 2_147_483_647;
/** Предел SMALLINT и SMALLSERIAL (марки, категории). */
export const SMALLINT_MAX = 32_767;
/** Остаток и его изменение: как в прайс-листе, не больше шести цифр. */
export const MAX_QTY = 999_999;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Тип значения для сообщения: «получено число» понятнее, чем «внутренняя ошибка сервера». */
export function typeName(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "список";
  switch (typeof v) {
    case "number": return "число";
    case "boolean": return "логическое значение";
    case "object": return "объект";
    case "string": return "строка";
    default: return typeof v;
  }
}

/** Значение для сообщения об ошибке: число как есть, строка в кавычках (до 20 символов), иначе тип. */
export function shown(v: unknown): string {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return typeName(v);
  return `"${v.length > 20 ? `${v.slice(0, 20)}…` : v}"`;
}

/** Целое число из адреса или строки запроса: только цифры и в пределах столбца базы. */
export function parseIntParam(
  raw: unknown, what: string, min = 1, max = INT_MAX,
): { value: number; error?: undefined } | { value?: undefined; error: string } {
  const s = typeof raw === "string" ? raw.trim() : "";
  const n = /^\d{1,10}$/.test(s) ? Number(s) : NaN;
  if (n >= min && n <= max) return { value: n };
  return { error: `${what}: ожидается целое число от ${min} до ${max}, получено ${shown(raw)}` };
}

/**
 * Есть ли в данных символ NUL (\u0000) - в строках или ключах объектов. PostgreSQL не хранит его
 * ни в TEXT, ни в JSONB, поэтому такой запрос отклоняется до обращения к базе.
 */
export function hasNul(v: unknown, depth = 0): boolean {
  if (typeof v === "string") return v.includes("\u0000");
  if (typeof v !== "object" || v === null || depth > 32) return false;
  return Object.entries(v).some(([k, x]) => k.includes("\u0000") || hasNul(x, depth + 1));
}

/** Целое число из JSON (не строка): для количеств и номеров товаров в теле запроса. */
export function isIntIn(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}
