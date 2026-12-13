import { describe, expect, it } from "vitest";
import {
  MAX_LINES, MAX_QTY_PER_LINE, allowedTransitions, canTransition, checkStock, orderTotal, parseOrderRequest, returnsStock,
  validateOrderRequest, type OrderRequest, type StockInfo,
} from "../../src/domain/order.js";

const customer = { name: "ООО Трак", phone: "+7 (900) 123-45-67" };

// Набор товаров BRK-01, FLT-07, LMP-02 - как в test_t26.py примера руководителя t26_autoparts
// (цена FLT-07 изменена на 950.10, чтобы проверить счёт в копейках), плюс снятый с продажи OLD-01.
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

describe("типы данных в запросе на заказ (ответ 400, а не 500)", () => {
  const ok = { customer: { name: "Иван", phone: "+79001234567" }, items: [{ partId: 1, qty: 1 }] };

  it("корректный запрос нормализуется: имя без пробелов, телефон из цифр, VIN без дефисов", () => {
    const r = parseOrderRequest({
      customer: { name: "  ООО Трак ", phone: "+7 (900) 123-45-67", email: "" }, items: [{ partId: 3, qty: 2 }], vin: "yv2-rt40a1bb123456",
    });
    expect(r).toEqual({
      errors: [],
      order: { customer: { name: "ООО Трак", phone: "+79001234567", email: null }, items: [{ partId: 3, qty: 2 }], vin: "YV2RT40A1BB123456" },
    });
  });

  it.each([
    ["имя числом", { ...ok, customer: { name: 12345, phone: "+79001234567" } }, "имя покупателя: ожидается текст, получено число"],
    ["телефон числом", { ...ok, customer: { name: "Иван", phone: 79001234567 } }, "телефон: ожидается текст, получено число"],
    ["почта объектом", { ...ok, customer: { ...ok.customer, email: { a: 1 } } }, "электронная почта: ожидается текст, получено объект"],
    ["покупатель строкой", { ...ok, customer: "Иван" }, "покупатель: ожидается объект { name, phone, email }, получено строка"],
    ["VIN числом", { ...ok, vin: 1234567890123456 }, "VIN: ожидается строка из 17 символов, получено число"],
    ["VIN списком", { ...ok, vin: ["YV2RT40A1BB123456"] }, "VIN: ожидается строка из 17 символов, получено список"],
    ["позиции не списком", { ...ok, items: "1" }, "заказ не содержит позиций"],
  ])("%s", (_, body, message) => {
    expect(validateOrderRequest(body)).toEqual([message]);
  });

  it("пустая позиция: null, пустой объект, позиция без товара", () => {
    expect(validateOrderRequest({ ...ok, items: [null] })).toEqual(["строка 1 заказа: ожидается объект { partId, qty }, получено null"]);
    expect(validateOrderRequest({ ...ok, items: [{}] })).toEqual([
      "строка 1 заказа: не указан номер товара partId", "строка 1 заказа: количество должно быть целым положительным",
    ]);
    expect(validateOrderRequest({ ...ok, items: [{ partId: 1, qty: 1 }, { qty: 1 }] }))
      .toEqual(["строка 2 заказа: не указан номер товара partId"]);
  });

  it.each([
    ["строка", "abc", '"abc"'], ["дробное", 1.5, "1.5"], ["ноль", 0, "0"], ["больше предела INT", 99999999999, "99999999999"],
    ["логическое", true, "логическое значение"],
  ])("номер товара - %s: ошибка с полученным значением", (_, partId, got) => {
    expect(validateOrderRequest({ ...ok, items: [{ partId, qty: 1 }] }))
      .toEqual([`строка 1 заказа: номер товара partId - целое число от 1 до 2147483647, получено ${got}`]);
  });

  it("количество строкой не принимается", () => {
    expect(validateOrderRequest({ ...ok, items: [{ partId: 1, qty: "2" }] })).toEqual(["позиция 1: количество должно быть целым положительным"]);
  });

  it(`больше ${MAX_LINES} строк - одна ошибка, а не по ошибке на строку`, () => {
    const items = Array.from({ length: MAX_LINES + 1 }, () => null);
    expect(validateOrderRequest({ ...ok, items })).toEqual([`в заказе не более ${MAX_LINES} позиций`]);
  });

  it("тело запроса не объект: все обязательные поля отсутствуют", () => {
    expect(validateOrderRequest(null)).toEqual(["укажите имя покупателя", "телефон: от 10 до 15 цифр", "заказ не содержит позиций"]);
    expect(validateOrderRequest([1, 2])).toEqual(["укажите имя покупателя", "телефон: от 10 до 15 цифр", "заказ не содержит позиций"]);
  });

  it("слишком длинные имя и почта", () => {
    const e = validateOrderRequest({ ...ok, customer: { name: "Я".repeat(201), phone: "+79001234567", email: `${"a".repeat(250)}@x.ru` } });
    expect(e).toEqual(["имя покупателя: не длиннее 200 символов", "адрес электронной почты: не длиннее 254 символов"]);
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
