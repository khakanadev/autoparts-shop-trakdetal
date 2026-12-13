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

// Случаи из отзыва руководителя: раньше каждый давал 500 «внутренняя ошибка сервера».
// Заглушка базы падает при любом обращении, значит, все они отсекаются ещё до SQL.
describe("неверные входные данные - 400 с понятным сообщением", () => {
  const order = { customer: { name: "Иван", phone: "+79001234567" }, items: [{ partId: 1, qty: 1 }] };
  const admin = { "x-admin-token": "secret" };
  const errorsOf = async (r: request.Test, status = 400) => {
    const res = await r;
    expect(res.status).toBe(status);
    return res.body.errors as string[];
  };

  it("VIN числом", async () => {
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, vin: 1234567890123456 })))
      .toEqual(["VIN: ожидается строка из 17 символов, получено число"]);
  });

  it("имя числом", async () => {
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, customer: { name: 12345, phone: "+79001234567" } })))
      .toEqual(["имя покупателя: ожидается текст, получено число"]);
  });

  it("пустая позиция заказа", async () => {
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, items: [null] })))
      .toEqual(["строка 1 заказа: ожидается объект { partId, qty }, получено null"]);
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, items: [{}] })))
      .toContain("строка 1 заказа: не указан номер товара partId");
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, items: [{ partId: "abc", qty: 1 }] })))
      .toEqual(['строка 1 заказа: номер товара partId - целое число от 1 до 2147483647, получено "abc"']);
  });

  it("/api/parts/abc и номер товара вне пределов", async () => {
    expect(await errorsOf(request(app).get("/api/parts/abc")))
      .toEqual(['номер товара: ожидается целое число от 1 до 2147483647, получено "abc"']);
    for (const id of ["0", "-5", "1.5", "2147483648"]) {
      expect((await request(app).get(`/api/parts/${id}`)).status).toBe(400);
    }
  });

  it("слишком большой номер заказа", async () => {
    expect(await errorsOf(request(app).get("/api/orders/99999999999").set("x-order-code", "ABCD-EFGH-JKMN-PQRS")))
      .toEqual(['номер заказа: ожидается целое число от 1 до 2147483647, получено "99999999999"']);
  });

  it("числовые фильтры каталога: все ошибки сразу", async () => {
    expect(await errorsOf(request(app).get("/api/parts?makeId=abc&year=99999"))).toEqual([
      'марка (makeId): ожидается целое число от 1 до 32767, получено "abc"',
      'год выпуска (year): ожидается целое число от 1 до 9999, получено "99999"',
    ]);
    expect((await request(app).get("/api/parts?modelId=2147483648")).status).toBe(400);
    expect((await request(app).get("/api/models?makeId=99999999999")).status).toBe(400);
  });

  it("номер в адресе раздела администратора", async () => {
    const attempts = [
      request(app).get("/api/admin/orders/abc").set(admin),
      request(app).patch("/api/admin/orders/abc").set(admin).send({ status: "cancelled" }),
      request(app).put("/api/admin/parts/abc").set(admin).send({ name: "Деталь" }),
      request(app).patch("/api/admin/parts/99999999999").set(admin).send({ price: 10 }),
      request(app).post("/api/admin/parts/1.5/stock").set(admin).send({ delta: 1 }),
      request(app).get("/api/admin/parts/abc/movements").set(admin),
    ];
    for (const r of await Promise.all(attempts)) {
      expect(r.status).toBe(400);
      expect(r.body.errors[0]).toMatch(/^номер (заказа|товара): ожидается целое число/);
    }
  });

  it("правка товара и остатка: значения неверного типа", async () => {
    expect(await errorsOf(request(app).patch("/api/admin/parts/1").set(admin).send({ price: "abc", isActive: "yes", minQty: 1e12 })))
      .toEqual([
        'цена: ожидается число больше нуля, получено "abc"',
        'признак продажи isActive: ожидается true или false, получено "yes"',
        "минимальный остаток - целое число от 0 до 999999",
      ]);
    for (const delta of ["5", 1e10, 0, null]) {
      expect(await errorsOf(request(app).post("/api/admin/parts/1/stock").set(admin).send({ delta })))
        .toEqual(["изменение остатка - ненулевое целое число от -999999 до 999999"]);
    }
  });

  it("неизвестный статус в фильтре заказов", async () => {
    expect((await errorsOf(request(app).get("/api/admin/orders?status=lost").set(admin)))[0]).toContain("статус (status)");
  });

  it("символ NUL в тексте, который PostgreSQL не хранит", async () => {
    expect(await errorsOf(request(app).get("/api/parts?q=%00"))).toEqual(["недопустимый символ NUL (код 0) в запросе"]);
    expect(await errorsOf(request(app).post("/api/orders").send({ ...order, customer: { name: "Иван\u0000", phone: "+79001234567" } })))
      .toEqual(["недопустимый символ NUL (код 0) в запросе"]);
    expect(await errorsOf(request(app).post("/api/admin/import?name=a.csv").set(admin).set("content-type", "text/csv")
      .send("sku;name\nA;\u0000\n"))).toEqual(["файл содержит символ NUL (код 0): ожидается текстовый CSV"]);
  });

  it("битая %-кодировка в адресе - 400, тело больше 5 МБ - 413", async () => {
    expect(await errorsOf(request(app).get("/api/vin/%E0%A4%A"))).toEqual(["некорректный адрес: ошибка в %-кодировке"]);
    const big = JSON.stringify({ ...order, note: "x".repeat(5 * 1024 * 1024) });
    expect(await errorsOf(request(app).post("/api/orders").set("content-type", "application/json").send(big), 413))
      .toEqual(["слишком большой запрос: не более 5 МБ"]);
  });
});
