import { describe, expect, it } from "vitest";
import { csvCell, toOrder, toSummaryCsv } from "../../src/domain/summary.js";

describe("сводка остатков", () => {
  it.each([[0, 4, 4], [3, 4, 1], [4, 4, 0], [10, 4, 0]])("остаток %i, минимум %i -> к закупке %i", (qty, min, n) => {
    expect(toOrder(qty, min)).toBe(n);
  });

  it("значение с разделителем или кавычкой экранируется", () => {
    expect(csvCell("Фара; левая")).toBe('"Фара; левая"');
    expect(csvCell('Щётка 24"')).toBe('"Щётка 24"""');
    expect(csvCell(12)).toBe("12");
  });

  it("заголовок и строки в формате обмена", () => {
    const csv = toSummaryCsv([{ sku: "FLT-01", name: "Фильтр", category: "Фильтры", qty: 1, minQty: 4, sold: 0 }]);
    expect(csv).toBe("Артикул;Наименование;Категория;Остаток;Минимум;Продано;К закупке\nFLT-01;Фильтр;Фильтры;1;4;0;3\n");
  });
});
