import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import type { Settings } from "./config.js";
import { log } from "./log.js";

// NUMERIC приходит из драйвера строкой; цены в магазине умещаются в number без потери точности
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export function createPool(s: Settings): pg.Pool {
  return new pg.Pool({
    host: s.dbHost,
    port: s.dbPort,
    database: s.dbName,
    user: s.dbUser,
    password: s.dbPassword,
    max: 10,
  });
}

/** Ждёт готовности базы: Compose проверяет healthcheck, а это подстраховка в коде. */
export async function waitForDb(pool: pg.Pool, attempts = 30, pauseMs = 1000): Promise<void> {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query("SELECT 1");
      log.info(`подключение к PostgreSQL установлено (попытка ${i})`);
      return;
    } catch (err) {
      log.warn(`PostgreSQL недоступен, попытка ${i}/${attempts}: ${(err as Error).message}`);
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
  throw new Error("не удалось подключиться к PostgreSQL");
}

export const DB_DIR = process.env.DB_DIR ?? path.resolve(process.cwd(), "..", "db");

/** Применяет схему и начальные данные. Оба скрипта идемпотентны. */
export async function applySchema(pool: pg.Pool, withSeed = true): Promise<void> {
  const files = withSeed ? ["init.sql", "seed.sql"] : ["init.sql"];
  const client = await pool.connect();
  try {
    for (const f of files) {
      await client.query(await readFile(path.join(DB_DIR, f), "utf8"));
      log.info(`применён ${f}`);
    }
  } finally {
    client.release();
  }
}
