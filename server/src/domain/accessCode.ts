// Код доступа к заказу. Покупатель получает его один раз при оформлении и предъявляет при просмотре
// заказа (заголовок X-Order-Code). В базе хранится только SHA-256 кода: по копии базы заказ не открыть.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";

/** Алфавит Crockford Base32: нет I, L, O, U - их легко спутать с 1, 0 и V при чтении и диктовке. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 16 символов по 5 бит = 80 бит случайности (для идентификаторов доступа OWASP требует не меньше 64). */
export const CODE_LENGTH = 16;

export interface AccessCode {
  /** Код для покупателя группами по 4 символа: "7KQ2-M9XD-4TPA-HB3N" */
  code: string;
  /** SHA-256 кода в шестнадцатеричном виде - то, что сохраняется в orders.access_hash */
  hash: string;
}

const sha256 = (code: string) => createHash("sha256").update(code).digest();

/** Новый код из криптостойкого генератора: crypto.randomInt выбирает символ равномерно, без смещения. */
export function newAccessCode(): AccessCode {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return { code: code.match(/.{4}/g)!.join("-"), hash: sha256(code).toString("hex") };
}

/**
 * Приводит введённый код к виду из алфавита: регистр, пробелы и дефисы не важны, O читается как 0,
 * I и L - как 1 (правила Crockford). null - не строка или не код по длине и символам.
 */
export function normalizeAccessCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

export function hashAccessCode(raw: string): string | null {
  const code = normalizeAccessCode(raw);
  return code === null ? null : sha256(code).toString("hex");
}

/**
 * Совпадает ли предъявленный код с сохранённым хешем. Хеши сравниваются за постоянное время,
 * и при отсутствии хеша (заказа нет или он оформлен до появления кодов) выполняется та же работа:
 * по времени ответа нельзя понять, существует ли заказ.
 */
export function verifyAccessCode(raw: unknown, storedHash: string | null | undefined): boolean {
  const code = normalizeAccessCode(raw);
  const actual = sha256(code ?? "");
  const stored = Buffer.from(storedHash ?? "", "hex");
  const expected = stored.length === actual.length ? stored : Buffer.alloc(actual.length);
  return timingSafeEqual(actual, expected) && code !== null && stored.length === actual.length;
}
