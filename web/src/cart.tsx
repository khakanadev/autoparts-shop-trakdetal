// Корзина покупателя. Хранится в localStorage, чтобы не терялась при перезагрузке страницы.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Part } from "./api/client";

export interface CartLine {
  part: Part;
  qty: number;
}

interface CartApi {
  lines: CartLine[];
  vin: string;
  setVin: (vin: string) => void;
  add: (part: Part, qty?: number) => void;
  setQty: (partId: number, qty: number) => void;
  remove: (partId: number) => void;
  clear: () => void;
  count: number;
  total: number;
}

const CartContext = createContext<CartApi | null>(null);
const KEY = "cart";

function load(): { lines: CartLine[]; vin: string } {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? "");
    return { lines: Array.isArray(data.lines) ? data.lines : [], vin: data.vin ?? "" };
  } catch {
    return { lines: [], vin: "" };
  }
}

/** Количество в строке корзины ограничено остатком на складе. */
export function clampQty(qty: number, available: number): number {
  if (!Number.isFinite(qty)) return 1;
  return Math.max(1, Math.min(Math.floor(qty), Math.max(available, 1)));
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + Math.round(l.part.price * 100) * l.qty, 0) / 100;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(load, []);
  const [lines, setLines] = useState<CartLine[]>(initial.lines);
  const [vin, setVin] = useState(initial.vin);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ lines, vin }));
    } catch {
      /* без хранилища корзина работает до перезагрузки */
    }
  }, [lines, vin]);

  const value: CartApi = {
    lines,
    vin,
    setVin,
    add: (part, qty = 1) =>
      setLines((ls) => {
        const found = ls.find((l) => l.part.id === part.id);
        if (found) return ls.map((l) => (l === found ? { ...l, qty: clampQty(l.qty + qty, part.qty) } : l));
        return [...ls, { part, qty: clampQty(qty, part.qty) }];
      }),
    setQty: (partId, qty) =>
      setLines((ls) => ls.map((l) => (l.part.id === partId ? { ...l, qty: clampQty(qty, l.part.qty) } : l))),
    remove: (partId) => setLines((ls) => ls.filter((l) => l.part.id !== partId)),
    clear: () => {
      setLines([]);
      setVin("");
    },
    count: lines.reduce((s, l) => s + l.qty, 0),
    total: cartTotal(lines),
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartApi {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart вне CartProvider");
  return ctx;
}
