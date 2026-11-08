// Карточка товара и формат обмена с 1С: чистые функции, без базы.
import { describe, expect, it } from "vitest";
import { cardHash, validateCard, type Card } from "../../src/domain/card.js";
import { fromOneC, oneCName, parseDescription, siteName, toOneC } from "../../src/domain/oneC.js";
import type { Directory } from "../../src/domain/priceList.js";

const NOW = new Date("2026-11-09T12:00:00Z");
const dir: Directory = {
  categories: new Set(["Тормозная система"]),
  models: new Map([["Volvo", new Set(["FH", "FM"])], ["Mercedes-Benz", new Set(["Actros"])]]),
};
const card: Card = {
  sku: "BRK-VF-001", name: "Колодки тормозные дисковые передние", category: "Тормозная система",
  brand: "Textar", oem: "85126133", price: 9800, active: true,
  fits: [{ make: "Volvo", model: "FM", yearFrom: null, yearTo: null }, { make: "Volvo", model: "FH", yearFrom: 2012, yearTo: null }],
};

describe("проверка карточки", () => {
  it("корректная карточка: артикул в верхнем регистре, применимость разобрана", () => {
    const r = validateCard({
      sku: "brk-vf-001", name: " Колодки ", category: "Тормозная система", brand: "Textar",
      oem: "", price: "9800,50", fits: "Volvo FH 2012-; Volvo FM",
    }, dir, NOW);
    expect(r.errors).toEqual([]);
    expect(r.card).toMatchObject({ sku: "BRK-VF-001", name: "Колодки", oem: null, price: 9800.5, active: true });
    expect(r.card!.fits).toHaveLength(2);
  });

  it("собирает все ошибки сразу", () => {
    const r = validateCard({ sku: "x", name: "", category: "", brand: "", price: 0, fits: "Volvo FX" }, dir, NOW);
    expect(r.card).toBeUndefined();
    expect(r.errors.join("; ")).toMatch(/артикул.*наименование.*категория.*производитель.*больше нуля.*нет модели "FX"/);
  });

  it("применимость не обязательна; повтор модели не дублируется", () => {
    expect(validateCard({ ...card, fits: "" }, dir, NOW).card!.fits).toEqual([]);
    expect(validateCard({ ...card, fits: "Volvo FH|Volvo FH 2015-" }, dir, NOW).card!.fits).toHaveLength(1);
  });

  it("хеш не зависит от порядка применимости, но меняется при правке любого поля", () => {
    const h = cardHash(card);
    expect(cardHash({ ...card, fits: [...card.fits].reverse() })).toBe(h);
    expect(cardHash({ ...card, price: 9800.0 })).toBe(h);
    expect(cardHash({ ...card, price: 9900 })).not.toBe(h);
    expect(cardHash({ ...card, active: false })).not.toBe(h);
    expect(cardHash({ ...card, name: card.name + "!" })).not.toBe(h);
  });
});

describe("формат 1С", () => {
  it("наименование 1С - с производителем и марками; обратно - без хвоста", () => {
    expect(oneCName(card)).toBe("Колодки тормозные дисковые передние Textar (Volvo)");
    expect(siteName(oneCName(card), "Textar")).toBe(card.name);
    expect(siteName("Ремень ГРМ", "Gates")).toBe("Ремень ГРМ");                 // введено в 1С без хвоста
    expect(siteName("Фильтр Mann Mann (Volvo)", "Mann")).toBe("Фильтр Mann");   // производитель в самом названии
  });

  it("описание: применимость с годами и OEM; разбирается и старый формат без годов", () => {
    const one = toOneC(card, 24);
    expect(one.Описание).toBe("Применимость: Volvo FH 2012-, Volvo FM. OEM: 85126133");
    expect(parseDescription(one.Описание)).toEqual({ fits: "Volvo FH 2012-, Volvo FM", oem: "85126133" });
    expect(parseDescription("Применимость: DAF CF, DAF XF. OEM: 1643070")).toEqual({ fits: "DAF CF, DAF XF", oem: "1643070" });
    expect(parseDescription("просто текст")).toEqual({ fits: "", oem: null });
  });

  it("марка: одна марка - её имя, несколько - «Универсальная»", () => {
    expect(toOneC(card, 0).Марка).toBe("Volvo");
    const two = { ...card, fits: [...card.fits, { make: "Mercedes-Benz", model: "Actros", yearFrom: null, yearTo: null }] };
    expect(toOneC(two, 0).Марка).toBe("Универсальная");
  });

  it("карточка, отправленная в 1С и вернувшаяся обратно, даёт тот же хеш", () => {
    const one = toOneC(card, 24);
    const back = validateCard(fromOneC({ ...one, ПометкаУдаления: false }), dir, NOW).card!;
    expect(cardHash(back)).toBe(one.Хеш);
  });

  it("цена 0 из 1С (цена не установлена) не затирает цену сайта; пометка удаления снимает с продажи", () => {
    const input = fromOneC({ Артикул: "BRK-VF-001", Наименование: "Колодки", Производитель: "Textar", Описание: "", Цена: 0, ПометкаУдаления: true }, card);
    expect(input.price).toBe(9800);
    expect(input.active).toBe(false);
    expect(input.fits).toBe("");          // описание пришло пустым - применимость действительно очищена
  });

  it("реквизитов Производитель и Описание нет в 1С - остаются данные сайта", () => {
    const input = fromOneC({ Артикул: "BRK-VF-001", Наименование: oneCName(card), Категория: card.category, Цена: 9800 }, card);
    expect(input).toMatchObject({ name: card.name, brand: "Textar", oem: "85126133", fits: "Volvo FH 2012-|Volvo FM" });
    expect(cardHash(validateCard(input, dir, NOW).card!)).toBe(cardHash(card));
  });
});
