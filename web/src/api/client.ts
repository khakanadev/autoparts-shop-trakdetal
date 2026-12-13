// Тонкая обёртка над fetch: все запросы к серверу проходят здесь.

export interface Part {
  id: number;
  sku: string;
  name: string;
  category: string;
  categoryId: number;
  brand: string;
  oemNumber: string | null;
  price: number;
  qty: number;
  minQty: number;
  isActive: boolean;
  fits: string[];
  fitsText: string;
}

/** Карточка товара для создания и правки в админке */
export interface PartForm {
  sku?: string;
  name: string;
  category: string;
  brand: string;
  oem: string;
  price: number | string;
  fits: string;
  qty?: number | string;
  minQty?: number | string;
}

export interface OneCStatus {
  lastSeenAt: string | null;
  online: boolean;
  errors: { Артикул: string; Причина: string }[];
  pending: { sku: string; name: string }[];
  log: { id: number; sku: string; direction: "from1c" | "to1c"; action: string; createdAt: string }[];
}

export interface Ref {
  id: number;
  name: string;
}

export type OrderStatus = "new" | "confirmed" | "shipped" | "completed" | "cancelled";

export const STATUS_TITLES: Record<OrderStatus, string> = {
  new: "Новый",
  confirmed: "Подтверждён",
  shipped: "Отгружен",
  completed: "Выполнен",
  cancelled: "Отменён",
};

export interface OrderSummary {
  id: number;
  status: OrderStatus;
  vin: string | null;
  createdAt: string;
  customer: string;
  phone: string;
  total: number;
  units: number;
  next: OrderStatus[];
}

/** Ответ на оформление: код доступа показывается покупателю один раз */
export interface PlacedOrder {
  id: number;
  total: number;
  accessCode: string;
}

/** Заказ глазами покупателя (по номеру и коду доступа) */
export interface OrderDetails {
  id: number;
  status: OrderStatus;
  vin: string | null;
  createdAt: string;
  customer: string;
  phone: string;
  email: string | null;
  items: { partId: number; sku: string; name: string; qty: number; price: number }[];
}

export interface VinInfo {
  vin: string;
  errors: string[];
  warnings: string[];
  wmi?: string;
  make?: string | null;
  makeId?: number | null;
  modelYear?: number | null;
  models?: { id: number; name: string }[];
}

export class ApiError extends Error {
  constructor(public status: number, public errors: string[], public body?: unknown) {
    super(errors.join("; "));
  }
}

const TOKEN_KEY = "adminToken";

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* хранилище недоступно - токен живёт до перезагрузки */
  }
}

async function request<T>(
  method: string, url: string, body?: unknown, raw = false, extra: Record<string, string> = {},
): Promise<T> {
  const headers: Record<string, string> = { ...extra };
  if (url.startsWith("/api/admin")) headers["x-admin-token"] = getToken();
  if (body !== undefined) headers["content-type"] = raw ? "text/csv" : "application/json";
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : raw ? String(body) : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.errors ?? [`ошибка ${res.status}`], data);
  return data as T;
}

const qs = (params: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && v !== false) p.set(k, String(v === true ? 1 : v));
  return p.toString();
};

export const api = {
  makes: () => request<Ref[]>("GET", "/api/makes"),
  models: (makeId?: number) => request<(Ref & { makeId: number })[]>("GET", `/api/models?${qs({ makeId })}`),
  categories: () => request<Ref[]>("GET", "/api/categories"),
  parts: (f: { q?: string; categoryId?: number; makeId?: number; modelId?: number; year?: number; inStock?: boolean }) =>
    request<Part[]>("GET", `/api/parts?${qs(f)}`),
  vin: (vin: string) => request<VinInfo>("GET", `/api/vin/${encodeURIComponent(vin)}`),
  placeOrder: (body: { customer: { name: string; phone: string; email?: string }; items: { partId: number; qty: number }[]; vin?: string }) =>
    request<PlacedOrder>("POST", "/api/orders", body),
  /** Код доступа передаётся заголовком, а не в адресе: адреса попадают в журналы сервера и историю браузера */
  order: (id: number, code: string) => request<OrderDetails>("GET", `/api/orders/${id}`, undefined, false, { "x-order-code": code }),

  adminOrders: (status?: OrderStatus) => request<OrderSummary[]>("GET", `/api/admin/orders?${qs({ status })}`),
  setStatus: (id: number, status: OrderStatus) => request("PATCH", `/api/admin/orders/${id}`, { status }),
  adminParts: (q?: string) => request<Part[]>("GET", `/api/admin/parts?${qs({ q })}`),
  updatePart: (id: number, patch: { price?: number; isActive?: boolean; minQty?: number }) =>
    request<Part>("PATCH", `/api/admin/parts/${id}`, patch),
  createPart: (form: PartForm) => request<Part>("POST", "/api/admin/parts", form),
  editPart: (id: number, form: PartForm) => request<Part>("PUT", `/api/admin/parts/${id}`, form),
  oneC: () => request<OneCStatus>("GET", "/api/admin/1c"),
  adjustStock: (id: number, delta: number, reason: "receipt" | "adjust") =>
    request<{ qty: number }>("POST", `/api/admin/parts/${id}/stock`, { delta, reason }),
  importPrices: (name: string, csv: string) =>
    request<{ accepted: number; created: number; rejected: number }>("POST", `/api/admin/import?${qs({ name })}`, csv, true),
  reports: () => request<{
    byCategory: { category: string; orders: number; units: number; revenue: number }[];
    lowStock: { sku: string; name: string; qty: number; min_qty: number }[];
    byDay: { day: string; orders: number; revenue: number }[];
    top: { sku: string; name: string; units: number; revenue: number }[];
    rejected: { id: number; sourceFile: string; lineNo: number; raw: string; reason: string }[];
  }>("GET", "/api/admin/reports"),
};

/** Скачивает сводку остатков: заголовок с токеном не передать обычной ссылкой, поэтому через fetch. */
export async function downloadSummary(): Promise<void> {
  const res = await fetch("/api/admin/export", { headers: { "x-admin-token": getToken() } });
  if (!res.ok) throw new ApiError(res.status, [`ошибка ${res.status}`]);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "svodka_ostatkov.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/** Сумма строк заказа в копейках, как на сервере: без ошибки округления чисел с плавающей точкой */
export const sumKopecks = (rows: { price: number; qty: number }[]) =>
  rows.reduce((s, r) => s + Math.round(r.price * 100) * r.qty, 0) / 100;

export const rub = (n: number) =>
  new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(n);
