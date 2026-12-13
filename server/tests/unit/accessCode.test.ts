import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET, CODE_LENGTH, hashAccessCode, newAccessCode, normalizeAccessCode, verifyAccessCode,
} from "../../src/domain/accessCode.js";

describe("код доступа к заказу", () => {
  it("16 символов алфавита Crockford группами по 4", () => {
    const { code } = newAccessCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(code.replace(/-/g, "")).toHaveLength(CODE_LENGTH);
  });

  it("коды не повторяются, в них встречаются все символы алфавита", () => {
    const codes = Array.from({ length: 2000 }, () => newAccessCode().code);
    expect(new Set(codes).size).toBe(codes.length);
    const used = new Set(codes.join("").replace(/-/g, ""));
    expect([...CODE_ALPHABET].every((c) => used.has(c))).toBe(true);
  });

  it("хранится хеш, а не сам код", () => {
    const { code, hash } = newAccessCode();
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAccessCode(code)).toBe(hash);
  });

  it("регистр, пробелы и дефисы не важны; O, I, L читаются как 0, 1, 1", () => {
    expect(normalizeAccessCode(" abcd-efgh jkmn-pqrs ")).toBe("ABCDEFGHJKMNPQRS");
    expect(normalizeAccessCode("OOOO-IIII-LLLL-1111")).toBe("0000111111111111");
  });

  it.each([
    ["короткий", "ABCD-EFGH-JKMN"],
    ["длинный", "ABCD-EFGH-JKMN-PQRS-T"],
    ["буква U вне алфавита", "ABCD-EFGH-JKMN-PQRU"],
    ["кириллица", "АВСD-EFGH-JKMN-PQRS"],
    ["пустая строка", ""],
  ])("неверный формат (%s) -> null", (_, raw) => {
    expect(normalizeAccessCode(raw)).toBeNull();
    expect(hashAccessCode(raw)).toBeNull();
  });

  it.each([[undefined], [null], [12345], [{ code: "x" }], [["ABCD"]]])("не строка (%j) -> null", (raw) => {
    expect(normalizeAccessCode(raw)).toBeNull();
  });

  it("проверка: свой код подходит, чужой и отсутствующий - нет", () => {
    const mine = newAccessCode();
    const other = newAccessCode();
    expect(verifyAccessCode(mine.code, mine.hash)).toBe(true);
    expect(verifyAccessCode(mine.code.toLowerCase().replace(/-/g, " "), mine.hash)).toBe(true);
    expect(verifyAccessCode(other.code, mine.hash)).toBe(false);
    expect(verifyAccessCode(undefined, mine.hash)).toBe(false);
    expect(verifyAccessCode("", mine.hash)).toBe(false);
  });

  it("заказ без хеша (несуществующий или оформлен до появления кодов) не открывается никаким кодом", () => {
    const { code } = newAccessCode();
    expect(verifyAccessCode(code, null)).toBe(false);
    expect(verifyAccessCode(code, undefined)).toBe(false);
    expect(verifyAccessCode(code, "не-хеш")).toBe(false);
  });
});
