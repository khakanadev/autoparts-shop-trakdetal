import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFits, parsePriceList, validateRow, type Directory } from "../../src/domain/priceList.js";

const NOW = new Date("2026-10-25T12:00:00Z");

const dir: Directory = {
  categories: new Set(["Фильтры", "Тормозная система", "Подвеска", "Электрика и свет", "Трансмиссия", "Двигатель", "Кузов и кабина"]),
  models: new Map([
    ["Volvo", new Set(["FH", "FM", "FMX"])],
    ["Scania", new Set(["R", "S", "G"])],
    ["MAN", new Set(["TGX", "TGS"])],
    ["DAF", new Set(["XF", "CF"])],
    ["KAMAZ", new Set(["5490", "65115"])],
    ["Iveco", new Set(["Stralis", "S-Way"])],
    ["Mercedes-Benz", new Set(["Actros", "Axor"])],
  ]),
};

const row = (over: Partial<Record<string, string>> = {}) => {
  const base = { sku: "FLT-01", name: "Фильтр масляный", category: "Фильтры", brand: "Mann", oem: "123",
    price: "1650", qty: "10", fits: "Volvo FH 2012-" };
  const r = { ...base, ...over };
  return [r.sku, r.name, r.category, r.brand, r.oem, r.price, r.qty, r.fits];
};

describe("применимость", () => {
  it("открытый и закрытый диапазоны, несколько моделей", () => {
    expect(parseFits("Volvo FH 2012-2020|Scania R 2010-|DAF XF", NOW)).toEqual({
      errors: [],
      fits: [
        { make: "Volvo", model: "FH", yearFrom: 2012, yearTo: 2020 },
        { make: "Scania", model: "R", yearFrom: 2010, yearTo: null },
        { make: "DAF", model: "XF", yearFrom: null, yearTo: null },
      ],
    });
  });

  it("марка с дефисом", () => {
    expect(parseFits("Mercedes-Benz Actros 2011-", NOW).fits[0].make).toBe("Mercedes-Benz");
  });

  it.each([
    ["Scania R 2016-2009", "год окончания раньше года начала"],
    ["Volvo FH 1949-", "вне диапазона"],
    ["Volvo FH 2028-", "вне диапазона"],
  ])("%s - ошибка", (text, msg) => {
    expect(parseFits(text, NOW).errors[0]).toContain(msg);
  });

  it("граница: следующий год допустим (модельный год опережает календарный)", () => {
    expect(parseFits("Volvo FH 2027-", NOW).errors).toEqual([]);
  });
});

describe("проверка строки прайс-листа", () => {
  it("корректная строка", () => {
    const r = validateRow(row(), 2, dir, NOW);
    expect(r.errors).toEqual([]);
    expect(r.row?.price).toBe(1650);
  });

  it("цена с запятой и копейками", () => {
    expect(validateRow(row({ price: "1650,50" }), 2, dir, NOW).row?.price).toBe(1650.5);
  });

  it.each([
    [{ price: "0" }, "цена должна быть больше нуля"],
    [{ price: "" }, "не является числом"],
    [{ price: "-5" }, "не является числом"],
    [{ qty: "-3" }, "целое число не меньше 0"],
    [{ qty: "1.5" }, "целое число не меньше 0"],
    [{ sku: "ab" }, "3-32 символа"],
    [{ category: "Расходники" }, "неизвестная категория"],
    [{ fits: "Renault T 2013-" }, "неизвестная марка"],
    [{ fits: "Volvo FH16 2012-" }, "нет модели"],
    [{ fits: "" }, "не указана применимость"],
  ])("%o -> %s", (over, msg) => {
    const r = validateRow(row(over), 2, dir, NOW);
    expect(r.row).toBeUndefined();
    expect(r.errors.join("; ")).toContain(msg);
  });

  it("нулевой остаток допустим (товар под заказ)", () => {
    expect(validateRow(row({ qty: "0" }), 2, dir, NOW).errors).toEqual([]);
  });

  it("неверное число полей", () => {
    expect(validateRow(["a", "b"], 2, dir, NOW).errors[0]).toContain("ожидалось 8 полей");
  });
});

describe("разбор файла exchange/price_list.csv", () => {
  const text = readFileSync(new URL("../../../exchange/price_list.csv", import.meta.url), "utf8");
  const { valid, rejected } = parsePriceList(text, dir, NOW);

  it("корректные и отклонённые строки раскладываются отдельно", () => {
    expect(valid.map((r) => r.sku)).toEqual(["FLT-VF-001", "FLT-DF-007", "BRK-DF-006", "SUS-IV-005", "ELC-KZ-005", "TRN-MB-004"]);
    expect(rejected).toHaveLength(8);
  });

  it("повтор артикула внутри файла отклоняется с причиной и номером строки", () => {
    const dup = rejected.find((r) => r.reason.includes("повторяется"));
    expect(dup?.lineNo).toBe(14);
  });
});
