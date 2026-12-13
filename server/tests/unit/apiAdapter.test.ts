// Тесты HTTP-слоя без базы: вместо пула соединений - заглушка, которая падает при любом обращении.
// Так проверяется, что некорректный запрос отсекается до похода в базу.
import request from "supertest";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/api/app.js";

process.env.LOG_SILENT = "1";
const noDb = new Proxy({}, {
  get() {
    throw new Error("обращение к базе не ожидалось");
  },
}) as Pool;
const app = createApp(noDb, "secret");

describe("HTTP API без базы", () => {
  it("некорректный заказ - 400 со списком ошибок", async () => {
    const r = await request(app).post("/api/orders").send({ customer: { name: "", phone: "123" }, items: [] });
    expect(r.status).toBe(400);
    expect(r.body.errors).toEqual(["укажите имя покупателя", "телефон: от 10 до 15 цифр", "заказ не содержит позиций"]);
  });

  it("VIN неверного формата - 400 с причиной", async () => {
    const r = await request(app).get("/api/vin/ABC");
    expect(r.status).toBe(400);
    expect(r.body.errors[0]).toContain("17 символов");
  });

  it("раздел администратора без токена - 401", async () => {
    expect((await request(app).get("/api/admin/export")).status).toBe(401);
    expect((await request(app).get("/api/admin/orders/1")).status).toBe(401);
  });

  it("заказ без кода доступа - 404, персональные данные даже не читаются из базы", async () => {
    for (const code of [undefined, "", "123", "ABCD-EFGH-JKMN-PQRU"]) {
      const r = code === undefined
        ? await request(app).get("/api/orders/1")
        : await request(app).get("/api/orders/1").set("x-order-code", code);
      expect(r.status).toBe(404);
      expect(r.body).toEqual({ errors: ["заказ не найден или код доступа неверный"] });
    }
  });

  it("испорченный JSON - 400, а не 500", async () => {
    const r = await request(app).post("/api/orders").set("content-type", "application/json").send("{oops");
    expect(r.status).toBe(400);
  });
});
