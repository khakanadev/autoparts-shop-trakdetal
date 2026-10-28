// Загрузка прайс-листа поставщика: корректные строки обновляют каталог и остатки,
// отклонённые сохраняются вместе с причиной. Хранилище приходит параметром.
import { parsePriceList } from "../domain/priceList.js";
import type { PriceStore } from "../repository/priceStore.js";

export interface ImportResult {
  accepted: number;
  created: number;
  rejected: number;
}

export async function importPriceList(store: PriceStore, sourceName: string, text: string, now = new Date()): Promise<ImportResult> {
  const { valid, rejected } = parsePriceList(text, await store.directory(), now);
  const created = await store.transaction(async (tx) => {
    let n = 0;
    for (const row of valid) {
      if ((await tx.upsertPart(row)).created) n++;
    }
    for (const rej of rejected) await tx.saveRejected(sourceName, rej);
    return n;
  });
  return { accepted: valid.length, created, rejected: rejected.length };
}
