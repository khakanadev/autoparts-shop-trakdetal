// Точка сборки: только здесь создаётся пул соединений и запускается HTTP-сервер.
import { createApp } from "./api/app.js";
import { settingsFromEnv } from "./config.js";
import { applySchema, createPool, waitForDb } from "./db.js";
import { log } from "./log.js";

const settings = settingsFromEnv();
const pool = createPool(settings);

await waitForDb(pool);
if (process.env.APPLY_SCHEMA === "1") await applySchema(pool);

const server = createApp(pool, settings.adminToken).listen(settings.port, () => {
  log.info(`API слушает порт ${settings.port}`);
});

const shutdown = () => {
  log.info("остановка сервера");
  server.close(() => pool.end().then(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
