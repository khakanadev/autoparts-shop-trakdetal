import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    // Покрытие всего кода сервера: npm run test:coverage (нужна база, иначе интеграционные тесты пропускаются),
    // в CI - задание coverage. Отчёты в coverage/: таблица по файлам coverage.txt, HTML и сводка JSON.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: [["text", { maxCols: 120 }], ["text", { file: "coverage.txt", maxCols: 120 }], "html", "json-summary"],
      // Порог чуть ниже фактического покрытия при его введении (Node.js 22: операторы и строки 89,2 %,
      // ветви 88,2 %, функции 94,9 %): если тесты удалят или новый код останется без тестов, CI не пройдёт.
      thresholds: { statements: 87, branches: 86, functions: 93, lines: 87 },
    },
  },
});
