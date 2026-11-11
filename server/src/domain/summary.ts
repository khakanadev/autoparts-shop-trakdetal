export interface SummaryRow {
  sku: string;
  name: string;
  category: string;
  qty: number;
  minQty: number;
  sold: number;
}

export const SUMMARY_HEADER = ["Артикул", "Наименование", "Категория", "Остаток", "Минимум", "Продано", "К закупке"];

export function toOrder(qty: number, minQty: number): number {
  return Math.max(minQty - qty, 0);
}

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
