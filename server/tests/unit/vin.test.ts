import { describe, expect, it } from "vitest";
import { decodeModelYear, decodeVin, normalizeVin, validateVin, vinCheckDigit } from "../../src/domain/vin.js";

// Общеизвестный пример из описания алгоритма (ISO 3779 / 49 CFR 565): контрольная цифра X.
// Эталон и помощник withCheck взяты из test_t26.py - тестов примера руководителя t26_autoparts.
const KNOWN_GOOD = "1M8GDM9AXKP042788";
const NOW = new Date("2026-10-25T12:00:00Z");
const WMI = { YV2: "Volvo", YS2: "Scania", XTC: "KAMAZ" };

const withCheck = (vin: string) => vin.slice(0, 8) + vinCheckDigit(vin) + vin.slice(9);

describe("контрольная цифра VIN", () => {
  it("совпадает с эталонным примером", () => {
    expect(vinCheckDigit(KNOWN_GOOD)).toBe("X");
    expect(validateVin(KNOWN_GOOD)).toEqual({ vin: KNOWN_GOOD, errors: [], warnings: [] });
  });

  it("несовпадение - предупреждение, а не ошибка (европейские VIN)", () => {
    const broken = KNOWN_GOOD.slice(0, 8) + "5" + KNOWN_GOOD.slice(9);
    const r = validateVin(broken);
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toContain("контрольная цифра");
  });
});

describe("формат VIN", () => {
  it.each([
    ["", 0],
    ["YV2RT40A1BB12345", 16],
    ["YV2RT40A1BB1234567", 18],
  ])("длина %j (%i символов) - ошибка", (vin, len) => {
    expect(validateVin(vin).errors).toEqual([`VIN должен содержать 17 символов, получено ${len}`]);
  });

  it("буквы I, O, Q запрещены", () => {
    const r = validateVin("YV2RT40A1BB12345O");
    expect(r.errors[0]).toContain("недопустимые символы: O");
  });

  it("пробелы, дефисы и регистр нормализуются", () => {
    expect(normalizeVin(" yv2-rt40a1 bb123456 ")).toBe("YV2RT40A1BB123456");
    expect(validateVin(" yv2rt40a1bb123456").errors).toEqual([]);
  });

  it("null и undefined не роняют проверку", () => {
    expect(validateVin(null).errors).toHaveLength(1);
    expect(validateVin(undefined).errors).toHaveLength(1);
  });

  it("VIN числом или объектом - понятная ошибка, а не исключение", () => {
    expect(validateVin(1234567890123456)).toEqual({ vin: "", errors: ["ожидается строка из 17 символов, получено число"], warnings: [] });
    expect(validateVin({ vin: "YV2RT40A1BB123456" }).errors).toEqual(["ожидается строка из 17 символов, получено объект"]);
    expect(normalizeVin(42)).toBe("");
  });
});

describe("расшифровка VIN", () => {
  it("марка по WMI из справочника", () => {
    const d = decodeVin(withCheck("YV2RT40A1BB123456"), WMI, NOW);
    expect(d.make).toBe("Volvo");
    expect(d.wmi).toBe("YV2");
  });

  it("неизвестный WMI даёт null, а не исключение", () => {
    expect(decodeVin("ZZZ" + "0".repeat(14), WMI, NOW).make).toBeNull();
  });

  it.each([
    ["B", 2011], ["L", 2020], ["S", 2025], ["T", 2026], ["V", 2027], ["W", 1998], ["Y", 2000], ["9", 2009], ["A", 2010],
  ])("код года %s -> %i (на 2026 год)", (code, year) => {
    expect(decodeModelYear(code, NOW)).toBe(year);
  });

  it("недопустимый код года (U, Z, 0) -> null", () => {
    expect(decodeModelYear("U", NOW)).toBeNull();
    expect(decodeModelYear("Z", NOW)).toBeNull();
    expect(decodeModelYear("0", NOW)).toBeNull();
  });
});
