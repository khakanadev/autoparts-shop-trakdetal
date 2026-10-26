// Правила заказа: проверка запроса, остатков, расчёт суммы и переходы статусов.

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

export function validateOrderRequest(req: OrderRequest): string[] {
  const errors: string[] = [];
  const c = req.customer;
  if (!c || !c.name || c.name.trim().length < 2) errors.push("укажите имя покупателя");
  if (!c || !PHONE.test(normalizePhone(c.phone ?? ""))) errors.push("телефон: от 10 до 15 цифр");
  if (c?.email && !EMAIL.test(c.email)) errors.push("некорректный адрес электронной почты");
  if (!Array.isArray(req.items) || req.items.length === 0) {
    errors.push("заказ не содержит позиций");
    return errors;
  }
  if (req.items.length > MAX_LINES) errors.push(`в заказе не более ${MAX_LINES} позиций`);
  const seen = new Set<number>();
  for (const line of req.items) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      errors.push(`позиция ${line.partId}: количество должно быть целым положительным`);
    } else if (line.qty > MAX_QTY_PER_LINE) {
      errors.push(`позиция ${line.partId}: не более ${MAX_QTY_PER_LINE} шт. в одной строке`);
    }
    if (seen.has(line.partId)) errors.push(`позиция ${line.partId} указана дважды`);
    seen.add(line.partId);
  }
  return errors;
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
