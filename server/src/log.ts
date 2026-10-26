// Простой журнал в формате "время уровень сообщение"; в Docker его читают через docker compose logs.

function write(level: string, msg: string): void {
  if (process.env.LOG_SILENT === "1") return;
  const line = `${new Date().toISOString()} ${level} ${msg}`;
  if (level === "ERROR") console.error(line);
  else console.log(line);
}

export const log = {
  info: (msg: string) => write("INFO", msg),
  warn: (msg: string) => write("WARN", msg),
  error: (msg: string) => write("ERROR", msg),
};
