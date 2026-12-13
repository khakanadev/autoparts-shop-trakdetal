// Правила заказа: проверка запроса, остатков, расчёт суммы и переходы статусов.
import { INT_MAX, isIntIn, isRecord, shown, typeName } from "./input.js";
import { validateVin } from "./vin.js";

export type OrderStatus = "new" | "confirmed" | "shipped" | "completed" | "cancelled";

export const STATUS_TITLES: Record<OrderStatus, string> = {
  new: "Новый",
  confirmed: "Подтверждён",
  shipped: "Отгружен",
  completed: "Выполнен",
  cancelled: "Отменён",
};

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["completed"],
  completed: [],
  cancelled: [],
};

export const MAX_QTY_PER_LINE = 100;
export const MAX_LINES = 50;
export const MAX_NAME = 200;
/** Наибольшая длина адреса электронной почты по RFC 5321 */
export const MAX_EMAIL = 254;

export interface OrderLine {
  partId: number;
  qty: number;
}

export interface Customer {
  name: string;
  phone: string;
  email?: string | null;
}

export interface OrderRequest {
  customer: Customer;
  items: OrderLine[];
  vin?: string | null;
}

/** Состояние позиции на складе на момент оформления. */
export interface StockInfo {
  partId: number;
  sku: string;
  price: number;
  qty: number;
  isActive: boolean;
}

const PHONE = /^\+?\d{10,15}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s()-]/g, "");
}

/** Текстовое поле: нет значения - "", строка - без пробелов по краям, другой тип - ошибка и null. */
function textField(v: unknown, what: string, errors: string[]): string | null {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v.trim();
  errors.push(`${what}: ожидается текст, получено ${typeName(v)}`);
  return null;
}

/**
 * Разбирает запрос на заказ в том виде, как он пришёл по HTTP: типы полей не гарантированы, поэтому
 * каждое поле сначала проверяется на тип (имя числом, VIN числом, позиция null - понятная ошибка,
 * а не исключение и ответ 500). Возвращает все ошибки сразу; без ошибок - заказ с нормализованными
 * данными: имя без пробелов по краям, телефон только из цифр и «+», VIN без пробелов и дефисов.
 */
export function parseOrderRequest(input: unknown): { order?: OrderRequest; errors: string[] } {
  const errors: string[] = [];
  const req = isRecord(input) ? input : {};

  let name: string | null = null;
  let phone: string | null = null;
  let email: string | null = null;
  if (req.customer !== undefined && req.customer !== null && !isRecord(req.customer)) {
    errors.push(`покупатель: ожидается объект { name, phone, email }, получено ${typeName(req.customer)}`);
  } else {
    const c = isRecord(req.customer) ? req.customer : {};
    name = textField(c.name, "имя покупателя", errors);
    if (name !== null && name.length < 2) errors.push("укажите имя покупателя");
    else if (name !== null && name.length > MAX_NAME) errors.push(`имя покупателя: не длиннее ${MAX_NAME} символов`);
    const rawPhone = textField(c.phone, "телефон", errors);
    phone = rawPhone === null ? null : normalizePhone(rawPhone);
    if (phone !== null && !PHONE.test(phone)) errors.push("телефон: от 10 до 15 цифр");
    email = textField(c.email, "электронная почта", errors);
    if (email && !EMAIL.test(email)) errors.push("некорректный адрес электронной почты");
    else if (email && email.length > MAX_EMAIL) errors.push(`адрес электронной почты: не длиннее ${MAX_EMAIL} символов`);
  }

  const items: OrderLine[] = [];
  if (!Array.isArray(req.items) || req.items.length === 0) {
    errors.push("заказ не содержит позиций");
  } else if (req.items.length > MAX_LINES) {
    errors.push(`в заказе не более ${MAX_LINES} позиций`);
  } else {
    const seen = new Set<number>();
    req.items.forEach((line: unknown, i) => {
      const row = `строка ${i + 1} заказа`;
      if (!isRecord(line)) {
        errors.push(`${row}: ожидается объект { partId, qty }, получено ${typeName(line)}`);
        return;
      }
      const { partId, qty } = line;
      const idOk = isIntIn(partId, 1, INT_MAX);
      if (partId === undefined || partId === null) errors.push(`${row}: не указан номер товара partId`);
      else if (!idOk) errors.push(`${row}: номер товара partId - целое число от 1 до ${INT_MAX}, получено ${shown(partId)}`);
      const label = idOk ? `позиция ${partId}` : row;
      if (!isIntIn(qty, 1, Number.MAX_SAFE_INTEGER)) errors.push(`${label}: количество должно быть целым положительным`);
      else if (qty > MAX_QTY_PER_LINE) errors.push(`${label}: не более ${MAX_QTY_PER_LINE} шт. в одной строке`);
      if (!idOk) return;
      if (seen.has(partId)) errors.push(`позиция ${partId} указана дважды`);
      seen.add(partId);
      if (isIntIn(qty, 1, MAX_QTY_PER_LINE)) items.push({ partId, qty });
    });
  }

  let vin: string | null = null;
  if (req.vin !== undefined && req.vin !== null && req.vin !== "") {
    const check = validateVin(req.vin);
    errors.push(...check.errors.map((e) => `VIN: ${e}`));
    vin = check.vin;
  }

  if (errors.length || name === null || phone === null) return { errors };
  return { errors, order: { customer: { name, phone, email: email || null }, items, vin } };
}

/** Только список ошибок запроса на заказ (пустой - запрос корректен). */
export function validateOrderRequest(input: unknown): string[] {
  return parseOrderRequest(input).errors;
}

/** Проверяет, что каждую позицию можно продать. Пустой список - можно оформлять. */
export function checkStock(items: OrderLine[], stock: Map<number, StockInfo>): string[] {
  const errors: string[] = [];
  for (const line of items) {
    const s = stock.get(line.partId);
    if (!s) {
      errors.push(`товар ${line.partId} не найден`);
    } else if (!s.isActive) {
      errors.push(`товар ${s.sku} снят с продажи`);
    } else if (s.qty < line.qty) {
      errors.push(`недостаточно ${s.sku}: на складе ${s.qty}, нужно ${line.qty}`);
    }
  }
  return errors;
}

/** Сумма в копейках считается целыми числами, чтобы не накапливать ошибку округления. */
export function orderTotal(items: OrderLine[], stock: Map<number, StockInfo>): number {
  const kopecks = items.reduce((sum, line) => {
    const price = stock.get(line.partId)?.price ?? 0;
    return sum + Math.round(price * 100) * line.qty;
  }, 0);
  return kopecks / 100;
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function allowedTransitions(from: OrderStatus): OrderStatus[] {
  return TRANSITIONS[from] ?? [];
}

/** Отмена возвращает товар на склад, только если он ещё не отгружен. */
export function returnsStock(from: OrderStatus, to: OrderStatus): boolean {
  return to === "cancelled" && (from === "new" || from === "confirmed");
}
