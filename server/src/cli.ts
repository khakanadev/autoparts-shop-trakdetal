// Команды обслуживания: init, import, report, simulate.
// Запуск в контейнере: docker compose run --rm api node dist/cli.js <команда>
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { settingsFromEnv } from "./config.js";
import { applySchema, createPool, waitForDb } from "./db.js";
import { log } from "./log.js";
import * as reports from "./repository/reports.js";
import { importPriceList } from "./service/importPrices.js";
import { DomainError, changeStatus, placeOrder } from "./service/orders.js";
import { findParts } from "./repository/catalog.js";
import { PgPriceStore } from "./repository/priceStore.js";
import { toSummaryCsv } from "./domain/summary.js";
import { SupplierClient, SupplierError } from "./supplierClient.js";

/** Повторяемый генератор псевдослучайных чисел: один seed - один и тот же набор заказов. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
}

function table(rows: Record<string, unknown>[], cols: [string, string][]): string {
  const width = cols.map(([k, t]) => Math.max(t.length, ...rows.map((r) => String(r[k] ?? "").length)));
  const line = (vals: string[]) => vals.map((v, i) => v.padEnd(width[i])).join("  ");
  return [line(cols.map(([, t]) => t)), ...rows.map((r) => line(cols.map(([k]) => String(r[k] ?? ""))))].join("\n");
}

async function main() {
  const cmd = process.argv[2];
  const pool = createPool(settingsFromEnv());
  await waitForDb(pool);
  try {
    switch (cmd) {
      case "init":
        await applySchema(pool);
        break;
      case "import": {
        // источник - файл из папки обмена или HTTP-сервис поставщика (--url)
        const url = process.argv.includes("--url") ? arg("url", "") : "";
        const file = url ? "" : (process.argv[3] ?? "../exchange/price_list.csv");
        const text = url ? await new SupplierClient(url).priceList() : await readFile(file, "utf8");
        const name = url ? new URL(url).pathname.split("/").pop() || "supplier.csv" : path.basename(file);
        const res = await importPriceList(new PgPriceStore(pool), name, text);
        log.info(`принято: ${res.accepted} (новых ${res.created}), отклонено: ${res.rejected}`);
        break;
      }
      case "export": {
        const file = process.argv[3] ?? "../exchange/svodka_ostatkov.csv";
        const rows = await reports.stockSummary(pool);
        await writeFile(file, toSummaryCsv(rows), "utf8");
        log.info(`выгружено позиций: ${rows.length} в ${file}`);
        break;
      }
      case "simulate": {
        // Генерирует заказы покупателей, в том числе заведомо невыполнимые (нехватка остатка)
        const count = Number(arg("count", "20"));
        const rand = rng(Number(arg("seed", "42")));
        const parts = await findParts(pool, { limit: 500 });
        let ok = 0;
        let refused = 0;
        for (let i = 0; i < count; i++) {
          const n = 1 + Math.floor(rand() * 3);
          const items = new Map<number, number>();
          for (let k = 0; k < n; k++) {
            const p = parts[Math.floor(rand() * parts.length)];
            items.set(p.id, rand() < 0.1 ? 999 : 1 + Math.floor(rand() * 3));
          }
          try {
            const order = await placeOrder(pool, {
              customer: { name: `Покупатель ${i + 1}`, phone: `+7900${String(1000000 + i).slice(1)}` },
              items: [...items].map(([partId, qty]) => ({ partId, qty })),
            });
            if (rand() < 0.6) {
              await changeStatus(pool, order.id, "confirmed");
              await changeStatus(pool, order.id, "shipped");
              if (rand() < 0.7) await changeStatus(pool, order.id, "completed");
            }
            ok++;
          } catch (err) {
            if (!(err instanceof DomainError)) throw err;
            log.warn(`заказ отклонён: ${err.message}`);
            refused++;
          }
        }
        log.info(`оформлено заказов: ${ok}, отклонено: ${refused}`);
        break;
      }
      case "report": {
        console.log("\nПродажи по категориям (отгруженные и выполненные заказы)");
        console.log(table(await reports.salesByCategory(pool), [
          ["category", "категория"], ["orders", "заказов"], ["units", "шт."], ["revenue", "выручка, ₽"]]));
        console.log("\nОстаток ниже минимального");
        console.log(table(await reports.lowStock(pool), [
          ["sku", "артикул"], ["name", "наименование"], ["qty", "остаток"], ["min_qty", "минимум"]]));
        const rej = await reports.rejectedImports(pool, 100);
        console.log(`\nотклонено строк прайс-листа: ${rej.length}`);
        break;
      }
      default:
        console.log("команды: init | import [файл | --url адрес] | export [файл] | simulate [--count N --seed S] | report");
        process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  // понятные ошибки проекта - одной строкой, непредвиденные - со стеком для разбора
  log.error(err instanceof SupplierError ? err.message : (err.stack ?? String(err)));
  process.exit(1);
});
