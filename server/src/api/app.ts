// HTTP API. Модуль ничего не создаёт сам: пул соединений и настройки приходят аргументами.
import express, { type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import { STATUS_TITLES, allowedTransitions, type OrderStatus } from "../domain/order.js";
import { decodeVin, validateVin } from "../domain/vin.js";
import * as catalog from "../repository/catalog.js";
import * as reports from "../repository/reports.js";
import { toSummaryCsv } from "../domain/summary.js";
import { PgPriceStore } from "../repository/priceStore.js";
import { importPriceList } from "../service/importPrices.js";
import { ackFromOneC, oneCStatus, syncFromOneC } from "../service/oneCSync.js";
import { createPart, editPart } from "../service/parts.js";
import {
  DomainError, adjustStock, changeStatus, getOrder, getOrderByCode, listOrders, placeOrder,
} from "../service/orders.js";
import { log } from "../log.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;

// Express 4 не ловит ошибки async-обработчиков сам - оборачиваем
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

const int = (v: unknown): number | undefined => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isInteger(n) && n > 0 ? n : undefined;
};

const STATUSES = Object.keys(STATUS_TITLES) as OrderStatus[];

/** Один и тот же ответ для чужого и несуществующего заказа: по нему нельзя узнать, что заказ есть. */
const ORDER_HIDDEN = "заказ не найден или код доступа неверный";

