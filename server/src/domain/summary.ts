// Сводка остатков для выгрузки во внешнюю учётную систему (CSV, разделитель ";", UTF-8).

export interface SummaryRow {
  sku: string;
  name: string;
  category: string;
  qty: number;
  minQty: number;
  sold: number;
}

export const SUMMARY_HEADER = ["Артикул", "Наименование", "Категория", "Остаток", "Минимум", "Продано", "К закупке"];

/** Сколько докупить, чтобы остаток вернулся к минимальному. */
export function toOrder(qty: number, minQty: number): number {
  return Math.max(minQty - qty, 0);
}

/** Значение с разделителем, кавычкой или переводом строки заключается в кавычки (RFC 4180). */
export function csvCell(value: string | number): string {
  const s = String(value);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toSummaryCsv(rows: SummaryRow[]): string {
  const lines = [SUMMARY_HEADER.join(";")];
  for (const r of rows) {
    lines.push([r.sku, r.name, r.category, r.qty, r.minQty, r.sold, toOrder(r.qty, r.minQty)].map(csvCell).join(";"));
  }
  return lines.join("\n") + "\n";
}
