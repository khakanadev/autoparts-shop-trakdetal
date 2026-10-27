import { describe, expect, it } from "vitest";
import type { Part } from "./api/client";
import { cartTotal, clampQty } from "./cart";

const part = (price: number, qty: number) => ({ id: 1, price, qty }) as Part;

describe("корзина", () => {
  it.each([
    [0, 5, 1], [3, 5, 3], [5, 5, 5], [6, 5, 5], [2.7, 5, 2], [NaN, 5, 1],
  ])("количество %d при остатке %d -> %d", (qty, available, expected) => {
    expect(clampQty(qty, available)).toBe(expected);
  });

  it("сумма в копейках без ошибки округления", () => {
    expect(cartTotal([{ part: part(950.1, 10), qty: 3 }])).toBe(2850.3);
  });
});
