import { afterEach, describe, expect, it, vi } from "vitest";
import { api, sumKopecks } from "./client";

const reply = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("клиент API: заказ покупателя", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("оформление возвращает номер, сумму и код доступа", async () => {
    vi.stubGlobal("fetch", reply(201, { id: 7, total: 9800, accessCode: "7KQ2-M9XD-4TPA-HB3N" }));
    const r = await api.placeOrder({ customer: { name: "Иван", phone: "+79001234567" }, items: [{ partId: 1, qty: 1 }] });
    expect(r.accessCode).toBe("7KQ2-M9XD-4TPA-HB3N");
  });

  it("код доступа уходит в заголовке X-Order-Code, а не в адресе", async () => {
    const fetchMock = reply(200, { id: 7, status: "new", items: [] });
    vi.stubGlobal("fetch", fetchMock);
    await api.order(7, "7KQ2-M9XD-4TPA-HB3N");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/orders/7");
    expect(init?.headers).toEqual({ "x-order-code": "7KQ2-M9XD-4TPA-HB3N" });
  });

  it("чужой заказ: ответ 404 превращается в ошибку с текстом сервера", async () => {
    vi.stubGlobal("fetch", reply(404, { errors: ["заказ не найден или код доступа неверный"] }));
    await expect(api.order(7, "AAAA-AAAA-AAAA-AAAA"))
      .rejects.toMatchObject({ status: 404, errors: ["заказ не найден или код доступа неверный"] });
  });

  it("сумма строк заказа в копейках без ошибки округления", () => {
    expect(sumKopecks([{ price: 950.1, qty: 3 }, { price: 0.1, qty: 2 }])).toBe(2850.5);
    expect(sumKopecks([])).toBe(0);
  });
});
