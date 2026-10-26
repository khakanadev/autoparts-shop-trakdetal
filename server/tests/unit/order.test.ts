import { describe, expect, it } from "vitest";
import {
  MAX_QTY_PER_LINE, allowedTransitions, canTransition, checkStock, orderTotal, returnsStock,
  validateOrderRequest, type OrderRequest, type StockInfo,
} from "../../src/domain/order.js";

const customer = { name: "ООО Трак", phone: "+7 (900) 123-45-67" };

const stock = new Map<number, StockInfo>([
  [1, { partId: 1, sku: "BRK-01", price: 4200, qty: 10, isActive: true }],
  [2, { partId: 2, sku: "FLT-07", price: 950.1, qty: 3, isActive: true }],
  [3, { partId: 3, sku: "LMP-02", price: 12000, qty: 0, isActive: true }],
  [4, { partId: 4, sku: "OLD-01", price: 100, qty: 5, isActive: false }],
]);

const req = (items: OrderRequest["items"], c: OrderRequest["customer"] = customer): OrderRequest => ({ customer: c, items });

describe("проверка запроса на заказ", () => {
  it("корректный заказ без ошибок", () => {
    expect(validateOrderRequest(req([{ partId: 1, qty: 2 }]))).toEqual([]);
  });

  it("пустой заказ", () => {
    expect(validateOrderRequest(req([]))).toContain("заказ не содержит позиций");
  });

  it.each([
    [0, false], [-1, false], [1.5, false], [1, true], [MAX_QTY_PER_LINE, true], [MAX_QTY_PER_LINE + 1, false],
  ])("количество %d допустимо: %s", (qty, ok) => {
    expect(validateOrderRequest(req([{ partId: 1, qty }])).length === 0).toBe(ok);
  });

  it("повтор позиции", () => {
    const e = validateOrderRequest(req([{ partId: 1, qty: 1 }, { partId: 1, qty: 2 }]));
    expect(e).toContain("позиция 1 указана дважды");
  });

  it.each([
    ["+79001234567", true], ["89001234567", true], ["900123456", false], ["+7900123456789012", false], ["телефон", false],
  ])("телефон %s допустим: %s", (phone, ok) => {
    const e = validateOrderRequest(req([{ partId: 1, qty: 1 }], { name: "Иван", phone }));
    expect(e.length === 0).toBe(ok);
  });

  it("имя и почта", () => {
    const e = validateOrderRequest(req([{ partId: 1, qty: 1 }], { name: " ", phone: "+79001234567", email: "x@" }));
    expect(e).toEqual(["укажите имя покупателя", "некорректный адрес электронной почты"]);
  });
});

describe("проверка остатков", () => {
  it("ровно весь остаток можно продать", () => {
    expect(checkStock([{ partId: 2, qty: 3 }], stock)).toEqual([]);
  });

  it("на единицу больше остатка - отказ", () => {
    expect(checkStock([{ partId: 2, qty: 4 }], stock)).toEqual(["недостаточно FLT-07: на складе 3, нужно 4"]);
  });

  it("нулевой остаток, неизвестный и снятый с продажи товар", () => {
    expect(checkStock([{ partId: 3, qty: 1 }, { partId: 99, qty: 1 }, { partId: 4, qty: 1 }], stock)).toEqual([
      "недостаточно LMP-02: на складе 0, нужно 1",
      "товар 99 не найден",
      "товар OLD-01 снят с продажи",
    ]);
  });
});

describe("сумма заказа", () => {
  it("считается в копейках без ошибки округления", () => {
    // 950.10 * 3 в числах с плавающей точкой даёт 2850.2999999999997
    expect(orderTotal([{ partId: 2, qty: 3 }], stock)).toBe(2850.3);
    expect(orderTotal([{ partId: 1, qty: 2 }, { partId: 2, qty: 1 }], stock)).toBe(9350.1);
  });
});

describe("статусы заказа", () => {
  it("основной путь разрешён", () => {
    expect(canTransition("new", "confirmed")).toBe(true);
    expect(canTransition("confirmed", "shipped")).toBe(true);
    expect(canTransition("shipped", "completed")).toBe(true);
  });

  it.each([
    ["new", "shipped"], ["shipped", "cancelled"], ["completed", "new"], ["cancelled", "confirmed"], ["confirmed", "new"],
  ] as const)("переход %s -> %s запрещён", (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it("из конечных статусов переходов нет", () => {
    expect(allowedTransitions("completed")).toEqual([]);
    expect(allowedTransitions("cancelled")).toEqual([]);
  });

  it("отмена до отгрузки возвращает товар на склад", () => {
    expect(returnsStock("new", "cancelled")).toBe(true);
    expect(returnsStock("confirmed", "cancelled")).toBe(true);
    expect(returnsStock("shipped", "completed")).toBe(false);
  });
});
