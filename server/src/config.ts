// Все настройки читаются из переменных окружения в одном месте (методичка 5).

export interface Settings {
  dbHost: string;
  dbPort: number;
  dbName: string;
  dbUser: string;
  dbPassword: string;
  port: number;
  adminToken: string;
}

export function settingsFromEnv(env: Record<string, string | undefined> = process.env): Settings {
  return {
    dbHost: env.DB_HOST ?? "localhost",
    dbPort: Number(env.DB_PORT ?? 5432),
    dbName: env.DB_NAME ?? "autoparts",
    dbUser: env.DB_USER ?? "autoparts",
    dbPassword: env.DB_PASSWORD ?? "",
    port: Number(env.PORT ?? 3000),
    adminToken: env.ADMIN_TOKEN ?? "",
  };
}
