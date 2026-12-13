// Интеграционные тесты на настоящей PostgreSQL. Без переменной DB_HOST пропускаются,
// поэтому юнит-тесты можно запускать на машине без базы.
import { readFileSync } from "node:fs";
import request from "supertest";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/api/app.js";
import { settingsFromEnv } from "../../src/config.js";
import { applySchema, createPool } from "../../src/db.js";
import { hashAccessCode } from "../../src/domain/accessCode.js";

const enabled = Boolean(process.env.DB_HOST);
const TOKEN = "test-token";

// Тесты пересоздают схему, поэтому работают только с отдельной тестовой базой
if (enabled && !String(process.env.DB_NAME).endsWith("_test")) {
  throw new Error("интеграционные тесты запускаются только на базе с именем *_test");
}

describe.skipIf(!enabled)("API на реальной базе", () => {
  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  const partId = async (sku: string) =>
    (await pool.query<{ id: number }>("SELECT id FROM part WHERE sku = $1", [sku])).rows[0].id;
  const qty = async (sku: string) =>
    (await pool.query<{ qty: number }>("SELECT s.qty FROM stock s JOIN part p ON p.id = s.part_id WHERE p.sku = $1", [sku])).rows[0].qty;
  /** Любая позиция, которой на складе хватит на несколько заказов */
  const inStock = async () => (await pool.query<{ id: number }>(
    "SELECT p.id FROM part p JOIN stock s ON s.part_id = p.id WHERE p.is_active AND s.qty >= 5 ORDER BY p.id LIMIT 1",
  )).rows[0].id;
  const auth = { "x-admin-token": TOKEN };

  beforeAll(async () => {
    process.env.LOG_SILENT = "1";
    pool = createPool(settingsFromEnv());
    // Чистая база перед прогоном: пересоздаём схему public и применяем скрипты заново
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    await applySchema(pool);
    await applySchema(pool); // второй прогон проверяет идемпотентность скриптов
    app = createApp(pool, TOKEN);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("повторное применение seed.sql не дублирует данные", async () => {
    const r = await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM part");
    expect(r.rows[0].n).toBe(30);
  });

  // Сценарий «колодки с 2012» - как test_find_by_make_model_year в примере руководителя t26_autoparts
  it("подбор по марке, модели и году учитывает диапазон применимости", async () => {
    const makes = (await request(app).get("/api/makes")).body as { id: number; name: string }[];
    const volvo = makes.find((m) => m.name === "Volvo")!;
    const models = (await request(app).get(`/api/models?makeId=${volvo.id}`)).body as { id: number; name: string }[];
    const fh = models.find((m) => m.name === "FH")!;

    const y2015 = (await request(app).get(`/api/parts?modelId=${fh.id}&year=2015`)).body as { sku: string }[];
    const y2008 = (await request(app).get(`/api/parts?modelId=${fh.id}&year=2008`)).body as { sku: string }[];
    expect(y2015.map((p) => p.sku)).toContain("BRK-VF-001");          // колодки с 2012
    expect(y2008.map((p) => p.sku)).not.toContain("BRK-VF-001");
    expect(y2008.map((p) => p.sku)).toContain("FLT-VF-001");          // фильтр с 2005
  });

  it("поиск по тексту находит по OEM-номеру", async () => {
    const r = await request(app).get("/api/parts?q=21707132");
    expect(r.body.map((p: { sku: string }) => p.sku)).toEqual(["FLT-VF-001"]);
  });

  it("VIN: расшифровка марки и списка моделей; ошибка формата - 400", async () => {
    const ok = await request(app).get("/api/vin/YV2RT40A1BB123456");
    expect(ok.status).toBe(200);
    expect(ok.body.make).toBe("Volvo");
    expect(ok.body.modelYear).toBe(2011);
    expect(ok.body.models.map((m: { name: string }) => m.name)).toContain("FH");

    const bad = await request(app).get("/api/vin/YV2RT40A1BB12345O");
    expect(bad.status).toBe(400);
  });

  it("заказ списывает остаток и пишет журнал движения", async () => {
    const id = await partId("BRK-VF-001");
    const before = await qty("BRK-VF-001");
    const r = await request(app).post("/api/orders").send({
      customer: { name: "ООО Трак", phone: "+79001112233" },
      items: [{ partId: id, qty: 2 }],
      vin: "YV2RT40A1BB123456",
    });
    expect(r.status).toBe(201);
    expect(r.body.total).toBe(19600);
    expect(await qty("BRK-VF-001")).toBe(before - 2);
    const mv = await pool.query("SELECT delta FROM stock_movement WHERE order_id = $1", [r.body.id]);
    expect(mv.rows).toEqual([{ delta: -2 }]);
  });

  // То же, что test_order_is_all_or_nothing в примере t26_autoparts, но на настоящей PostgreSQL
  it("заказ - всё или ничего: при нехватке одной позиции другие не списываются", async () => {
    const a = await partId("FLT-VF-001");
    const b = await partId("ENG-MB-004"); // на складе 1
    const before = await qty("FLT-VF-001");
    const orders = (await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM orders")).rows[0].n;
    const r = await request(app).post("/api/orders").send({
      customer: { name: "ИП Петров", phone: "+79004445566" },
      items: [{ partId: a, qty: 1 }, { partId: b, qty: 2 }],
    });
    expect(r.status).toBe(409);
    expect(r.body.errors[0]).toContain("недостаточно ENG-MB-004");
    expect(await qty("FLT-VF-001")).toBe(before);
    expect((await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM orders")).rows[0].n).toBe(orders);
  });

  it("две параллельные покупки последней единицы: успешна только одна", async () => {
    const id = await partId("ENG-MB-004");
    const order = (phone: string) => request(app).post("/api/orders").send({
      customer: { name: "Гонка", phone }, items: [{ partId: id, qty: 1 }],
    });
    const [r1, r2] = await Promise.all([order("+79000000001"), order("+79000000002")]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    expect(await qty("ENG-MB-004")).toBe(0);
  });

  it("отмена заказа до отгрузки возвращает товар; запрещённый переход - 400", async () => {
    const id = await partId("SUS-VF-001");
    const before = await qty("SUS-VF-001");
    const o = await request(app).post("/api/orders").send({
      customer: { name: "Иван", phone: "+79007778899" }, items: [{ partId: id, qty: 3 }],
    });
    const auth = { "x-admin-token": TOKEN };
    expect((await request(app).patch(`/api/admin/orders/${o.body.id}`).set(auth).send({ status: "shipped" })).status).toBe(400);
    expect((await request(app).patch(`/api/admin/orders/${o.body.id}`).set(auth).send({ status: "cancelled" })).status).toBe(200);
    expect(await qty("SUS-VF-001")).toBe(before);
  });

  it("администрирование без токена запрещено", async () => {
    expect((await request(app).get("/api/admin/orders")).status).toBe(401);
    expect((await request(app).get("/api/admin/orders").set("x-admin-token", "wrong")).status).toBe(401);
  });

  it("импорт прайс-листа: корректные строки в каталог, отклонённые - в import_rejected", async () => {
    const csv = readFileSync(new URL("../../../exchange/price_list.csv", import.meta.url), "utf8");
    const r = await request(app).post("/api/admin/import?name=price_list.csv")
      .set("x-admin-token", TOKEN).set("content-type", "text/csv").send(csv);
    expect(r.body).toEqual({ accepted: 6, created: 5, rejected: 8 });
    expect(await qty("FLT-VF-001")).toBe(72);
    const rej = await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM import_rejected");
    expect(rej.rows[0].n).toBe(8);
  });

  it("повторный импорт того же файла не создаёт дублей", async () => {
    const csv = readFileSync(new URL("../../../exchange/price_list.csv", import.meta.url), "utf8");
    const parts = async () => (await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM part")).rows[0].n;
    const before = await parts();
    const r = await request(app).post("/api/admin/import?name=price_list.csv")
      .set("x-admin-token", TOKEN).set("content-type", "text/csv").send(csv);
    expect(r.body).toEqual({ accepted: 6, created: 0, rejected: 8 });
    expect(await parts()).toBe(before);
  });

  it("выгрузка сводки: CSV с заголовком, позиции без продаж - с нулём (LEFT JOIN)", async () => {
    const r = await request(app).get("/api/admin/export").set("x-admin-token", TOKEN);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("text/csv");
    const lines = r.text.trim().split("\n");
    expect(lines[0]).toBe("Артикул;Наименование;Категория;Остаток;Минимум;Продано;К закупке");
    expect(lines).toContain("FLT-DF-007;Фильтр масляный;Фильтры;25;2;0;0");
    expect(lines).toHaveLength(1 + 35);
  });

  it("отчёт содержит все разделы", async () => {
    const r = await request(app).get("/api/admin/reports").set("x-admin-token", TOKEN);
    expect(Object.keys(r.body).sort()).toEqual(["byCategory", "byDay", "lowStock", "rejected", "top"]);
    expect(r.body.lowStock.map((x: { sku: string }) => x.sku)).toContain("ENG-MB-004");
  });

  // --- Обмен с 1С. Тест играет роль обработки 1С: держит «справочник номенклатуры» в Map,
  // записывает в него присланные сайтом изменения и подтверждает их, как это делает 1С.
  describe("синхронизация с 1С", () => {
    type Item = Record<string, unknown>;
    const nom = new Map<string, Item>();
    const sync = async (items = [...nom.values()]) => {
      const r = await request(app).post("/api/1c/sync").set("x-admin-token", TOKEN).send({ Товары: items });
      expect(r.status).toBe(200);
      return r.body as { Создано: number; Обновлено: number; Скрыто: number; Конфликтов: number;
        Ошибки: { Артикул: string; Причина: string }[]; Изменения: Item[] };
    };
    /** «1С» записывает изменения сайта к себе и подтверждает их */
    const take = async (changes: Item[]) => {
      for (const ch of changes) {
        const { Артикул, Наименование, Категория, Производитель, Цена, Описание, ПометкаУдаления } = ch;
        nom.set(String(Артикул), { Артикул, Наименование, Категория, Производитель, Цена, Описание, ПометкаУдаления });
      }
      const r = await request(app).post("/api/1c/ack").set("x-admin-token", TOKEN)
        .send({ Товары: changes.map((ch) => ({ Артикул: ch.Артикул, Хеш: ch.Хеш })) });
      return r.body.Подтверждено as number;
    };
    const part = async (sku: string) => (await pool.query<{ id: number; name: string; price: number; active: boolean }>(
      "SELECT id, name, price, is_active AS active FROM part WHERE sku = $1", [sku])).rows[0];

    it("без токена обмен запрещён", async () => {
      expect((await request(app).post("/api/1c/sync").send({ Товары: [] })).status).toBe(401);
    });

    it("первый обмен: весь каталог сайта уходит в 1С, после подтверждения отправлять нечего", async () => {
      const first = await sync();
      expect(first.Изменения).toHaveLength(35);
      const brk = first.Изменения.find((x) => x.Артикул === "BRK-VF-001")!;
      expect(brk).toMatchObject({ Наименование: "Колодки тормозные дисковые передние Textar (Volvo)", Марка: "Volvo" });
      expect(brk.Описание).toMatch(/^Применимость: Volvo FH 2012-.*OEM: 85126133$/);
      expect(await take(first.Изменения)).toBe(35);

      const again = await sync();
      expect(again).toMatchObject({ Создано: 0, Обновлено: 0, Скрыто: 0, Конфликтов: 0, Ошибки: [], Изменения: [] });
      const st = await request(app).get("/api/admin/1c").set("x-admin-token", TOKEN);
      expect(st.body).toMatchObject({ online: true, pending: [] });
    });

    it("правка в 1С применяется на сайте, остаток при этом не меняется", async () => {
      const before = await qty("FLT-VF-001");
      const item = nom.get("FLT-VF-001")!;
      nom.set("FLT-VF-001", { ...item, Цена: 1777, Наименование: "Фильтр масляный усиленный Mann-Filter (Volvo)" });
      const r = await sync();
      expect(r).toMatchObject({ Обновлено: 1, Конфликтов: 0, Изменения: [] });
      expect(await part("FLT-VF-001")).toMatchObject({ name: "Фильтр масляный усиленный", price: 1777 });
      expect(await qty("FLT-VF-001")).toBe(before);
    });

    it("новый товар из 1С: создаётся с нулевым остатком, новая группа становится категорией", async () => {
      nom.set("TST-1C-001", {
        Артикул: "TST-1C-001", Наименование: "Брызговик задний Norma (Volvo)", Категория: "Кузовные мелочи",
        Производитель: "Norma", Цена: 1500, Описание: "Применимость: Volvo FH 2015-. OEM: X-100", ПометкаУдаления: false,
      });
      const r = await sync();
      expect(r).toMatchObject({ Создано: 1, Ошибки: [], Изменения: [] });
      expect(await part("TST-1C-001")).toMatchObject({ name: "Брызговик задний", price: 1500, active: true });
      expect(await qty("TST-1C-001")).toBe(0);
      const fit = await pool.query("SELECT year_from FROM fitment WHERE part_id = $1", [(await part("TST-1C-001")).id]);
      expect(fit.rows).toEqual([{ year_from: 2015 }]);
    });

    it("правка в админке уходит в 1С при следующем обмене", async () => {
      const { id } = await part("ENG-VF-001");
      const put = await request(app).put(`/api/admin/parts/${id}`).set("x-admin-token", TOKEN).send({
        name: "Ремень поликлиновой привода генератора", category: "Двигатель", brand: "Gates",
        oem: "20531889", price: 3333, fits: "Volvo FH 2008-",
      });
      expect(put.status).toBe(200);
      const r = await sync();
      expect(r.Конфликтов).toBe(0);
      expect(r.Изменения.map((x) => x.Артикул)).toEqual(["ENG-VF-001"]);
      expect(r.Изменения[0]).toMatchObject({ Цена: 3333, Описание: "Применимость: Volvo FH 2008-. OEM: 20531889" });
      expect(await take(r.Изменения)).toBe(1);
      expect((await sync()).Изменения).toEqual([]);
    });

    it("правка с двух сторон одновременно: побеждает сайт", async () => {
      await pool.query("UPDATE part SET price = 111 WHERE sku = 'ENG-SC-002'");
      nom.set("ENG-SC-002", { ...nom.get("ENG-SC-002")!, Цена: 222 });
      const r = await sync();
      expect(r.Конфликтов).toBe(1);
      expect((await part("ENG-SC-002")).price).toBe(111);
      expect(r.Изменения).toEqual([expect.objectContaining({ Артикул: "ENG-SC-002", Цена: 111 })]);
      await take(r.Изменения);
      expect(await sync()).toMatchObject({ Конфликтов: 0, Изменения: [] });
    });

    it("пометка удаления в 1С снимает с продажи, снятие в админке ставит пометку в 1С", async () => {
      nom.set("BOD-VF-001", { ...nom.get("BOD-VF-001")!, ПометкаУдаления: true });
      expect((await sync()).Обновлено).toBe(1);
      expect((await part("BOD-VF-001")).active).toBe(false);

      const { id } = await part("BOD-SC-002");
      await request(app).patch(`/api/admin/parts/${id}`).set("x-admin-token", TOKEN).send({ isActive: false });
      const r = await sync();
      expect(r.Изменения).toEqual([expect.objectContaining({ Артикул: "BOD-SC-002", ПометкаУдаления: true })]);
      await take(r.Изменения);
    });

    it("ошибочные товары из 1С отклоняются с причиной, остальные принимаются", async () => {
      const bad = [
        { Наименование: "Без артикула", Категория: "Фильтры", Производитель: "X", Цена: 10 },
        { Артикул: "TST-1C-002", Наименование: "Деталь Bosch", Категория: "Фильтры", Производитель: "Bosch", Цена: 10, Описание: "Применимость: Volvo FX" },
        { Артикул: "TST-1C-003", Наименование: "Деталь без цены", Категория: "Фильтры", Производитель: "Bosch", Цена: 0 },
      ];
      const r = await sync([...nom.values(), ...bad]);
      expect(r.Создано).toBe(0);
      expect(r.Ошибки.map((e) => e.Причина).join(" | ")).toMatch(/не заполнен артикул.*нет модели "FX".*больше нуля/);
      expect(await part("TST-1C-002")).toBeUndefined();
    });

    it("товар, удалённый в 1С окончательно, снимается с продажи", async () => {
      nom.delete("TST-1C-001");
      const r = await sync();
      expect(r.Скрыто).toBe(1);
      expect((await part("TST-1C-001")).active).toBe(false);
    });

    it("админка: новый товар проверяется, уходит в 1С; повтор артикула - 409", async () => {
      const body = { sku: "tst-adm-001", name: "Датчик давления масла", category: "Двигатель", brand: "Bosch",
        price: 2500, fits: "MAN TGX 2010-|MAN TGS", qty: 7, minQty: 2 };
      const ok = await request(app).post("/api/admin/parts").set("x-admin-token", TOKEN).send(body);
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ sku: "TST-ADM-001", qty: 7, minQty: 2 });
      expect((await request(app).post("/api/admin/parts").set("x-admin-token", TOKEN).send(body)).status).toBe(409);
      const bad = await request(app).post("/api/admin/parts").set("x-admin-token", TOKEN).send({ ...body, sku: "x", price: -1 });
      expect(bad.status).toBe(400);

      const r = await sync();
      expect(r.Изменения).toEqual([expect.objectContaining({
        Артикул: "TST-ADM-001", Наименование: "Датчик давления масла Bosch (MAN)", Остаток: 7, Марка: "MAN" })]);
    });
  });

  describe("данные покупателя хранятся в заказе", () => {
    const adminList = async () =>
      (await request(app).get("/api/admin/orders").set(auth)).body as { id: number; customer: string; phone: string }[];

    it("новый заказ с тем же телефоном не меняет имя и почту в прежнем заказе", async () => {
      const partId = await inStock();
      const first = await request(app).post("/api/orders").send({
        customer: { name: "Иван Петров", phone: "+79005550101", email: "ivan@example.ru" }, items: [{ partId, qty: 1 }],
      });
      const second = await request(app).post("/api/orders").send({
        customer: { name: "Чужое Имя", phone: "+7 (900) 555-01-01" }, items: [{ partId, qty: 1 }],
      });
      expect([first.status, second.status]).toEqual([201, 201]);

      const list = await adminList();
      expect(list.find((o) => o.id === first.body.id)).toMatchObject({ customer: "Иван Петров", phone: "+79005550101" });
      expect(list.find((o) => o.id === second.body.id)).toMatchObject({ customer: "Чужое Имя", phone: "+79005550101" });
      const saved = await pool.query(
        "SELECT customer_name, customer_email FROM orders WHERE id = ANY($1) ORDER BY id", [[first.body.id, second.body.id]]);
      expect(saved.rows).toEqual([
        { customer_name: "Иван Петров", customer_email: "ivan@example.ru" },
        { customer_name: "Чужое Имя", customer_email: null },
      ]);
      // карточку покупателя форма заказа тоже не переписывает
      const card = await pool.query("SELECT name, email FROM customer WHERE phone = '+79005550101'");
      expect(card.rows).toEqual([{ name: "Иван Петров", email: "ivan@example.ru" }]);
    });

    it("миграция переносит данные покупателя в заказы, оформленные до появления столбцов", async () => {
      // заказ старой версии: столбцы уже есть, но не заполнены
      await pool.query("ALTER TABLE orders ALTER COLUMN customer_name DROP NOT NULL, ALTER COLUMN customer_phone DROP NOT NULL");
      const cust = (await pool.query<{ id: number }>(
        "INSERT INTO customer (name, phone) VALUES ('ООО Старый', '+79005550202') RETURNING id")).rows[0].id;
      const old = (await pool.query<{ id: number }>("INSERT INTO orders (customer_id) VALUES ($1) RETURNING id", [cust])).rows[0].id;

      await applySchema(pool, false);

      const r = await pool.query("SELECT customer_name, customer_phone FROM orders WHERE id = $1", [old]);
      expect(r.rows).toEqual([{ customer_name: "ООО Старый", customer_phone: "+79005550202" }]);
      const cols = await pool.query(
        `SELECT column_name, is_nullable FROM information_schema.columns
         WHERE table_name = 'orders' AND column_name IN ('customer_name', 'customer_phone') ORDER BY column_name`);
      expect(cols.rows).toEqual([
        { column_name: "customer_name", is_nullable: "NO" },
        { column_name: "customer_phone", is_nullable: "NO" },
      ]);
    });
  });

  describe("просмотр заказа по коду доступа", () => {
    const HIDDEN = { errors: ["заказ не найден или код доступа неверный"] };
    const place = async (name: string, phone: string, qtyToBuy = 1) => {
      const r = await request(app).post("/api/orders").send({
        customer: { name, phone, email: "buyer@example.ru" }, items: [{ partId: await inStock(), qty: qtyToBuy }],
      });
      expect(r.status).toBe(201);
      return r.body as { id: number; total: number; accessCode: string };
    };
    const missingId = async () => (await pool.query<{ n: number }>("SELECT max(id) + 1000 AS n FROM orders")).rows[0].n;

    it("оформление выдаёт код доступа, с ним покупатель видит свой заказ; в базе только хеш", async () => {
      const placed = await place("Анна Смирнова", "+79005550303");
      expect(placed.accessCode).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);

      const own = await request(app).get(`/api/orders/${placed.id}`).set("x-order-code", placed.accessCode);
      expect(own.status).toBe(200);
      expect(own.body).toMatchObject({
        id: placed.id, status: "new", customer: "Анна Смирнова", phone: "+79005550303", email: "buyer@example.ru",
      });
      expect(own.body.items).toHaveLength(1);
      // код можно ввести строчными буквами и без дефисов
      const typed = placed.accessCode.toLowerCase().replace(/-/g, "");
      expect((await request(app).get(`/api/orders/${placed.id}`).set("x-order-code", typed)).status).toBe(200);

      const row = await pool.query<{ hash: string; json: string }>(
        "SELECT access_hash AS hash, row_to_json(o)::text AS json FROM orders o WHERE id = $1", [placed.id]);
      expect(row.rows[0].hash).toBe(hashAccessCode(placed.accessCode));
      expect(row.rows[0].json).not.toContain(placed.accessCode.replace(/-/g, ""));
    });

    it("доступ к чужому заказу: без кода, с чужим кодом и по несуществующему номеру - одинаковый 404", async () => {
      const victim = await place("Пётр Васильев", "+79005550404");
      const other = await place("Посторонний", "+79005550505");
      const attempts = await Promise.all([
        request(app).get(`/api/orders/${victim.id}`),
        request(app).get(`/api/orders/${victim.id}`).set("x-order-code", other.accessCode),
        request(app).get(`/api/orders/${await missingId()}`).set("x-order-code", other.accessCode),
      ]);
      for (const r of attempts) {
        expect(r.status).toBe(404);
        expect(r.body).toEqual(HIDDEN);
        expect(r.text).not.toMatch(/Васильев|79005550404|buyer@/);
      }
      // своим кодом - только свой заказ
      expect((await request(app).get(`/api/orders/${other.id}`).set("x-order-code", other.accessCode)).status).toBe(200);
    });

    it("права администратора: по токену - список и любой заказ без кода; без токена или с кодом вместо токена - 401", async () => {
      const placed = await place("Ольга Кузнецова", "+79005550606", 2);
      const list = await request(app).get("/api/admin/orders").set(auth);
      expect(list.status).toBe(200);
      expect(list.body.find((o: { id: number }) => o.id === placed.id))
        .toMatchObject({ customer: "Ольга Кузнецова", phone: "+79005550606", units: 2 });

      const one = await request(app).get(`/api/admin/orders/${placed.id}`).set(auth);
      expect(one.status).toBe(200);
      expect(one.body).toMatchObject({ id: placed.id, customer: "Ольга Кузнецова", status: "new", next: ["confirmed", "cancelled"] });
      const patch = await request(app).patch(`/api/admin/orders/${placed.id}`).set(auth).send({ status: "confirmed" });
      expect(patch.body).toEqual({ id: placed.id, status: "confirmed" });
      expect((await request(app).get(`/api/admin/orders/${await missingId()}`).set(auth)).status).toBe(404);

      const denied = await Promise.all([
        request(app).get(`/api/admin/orders/${placed.id}`),
        request(app).get(`/api/admin/orders/${placed.id}`).set("x-admin-token", placed.accessCode),
        request(app).get("/api/admin/orders").set("x-order-code", placed.accessCode),
        request(app).patch(`/api/admin/orders/${placed.id}`).set("x-order-code", placed.accessCode).send({ status: "cancelled" }),
      ]);
      expect(denied.map((r) => r.status)).toEqual([401, 401, 401, 401]);
      expect((await request(app).get(`/api/admin/orders/${placed.id}`).set(auth)).body.status).toBe("confirmed");
    });

    it("заказ, оформленный до появления кодов, покупателю не открывается; администратор его видит", async () => {
      const placed = await place("Сергей Орлов", "+79005550707");
      await pool.query("UPDATE orders SET access_hash = NULL WHERE id = $1", [placed.id]);
      const r = await request(app).get(`/api/orders/${placed.id}`).set("x-order-code", placed.accessCode);
      expect(r.status).toBe(404);
      expect(r.body).toEqual(HIDDEN);
      expect((await request(app).get(`/api/admin/orders/${placed.id}`).set(auth)).body.customer).toBe("Сергей Орлов");
    });
  });

  it("приход и корректировка остатка пишут журнал движения; уйти в минус нельзя", async () => {
    const id = await partId("SUS-VF-001");
    const before = await qty("SUS-VF-001");
    const receipt = await request(app).post(`/api/admin/parts/${id}/stock`).set(auth).send({ delta: 5 });
    expect(receipt.body).toEqual({ partId: id, qty: before + 5 });
    const minus = await request(app).post(`/api/admin/parts/${id}/stock`).set(auth).send({ delta: -(before + 6), reason: "adjust" });
    expect(minus.status).toBe(400);
    expect(minus.body.errors).toEqual([`остаток не может стать отрицательным: сейчас ${before + 5}`]);
    expect((await request(app).post("/api/admin/parts/2147483647/stock").set(auth).send({ delta: 1 })).status).toBe(404);
    const journal = await request(app).get(`/api/admin/parts/${id}/movements`).set(auth);
    expect(journal.body[0]).toMatchObject({ delta: 5, reason: "receipt", orderId: null });
    expect(await qty("SUS-VF-001")).toBe(before + 5);
  });

  describe("проверка входных данных на реальной базе", () => {
    it("номер на границе столбца INT: 2147483647 - «не найдено», 2147483648 - 400, а не ошибка базы", async () => {
      expect((await request(app).get("/api/parts/2147483647")).status).toBe(404);
      expect((await request(app).get("/api/parts/2147483648")).status).toBe(400);
      expect((await request(app).get("/api/admin/orders/2147483647").set(auth)).status).toBe(404);
      const r = await request(app).get("/api/orders/2147483647").set("x-order-code", "ABCD-EFGH-JKMN-PQRS");
      expect(r.status).toBe(404);
      // граничные значения фильтров помещаются в SMALLINT и просто ничего не находят
      const parts = await request(app).get("/api/parts?makeId=32767&categoryId=32767&year=9999");
      expect(parts.status).toBe(200);
      expect(parts.body).toEqual([]);
    });
  });
});
