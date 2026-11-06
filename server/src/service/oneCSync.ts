// Двусторонняя синхронизация каталога с 1С. Инициатор - обработка в 1С, раз в несколько секунд:
//   1) POST /api/1c/sync - 1С присылает все свои товары; сайт принимает изменённые в 1С
//      и отвечает списком товаров, изменённых на сайте (они ещё не согласованы с 1С);
//   2) POST /api/1c/ack  - 1С сообщает, какие из них записала; сайт помечает их согласованными.
// Как понять, кто менял товар: у каждого товара хранится sync_hash - хеш карточки при последнем
// согласовании. Хеш из 1С отличается от него - товар правили в 1С; хеш карточки сайта - на сайте.
// Правили с обеих сторон (или товар ещё ни разу не согласовывался) - побеждает сайт.
// Остаток ведёт только сайт: из 1С он не принимается, в 1С уходит для справки.
import type { Pool, PoolClient } from "pg";
import { cardHash, fitsToText, validateCard, type Card } from "../domain/card.js";
import { fromOneC, toOneC, type OneCCard, type OneCItem } from "../domain/oneC.js";
import { loadDirectory } from "../repository/catalog.js";
import { loadCards, logOneC, oneCState, saveCard, setSyncHash, touchOneC } from "../repository/cards.js";
import { DomainError, inTransaction } from "./orders.js";

export interface SyncError {
  Артикул: string;
  Причина: string;
}

export interface SyncResult {
  Получено: number;
  Создано: number;
  Обновлено: number;
  Скрыто: number;
  Конфликтов: number;
  Ошибки: SyncError[];
  Изменения: OneCCard[];
}

/** Товары сайта, которые изменились после последнего согласования с 1С. */
async function pending(db: PoolClient | Pool): Promise<OneCCard[]> {
  const out: OneCCard[] = [];
  for (const s of (await loadCards(db)).values()) {
    if (cardHash(s.card) !== s.syncHash) out.push(toOneC(s.card, s.qty));
  }
  return out;
}

export async function syncFromOneC(pool: Pool, body: unknown, now = new Date()): Promise<SyncResult> {
  const items = (body as { Товары?: unknown } | null)?.Товары;
  if (!Array.isArray(items)) throw new DomainError(["ожидается объект { Товары: [...] }"]);

  return inTransaction(pool, async (c) => {
    // один обмен за раз: если 1С открыта дважды, второй обмен подождёт первый
    await c.query("SELECT pg_advisory_xact_lock(1001)");
    const dir = await loadDirectory(c);
    const stored = await loadCards(c);
    const res: SyncResult = { Получено: items.length, Создано: 0, Обновлено: 0, Скрыто: 0, Конфликтов: 0, Ошибки: [], Изменения: [] };
    const seen = new Set<string>();

    for (const raw of items) {
      const item = (raw ?? {}) as OneCItem;
      const sku = String(item.Артикул ?? "").trim().toUpperCase();
      if (!sku) {
        res.Ошибки.push({ Артикул: "", Причина: `«${String(item.Наименование ?? "").trim()}»: не заполнен артикул` });
        continue;
      }
      if (seen.has(sku)) {
        res.Ошибки.push({ Артикул: sku, Причина: "артикул повторяется у нескольких товаров в 1С" });
        continue;
      }
      seen.add(sku);

      const existing = stored.get(sku);
      const { card, errors } = validateCard(fromOneC(item, existing?.card.price), dir, now);
      if (!card) {
        res.Ошибки.push({ Артикул: sku, Причина: errors.join("; ") });
        continue;
      }
      const hash = cardHash(card);

      if (!existing) {
        await saveCard(c, card);
        await setSyncHash(c, sku, hash);
        await logOneC(c, sku, "from1c", "создан из 1С");
        res.Создано++;
        continue;
      }
      if (hash === existing.syncHash) continue;              // в 1С товар не менялся
      const siteHash = cardHash(existing.card);
      if (hash === siteHash) {                                // в 1С и на сайте одно и то же
        await setSyncHash(c, sku, hash);
        continue;
      }
      if (existing.syncHash === null || siteHash !== existing.syncHash) {
        res.Конфликтов++;                                     // менялся и на сайте - его версия уйдёт в 1С
        continue;
      }
      await saveCard(c, card);
      await setSyncHash(c, sku, hash);
      await logOneC(c, sku, "from1c", describeChange(existing.card, card));
      res.Обновлено++;
    }

    // Товар, который уже был согласован с 1С, но в 1С его больше нет (удалён окончательно), снимаем
    // с продажи. Пустой список не трогает ничего: это скорее ошибка обработки, чем удаление всего каталога.
    if (seen.size > 0) {
      for (const [sku, s] of stored) {
        if (seen.has(sku) || !s.card.active || s.syncHash === null || cardHash(s.card) !== s.syncHash) continue;
        const hidden: Card = { ...s.card, active: false };
        await saveCard(c, hidden);
        await setSyncHash(c, sku, cardHash(hidden));
        await logOneC(c, sku, "from1c", "снят с продажи: удалён в 1С");
        res.Скрыто++;
      }
    }

    res.Изменения = await pending(c);
    await touchOneC(c, res.Ошибки);
    return res;
  });
}

/** 1С записала товары: помечаем согласованными те, что не успели снова измениться на сайте. */
export async function ackFromOneC(pool: Pool, body: unknown): Promise<{ Подтверждено: number }> {
  const items = (body as { Товары?: unknown } | null)?.Товары;
  if (!Array.isArray(items)) throw new DomainError(["ожидается объект { Товары: [{ Артикул, Хеш }] }"]);
  const acks = items
    .map((x) => ({ sku: String((x as { Артикул?: unknown })?.Артикул ?? "").toUpperCase(), hash: String((x as { Хеш?: unknown })?.Хеш ?? "") }))
    .filter((x) => x.sku && x.hash);

  return inTransaction(pool, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(1001)");
    const stored = await loadCards(c, acks.map((a) => a.sku));
    let n = 0;
    for (const a of acks) {
      const s = stored.get(a.sku);
      if (!s || cardHash(s.card) !== a.hash) continue;
      await setSyncHash(c, a.sku, a.hash);
      await logOneC(c, a.sku, "to1c", s.syncHash === null ? "передан в 1С" : "изменения переданы в 1С");
      n++;
    }
    return { Подтверждено: n };
  });
}

/** Для вкладки «Обмен с 1С» в админке. 1С считается на связи, если обращалась за последние 15 секунд. */
export async function oneCStatus(pool: Pool, now = new Date()) {
  const state = await oneCState(pool);
  const waiting = (await pending(pool)).map((p) => ({ sku: p.Артикул, name: p.Наименование }));
  const online = state.lastSeenAt !== null && now.getTime() - new Date(state.lastSeenAt).getTime() < 15_000;
  return { ...state, online, pending: waiting };
}

function describeChange(before: Card, after: Card): string {
  const changed: string[] = [];
  if (before.name !== after.name) changed.push("наименование");
  if (before.category !== after.category) changed.push("категория");
  if (before.brand !== after.brand) changed.push("производитель");
  if (before.oem !== after.oem) changed.push("OEM");
  if (before.price !== after.price) changed.push(`цена ${before.price} → ${after.price}`);
  if (before.active !== after.active) changed.push(after.active ? "возвращён в продажу" : "снят с продажи");
  if (fitsToText(before.fits) !== fitsToText(after.fits)) changed.push("применимость");
  return `изменён в 1С: ${changed.join(", ")}`;
}
