// Сервис загрузки прайс-листа на хранилище в памяти: без базы, тот же код, что работает с PostgreSQL.
import { describe, expect, it } from "vitest";
import type { Directory } from "../../src/domain/priceList.js";
import { InMemoryPriceStore } from "../../src/repository/priceStore.js";
import { importPriceList } from "../../src/service/importPrices.js";

const NOW = new Date("2026-10-25T12:00:00Z");
const dir: Directory = {
  categories: new Set(["Фильтры"]),
  models: new Map([["Volvo", new Set(["FH"])]]),
};
const CSV = [
  "sku;name;category;brand;oem;price;qty;fits",
  "FLT-01;Фильтр масляный;Фильтры;Mann;123;1650;10;Volvo FH 2012-",
  "FLT-02;Фильтр топливный;Фильтры;Mann;;2100;0;Volvo FH",
  "BAD-01;Фильтр;Расходники;Mann;;100;1;Volvo FH",
].join("\n");

describe("загрузка прайс-листа (хранилище в памяти)", () => {
  it("корректные строки сохраняются, ошибочные - с причиной и именем файла", async () => {
    const store = new InMemoryPriceStore(dir);
    const r = await importPriceList(store, "p.csv", CSV, NOW);
    expect(r).toEqual({ accepted: 2, created: 2, rejected: 1 });
    expect([...store.parts.keys()]).toEqual(["FLT-01", "FLT-02"]);
    expect(store.rejected[0]).toMatchObject({ source: "p.csv", lineNo: 4 });
    expect(store.rejected[0].reason).toContain("неизвестная категория");
  });

  it("повторная загрузка того же файла не создаёт дублей, а обновляет записи", async () => {
    const store = new InMemoryPriceStore(dir);
    await importPriceList(store, "p.csv", CSV, NOW);
    const again = await importPriceList(store, "p.csv", CSV.replace(";1650;10;", ";1700;12;"), NOW);
    expect(again.created).toBe(0);
    expect(store.parts.size).toBe(2);
    expect(store.parts.get("FLT-01")?.price).toBe(1700);
  });

  it("сбой во время записи откатывает всю загрузку", async () => {
    const store = new InMemoryPriceStore(dir);
    let calls = 0;
    store.upsertPart = async (row) => {
      if (++calls === 2) throw new Error("диск переполнен");
      store.parts.set(row.sku, row);
      return { created: true };
    };
    await expect(importPriceList(store, "p.csv", CSV, NOW)).rejects.toThrow("диск переполнен");
    expect(store.parts.size).toBe(0);
  });
});
