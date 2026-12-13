// HTTP API. Модуль ничего не создаёт сам: пул соединений и настройки приходят аргументами.
import express, { type NextFunction, type Request, type Response } from "express";
import type { Pool } from "pg";
import { MAX_PRICE } from "../domain/card.js";
import { INT_MAX, MAX_QTY, SMALLINT_MAX, hasNul, isIntIn, isRecord, parseIntParam, shown } from "../domain/input.js";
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

/** Номер из адреса (/api/parts/:id): не число или больше предела столбца - 400, а не ошибка базы и 500. */
const idParam = (req: Request, what: string): number => {
  const r = parseIntParam(req.params.id, what);
  if (r.error !== undefined) throw new DomainError([r.error]);
  return r.value;
};

/** Числовые фильтры строки запроса: пустой - без фильтра, неверные - 400 со списком всех ошибок. */
function queryNumbers<K extends string>(
  query: Request["query"], spec: Record<K, [what: string, min: number, max: number]>,
): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  const errors: string[] = [];
  for (const key of Object.keys(spec) as K[]) {
    const raw = query[key];
    if (raw === undefined || raw === "") continue;
    const [what, min, max] = spec[key];
    const r = parseIntParam(raw, what, min, max);
    if (r.error !== undefined) errors.push(r.error);
    else out[key] = r.value;
  }
  if (errors.length) throw new DomainError(errors);
  return out;
}

const STATUSES = Object.keys(STATUS_TITLES) as OrderStatus[];

/** Один и тот же ответ для чужого и несуществующего заказа: по нему нельзя узнать, что заказ есть. */
const ORDER_HIDDEN = "заказ не найден или код доступа неверный";

