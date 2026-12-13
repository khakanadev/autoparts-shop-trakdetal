import { describe, expect, it } from "vitest";
import { INT_MAX, hasNul, isIntIn, parseIntParam, shown, typeName } from "../../src/domain/input.js";

describe("номер из адреса и строки запроса", () => {
  it.each([["1", 1], ["42", 42], [" 7 ", 7], ["2147483647", INT_MAX]])("%j -> %i", (raw, n) => {
    expect(parseIntParam(raw, "номер")).toEqual({ value: n });
  });

  it.each([
    ["abc", '"abc"'], ["0", '"0"'], ["-1", '"-1"'], ["1.5", '"1.5"'], ["1e3", '"1e3"'], ["", '""'],
    ["2147483648", '"2147483648"'], ["99999999999", '"99999999999"'],
  ])("%j - ошибка с понятным текстом", (raw, got) => {
    expect(parseIntParam(raw, "номер заказа")).toEqual({
      error: `номер заказа: ожидается целое число от 1 до 2147483647, получено ${got}`,
    });
  });

  it("параметр, указанный дважды (?makeId=1&makeId=2), - ошибка", () => {
    expect(parseIntParam(["1", "2"], "марка", 1, 32767).error).toBe("марка: ожидается целое число от 1 до 32767, получено список");
  });

  it("свои границы: год выпуска от 1 до 9999", () => {
    expect(parseIntParam("2015", "год", 1, 9999)).toEqual({ value: 2015 });
    expect(parseIntParam("99999", "год", 1, 9999).error).toContain("от 1 до 9999");
  });
});

describe("сообщения о типе", () => {
  it.each([
    [12345, "число"], [true, "логическое значение"], [null, "null"], [[1], "список"], [{}, "объект"], ["x", "строка"],
  ])("typeName(%j) = %s", (v, name) => {
    expect(typeName(v)).toBe(name);
  });

  it("значение в сообщении: число как есть, длинная строка обрезается", () => {
    expect(shown(99999999999)).toBe("99999999999");
    expect(shown("x".repeat(50))).toBe(`"${"x".repeat(20)}…"`);
    expect(shown({ a: 1 })).toBe("объект");
  });

  it("целое из JSON: строка с цифрами не считается числом", () => {
    expect(isIntIn(5, 1, 10)).toBe(true);
    expect(isIntIn("5", 1, 10)).toBe(false);
    expect(isIntIn(5.5, 1, 10)).toBe(false);
    expect(isIntIn(11, 1, 10)).toBe(false);
  });
});

describe("символ NUL", () => {
  it("находится в строках, ключах и вложенных списках", () => {
    expect(hasNul("Иван\u0000")).toBe(true);
    expect(hasNul({ customer: { name: "Иван" }, items: [{ note: "a\u0000b" }] })).toBe(true);
    expect(hasNul({ "ключ\u0000": 1 })).toBe(true);
  });

  it("обычные данные проходят", () => {
    expect(hasNul({ customer: { name: "Иван", phone: "+79001234567" }, items: [{ partId: 1, qty: 2 }] })).toBe(false);
    expect(hasNul(undefined)).toBe(false);
    expect(hasNul(42)).toBe(false);
  });
});