export function createApp(pool: Pool, adminToken: string) {
  const app = express();
  app.use(express.json({ limit: "5mb" }));

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    if (!adminToken || req.header("x-admin-token") !== adminToken) {
      res.status(401).json({ errors: ["нужен токен администратора"] });
      return;
    }
    next();
  };

  app.get("/api/health", wrap(async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  }));

  // --- Каталог и подбор ---
  app.get("/api/makes", wrap(async (_req, res) => res.json(await catalog.listMakes(pool))));
  app.get("/api/models", wrap(async (req, res) => res.json(await catalog.listModels(pool, int(req.query.makeId)))));
  app.get("/api/categories", wrap(async (_req, res) => res.json(await catalog.listCategories(pool))));

  app.get("/api/parts", wrap(async (req, res) => {
    const q = req.query;
    res.json(await catalog.findParts(pool, {
      text: typeof q.q === "string" ? q.q.slice(0, 100) : undefined,
      categoryId: int(q.categoryId),
      makeId: int(q.makeId),
      modelId: int(q.modelId),
      year: int(q.year),
      inStock: q.inStock === "1",
    }));
  }));

  app.get("/api/parts/:id", wrap(async (req, res) => {
    const part = await catalog.getPart(pool, Number(req.params.id));
    if (!part) return res.status(404).json({ errors: ["товар не найден"] });
    res.json(part);
  }));

  app.get("/api/vin/:vin", wrap(async (req, res) => {
    const check = validateVin(req.params.vin);
    if (check.errors.length) return res.status(400).json(check);
    const decoded = decodeVin(check.vin, await catalog.wmiMap(pool));
    const makes = await catalog.listMakes(pool);
    const make = makes.find((m) => m.name === decoded.make) ?? null;
    const models = make ? await catalog.listModels(pool, make.id) : [];
    res.json({ ...check, ...decoded, makeId: make?.id ?? null, models });
  }));

  // --- Заказы ---
  app.post("/api/orders", wrap(async (req, res) => {
    const order = await placeOrder(pool, req.body ?? {});
    log.info(`оформлен заказ ${order.id} на сумму ${order.total}`);
    res.status(201).json(order);
  }));

  // Покупатель открывает заказ только с кодом доступа, выданным при оформлении (заголовок X-Order-Code).
  // Без кода, с чужим кодом и для несуществующего номера - одинаковый ответ 404 без персональных данных.
  app.get("/api/orders/:id", wrap(async (req, res) => {
    const order = await getOrderByCode(pool, Number(req.params.id), req.header("x-order-code"));
    if (!order) return res.status(404).json({ errors: [ORDER_HIDDEN] });
    res.json({ ...order, next: allowedTransitions(order.status) });
  }));

  // --- Администрирование: всё по токену X-Admin-Token, код покупателя администратору не нужен ---
  app.get("/api/admin/orders", requireAdmin, wrap(async (req, res) => {
    const status = STATUSES.includes(req.query.status as OrderStatus) ? (req.query.status as OrderStatus) : undefined;
    const rows = await listOrders(pool, status);
    res.json(rows.map((o) => ({ ...o, next: allowedTransitions(o.status) })));
  }));

  app.get("/api/admin/orders/:id", requireAdmin, wrap(async (req, res) => {
    const order = await getOrder(pool, Number(req.params.id));
    if (!order) return res.status(404).json({ errors: ["заказ не найден"] });
    res.json({ ...order, next: allowedTransitions(order.status) });
  }));

  app.patch("/api/admin/orders/:id", requireAdmin, wrap(async (req, res) => {
    const to = req.body?.status as OrderStatus;
    if (!STATUSES.includes(to)) return res.status(400).json({ errors: ["неизвестный статус"] });
    res.json({ id: Number(req.params.id), status: await changeStatus(pool, Number(req.params.id), to) });
  }));

  app.get("/api/admin/parts", requireAdmin, wrap(async (req, res) => {
    res.json(await catalog.findParts(pool, {
      text: typeof req.query.q === "string" ? req.query.q : undefined, includeInactive: true, limit: 500,
    }));
  }));

  app.post("/api/admin/parts", requireAdmin, wrap(async (req, res) => {
    const id = await createPart(pool, req.body ?? {});
    log.info(`товар ${id} создан в админке`);
    res.status(201).json(await catalog.getPart(pool, id));
  }));

  app.put("/api/admin/parts/:id", requireAdmin, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!(await editPart(pool, id, req.body ?? {}))) return res.status(404).json({ errors: ["товар не найден"] });
    res.json(await catalog.getPart(pool, id));
  }));

  app.patch("/api/admin/parts/:id", requireAdmin, wrap(async (req, res) => {
    const { price, isActive, minQty } = req.body ?? {};
    if (price !== undefined && !(typeof price === "number" && price > 0)) {
      return res.status(400).json({ errors: ["цена должна быть больше нуля"] });
    }
    if (minQty !== undefined && !(Number.isInteger(minQty) && minQty >= 0)) {
      return res.status(400).json({ errors: ["минимальный остаток - целое не меньше 0"] });
    }
    const ok = await catalog.updatePart(pool, Number(req.params.id), { price, isActive, minQty });
    if (!ok) return res.status(404).json({ errors: ["товар не найден"] });
    res.json(await catalog.getPart(pool, Number(req.params.id)));
  }));

  app.post("/api/admin/parts/:id/stock", requireAdmin, wrap(async (req, res) => {
    const reason = req.body?.reason === "adjust" ? "adjust" : "receipt";
    const qty = await adjustStock(pool, Number(req.params.id), Number(req.body?.delta), reason);
    res.json({ partId: Number(req.params.id), qty });
  }));

  app.get("/api/admin/parts/:id/movements", requireAdmin, wrap(async (req, res) => {
    res.json(await reports.stockMovements(pool, Number(req.params.id)));
  }));

  app.post("/api/admin/import", requireAdmin, express.text({ type: "*/*", limit: "5mb" }), wrap(async (req, res) => {
    const name = String(req.query.name ?? "upload.csv");
    const result = await importPriceList(new PgPriceStore(pool), name, String(req.body ?? ""));
    log.info(`импорт ${name}: принято ${result.accepted}, новых ${result.created}, отклонено ${result.rejected}`);
    res.json(result);
  }));

  // Выгрузка сводки остатков для учётной системы (тот же формат, что у команды export)
  app.get("/api/admin/export", requireAdmin, wrap(async (_req, res) => {
    res.type("text/csv; charset=utf-8")
      .attachment("svodka_ostatkov.csv")
      .send(toSummaryCsv(await reports.stockSummary(pool)));
  }));

  app.get("/api/admin/1c", requireAdmin, wrap(async (_req, res) => res.json(await oneCStatus(pool))));

  // --- Обмен с 1С: обработка в 1С вызывает эти адреса по таймеру с тем же токеном администратора ---
  app.post("/api/1c/sync", requireAdmin, wrap(async (req, res) => {
    const r = await syncFromOneC(pool, req.body);
    if (r.Создано || r.Обновлено || r.Скрыто || r.Изменения.length) {
      log.info(`1С: создано ${r.Создано}, обновлено ${r.Обновлено}, скрыто ${r.Скрыто}, `
        + `конфликтов ${r.Конфликтов}, к отправке в 1С ${r.Изменения.length}, ошибок ${r.Ошибки.length}`);
    }
    res.json(r);
  }));

  app.post("/api/1c/ack", requireAdmin, wrap(async (req, res) => res.json(await ackFromOneC(pool, req.body))));

  app.get("/api/admin/reports", requireAdmin, wrap(async (_req, res) => {
    const [byCategory, low, byDay, top, rejected] = await Promise.all([
      reports.salesByCategory(pool), reports.lowStock(pool), reports.salesByDay(pool),
      reports.topParts(pool), reports.rejectedImports(pool),
    ]);
    res.json({ byCategory, lowStock: low, byDay, top, rejected });
  }));

  // Единая обработка ошибок: предметные - с понятным текстом, остальные - 500 и запись в журнал
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    if (err instanceof DomainError) {
      res.status(err.status).json({ errors: err.errors });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ errors: ["некорректный JSON"] });
      return;
    }
    log.error(err.stack ?? err.message);
    res.status(500).json({ errors: ["внутренняя ошибка сервера"] });
  });

  return app;
}