export function createApp(pool: Pool, adminToken: string) {
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  // Символ NUL (\u0000) PostgreSQL в тексте не хранит: такой запрос - ошибка клиента (400), а не базы (500)
  app.use((req: Request, _res: Response, next: NextFunction) => {
    next(hasNul(req.body) || hasNul(req.query) ? new DomainError(["недопустимый символ NUL (код 0) в запросе"]) : undefined);
  });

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
  app.get("/api/models", wrap(async (req, res) => {
    const { makeId } = queryNumbers(req.query, { makeId: ["марка (makeId)", 1, SMALLINT_MAX] });
    res.json(await catalog.listModels(pool, makeId));
  }));
  app.get("/api/categories", wrap(async (_req, res) => res.json(await catalog.listCategories(pool))));

  app.get("/api/parts", wrap(async (req, res) => {
    const q = req.query;
    const filters = queryNumbers(q, {
      categoryId: ["категория (categoryId)", 1, SMALLINT_MAX],
      makeId: ["марка (makeId)", 1, SMALLINT_MAX],
      modelId: ["модель (modelId)", 1, INT_MAX],
      year: ["год выпуска (year)", 1, 9999],
    });
    res.json(await catalog.findParts(pool, {
      text: typeof q.q === "string" ? q.q.slice(0, 100) : undefined,
      ...filters,
      inStock: q.inStock === "1",
    }));
  }));

  app.get("/api/parts/:id", wrap(async (req, res) => {
    const part = await catalog.getPart(pool, idParam(req, "номер товара"));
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
    const order = await getOrderByCode(pool, idParam(req, "номер заказа"), req.header("x-order-code"));
    if (!order) return res.status(404).json({ errors: [ORDER_HIDDEN] });
    res.json({ ...order, next: allowedTransitions(order.status) });
  }));

  // --- Администрирование: всё по токену X-Admin-Token, код покупателя администратору не нужен ---
  app.get("/api/admin/orders", requireAdmin, wrap(async (req, res) => {
    const status = req.query.status;
    if (status !== undefined && status !== "" && !STATUSES.includes(status as OrderStatus)) {
      throw new DomainError([`статус (status): один из ${STATUSES.join(", ")}, получено ${shown(status)}`]);
    }
    const rows = await listOrders(pool, status ? (status as OrderStatus) : undefined);
    res.json(rows.map((o) => ({ ...o, next: allowedTransitions(o.status) })));
  }));

  app.get("/api/admin/orders/:id", requireAdmin, wrap(async (req, res) => {
    const order = await getOrder(pool, idParam(req, "номер заказа"));
    if (!order) return res.status(404).json({ errors: ["заказ не найден"] });
    res.json({ ...order, next: allowedTransitions(order.status) });
  }));

  app.patch("/api/admin/orders/:id", requireAdmin, wrap(async (req, res) => {
    const id = idParam(req, "номер заказа");
    const to = req.body?.status as OrderStatus;
    if (!STATUSES.includes(to)) return res.status(400).json({ errors: ["неизвестный статус"] });
    res.json({ id, status: await changeStatus(pool, id, to) });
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
    const id = idParam(req, "номер товара");
    if (!(await editPart(pool, id, req.body ?? {}))) return res.status(404).json({ errors: ["товар не найден"] });
    res.json(await catalog.getPart(pool, id));
  }));

  app.patch("/api/admin/parts/:id", requireAdmin, wrap(async (req, res) => {
    const id = idParam(req, "номер товара");
    const { price, isActive, minQty } = isRecord(req.body) ? req.body : {};
    const errors: string[] = [];
    if (price !== undefined && !(typeof price === "number" && Number.isFinite(price) && price > 0)) {
      errors.push(`цена: ожидается число больше нуля, получено ${shown(price)}`);
    } else if (typeof price === "number" && price > MAX_PRICE) {
      errors.push("слишком большая цена");
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
      errors.push(`признак продажи isActive: ожидается true или false, получено ${shown(isActive)}`);
    }
    if (minQty !== undefined && !isIntIn(minQty, 0, MAX_QTY)) errors.push(`минимальный остаток - целое число от 0 до ${MAX_QTY}`);
    if (errors.length) return res.status(400).json({ errors });
    const ok = await catalog.updatePart(pool, id, {
      price: price as number | undefined, isActive: isActive as boolean | undefined, minQty: minQty as number | undefined,
    });
    if (!ok) return res.status(404).json({ errors: ["товар не найден"] });
    res.json(await catalog.getPart(pool, id));
  }));

  app.post("/api/admin/parts/:id/stock", requireAdmin, wrap(async (req, res) => {
    const id = idParam(req, "номер товара");
    const reason = req.body?.reason === "adjust" ? "adjust" : "receipt";
    const qty = await adjustStock(pool, id, req.body?.delta, reason);
    res.json({ partId: id, qty });
  }));

  app.get("/api/admin/parts/:id/movements", requireAdmin, wrap(async (req, res) => {
    res.json(await reports.stockMovements(pool, idParam(req, "номер товара")));
  }));

  app.post("/api/admin/import", requireAdmin, express.text({ type: "*/*", limit: "5mb" }), wrap(async (req, res) => {
    const name = String(req.query.name ?? "upload.csv");
    const csv = String(req.body ?? "");
    if (csv.includes("\u0000")) throw new DomainError(["файл содержит символ NUL (код 0): ожидается текстовый CSV"]);
    const result = await importPriceList(new PgPriceStore(pool), name, csv);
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
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    if (err instanceof DomainError) {
      res.status(err.status).json({ errors: err.errors });
      return;
    }
    if (err instanceof SyntaxError) {
      res.status(400).json({ errors: ["некорректный JSON"] });
      return;
    }
    // Ошибки разбора самого запроса в express и body-parser: тело больше 5 МБ (413), битая %-кодировка адреса (400)
    if (typeof err.status === "number" && err.status >= 400 && err.status < 500) {
      const text = err.type === "entity.too.large" ? "слишком большой запрос: не более 5 МБ"
        : err instanceof URIError ? "некорректный адрес: ошибка в %-кодировке" : "некорректный запрос";
      res.status(err.status).json({ errors: [text] });
      return;
    }
    log.error(err.stack ?? err.message);
    res.status(500).json({ errors: ["внутренняя ошибка сервера"] });
  });

  return app;
}
