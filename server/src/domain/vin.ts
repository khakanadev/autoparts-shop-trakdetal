// Проверка и расшифровка VIN по ISO 3779. Чистые функции: ничего не знают о базе и сети.
//
// Основа - пример руководителя курсового проекта, пакет t26_autoparts (core.py: vin_check_digit,
// validate_vin, decode_vin; тесты test_t26.py). Взято: таблица перевода букв в числа, веса позиций,
// контрольный символ как сумма по модулю 11 (остаток 10 - «X»), алфавит без I, O, Q и порядок проверок
// «длина - допустимые символы - контрольный символ». Изменено: несовпадение контрольного символа -
// предупреждение, а не ошибка и не флаг check_digit; при нормализации убираются пробелы и дефисы;
// марка по WMI берётся из таблицы wmi в базе (аргумент wmiMap), а не из словаря в коде, неизвестный
// WMI - null вместо «неизвестно»; добавлены модельный год по 10-му символу и проверка типа значения.
import { typeName } from "./input.js";

const VIN_CHARS = /^[0-9A-HJ-NPR-Z]{17}$/; // без I, O, Q
const ALLOWED = "0123456789ABCDEFGHJKLMNPRSTUVWXYZ";

const TRANSLIT: Record<string, number> = {};
"ABCDEFGH".split("").forEach((c, i) => (TRANSLIT[c] = i + 1));
"JKLMN".split("").forEach((c, i) => (TRANSLIT[c] = i + 1));
TRANSLIT.P = 7;
TRANSLIT.R = 9;
"STUVWXYZ".split("").forEach((c, i) => (TRANSLIT[c] = i + 2));

const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

// Код модельного года (10-й символ) повторяется с циклом 30 лет: A = 1980 и 2010
const YEAR_CODES = "ABCDEFGHJKLMNPRSTVWXY123456789";

export interface VinCheck {
  vin: string;
  errors: string[];
  warnings: string[];
}

export interface DecodedVin {
  vin: string;
  wmi: string;
  make: string | null;
  modelYear: number | null;
  serial: string;
}

export function normalizeVin(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[\s-]/g, "").toUpperCase() : "";
}

/** Контрольный символ (9-я позиция), как vin_check_digit в t26_autoparts: сумма «значение символа x вес» по модулю 11. */
export function vinCheckDigit(vin: string): string {
  let total = 0;
  for (let i = 0; i < 17; i++) {
    const c = vin[i];
    const value = c >= "0" && c <= "9" ? Number(c) : TRANSLIT[c];
    total += value * WEIGHTS[i];
  }
  const r = total % 11;
  return r === 10 ? "X" : String(r);
}

/**
 * Ошибки делают VIN непригодным для подбора. Несовпадение контрольной цифры - только
 * предупреждение: в Северной Америке она обязательна, а европейские изготовители
 * грузовиков (Volvo, Scania, MAN) её часто не соблюдают.
 */
export function validateVin(raw: unknown): VinCheck {
  const vin = normalizeVin(raw);
  const result: VinCheck = { vin, errors: [], warnings: [] };
  if (raw !== undefined && raw !== null && typeof raw !== "string") {
    // VIN числом (12345678901234567) или объектом: это ошибка запроса, а не повод для ответа 500
    result.errors.push(`ожидается строка из 17 символов, получено ${typeName(raw)}`);
    return result;
  }
  if (vin.length !== 17) {
    result.errors.push(`VIN должен содержать 17 символов, получено ${vin.length}`);
    return result;
  }
  if (!VIN_CHARS.test(vin)) {
    const bad = [...new Set(vin.split("").filter((c) => !ALLOWED.includes(c)))].sort().join("");
    result.errors.push(`недопустимые символы: ${bad} (буквы I, O, Q в VIN не используются)`);
    return result;
  }
  const expected = vinCheckDigit(vin);
  if (vin[8] !== expected) {
    result.warnings.push(`контрольная цифра не совпадает: в VIN ${vin[8]}, расчётная ${expected}`);
  }
  return result;
}

/** Модельный год по 10-му символу; из двух возможных выбирается последний, не позже следующего года. */
export function decodeModelYear(code: string, now: Date = new Date()): number | null {
  const idx = YEAR_CODES.indexOf(code);
  if (idx < 0) return null;
  const limit = now.getFullYear() + 1;
  let year = 1980 + idx;
  while (year + 30 <= limit) year += 30;
  return year;
}

/** wmiMap: код WMI -> марка (берётся из справочника в базе и передаётся аргументом). */
export function decodeVin(vin: string, wmiMap: Record<string, string>, now: Date = new Date()): DecodedVin {
  const v = normalizeVin(vin);
  const wmi = v.slice(0, 3);
  return {
    vin: v,
    wmi,
    make: wmiMap[wmi] ?? null,
    modelYear: decodeModelYear(v[9], now),
    serial: v.slice(11),
  };
}
