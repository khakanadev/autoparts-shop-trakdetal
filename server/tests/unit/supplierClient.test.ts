// Адаптер HTTP-сервиса поставщика: вместо сети - заглушка fetch, вместо ожидания - мгновенный sleep.
import { describe, expect, it } from "vitest";
import { SupplierClient, SupplierError } from "../../src/supplierClient.js";

/** Заглушка fetch: отдаёт заготовленные ответы или ошибки по очереди и считает вызовы. */
function fakeFetch(...answers: (Response | Error)[]) {
  const calls: { url: string; signal?: AbortSignal | null }[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, signal: init?.signal });
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a!;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const pauses: number[] = [];
const sleep = async (ms: number) => void pauses.push(ms);
const csv = () => new Response("sku;name\nA-1;Фильтр\n", { status: 200 });

describe("клиент поставщика", () => {
  it("возвращает текст прайс-листа и передаёт сигнал таймаута", async () => {
    const f = fakeFetch(csv());
    const text = await new SupplierClient("http://s/p.csv", { fetch: f.fn, sleep }).priceList();
    expect(text).toContain("Фильтр");
    expect(f.calls[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("после сетевой ошибки и ответа 503 повторяет с нарастающей паузой", async () => {
    pauses.length = 0;
    const f = fakeFetch(new TypeError("fetch failed"), new Response("", { status: 503 }), csv());
    const text = await new SupplierClient("http://s/p.csv", { fetch: f.fn, sleep, pauseMs: 100 }).priceList();
    expect(text).toContain("A-1");
    expect(f.calls).toHaveLength(3);
    expect(pauses).toEqual([100, 200]);
  });

  it("ответ 404 не повторяется: ошибка запроса сразу", async () => {
    const f = fakeFetch(new Response("", { status: 404 }), csv());
    await expect(new SupplierClient("http://s/x.csv", { fetch: f.fn, sleep }).priceList()).rejects.toThrow("404");
    expect(f.calls).toHaveLength(1);
  });

  it("после всех неудачных попыток - собственная ошибка SupplierError", async () => {
    const f = fakeFetch(new Error("timeout"), new Error("timeout"), new Error("timeout"));
    const err = await new SupplierClient("http://s/p.csv", { fetch: f.fn, sleep }).priceList().catch((e) => e);
    expect(err).toBeInstanceOf(SupplierError);
    expect(err.message).toContain("после 3 попыток");
  });
});
