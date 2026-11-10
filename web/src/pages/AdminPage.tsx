import { useCallback, useEffect, useState } from "react";
import styled from "styled-components";
import {
  ApiError, STATUS_TITLES, api, downloadSummary, getToken, rub, setToken,
  type OneCStatus, type OrderStatus, type OrderSummary, type Part, type PartForm,
} from "../api/client";
import { stockBadge } from "../components/PartCard";
import {
  Alert, Badge, Button, Card, Errors, Grid, Input, Label, Muted, Page, Row, Select, Table, TableWrap, TextArea,
} from "../components/ui";

const Tabs = styled.div`
  display: flex;
  gap: 4px;
  border-bottom: 1px solid ${({ theme }) => theme.color.line};
  margin-bottom: 16px;
  overflow-x: auto;
  button {
    font: inherit;
    background: none;
    border: none;
    padding: 10px 14px;
    cursor: pointer;
    border-bottom: 3px solid transparent;
    color: ${({ theme }) => theme.color.muted};
    white-space: nowrap;
  }
  button[aria-selected="true"] {
    color: ${({ theme }) => theme.color.ink};
    border-bottom-color: ${({ theme }) => theme.color.accent};
    font-weight: 600;
  }
`;

const Two = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  @media (max-width: 860px) { grid-template-columns: 1fr; }
`;

const errorsOf = (e: unknown) => (e instanceof ApiError ? e.errors : [String(e)]);

const STATUS_TONE: Record<OrderStatus, "ok" | "warn" | "danger" | "neutral"> = {
  new: "warn", confirmed: "neutral", shipped: "neutral", completed: "ok", cancelled: "danger",
};

const ACTION_TITLES: Record<OrderStatus, string> = {
  new: "", confirmed: "Подтвердить", shipped: "Отгрузить", completed: "Выполнен", cancelled: "Отменить",
};

function OrdersTab() {
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  const load = useCallback(() => {
    api.adminOrders(status || undefined).then((o) => { setOrders(o); setErrors([]); }).catch((e) => setErrors(errorsOf(e)));
  }, [status]);
  useEffect(load, [load]);

  const move = async (id: number, to: OrderStatus) => {
    try {
      await api.setStatus(id, to);
      load();
    } catch (e) {
      setErrors(errorsOf(e));
    }
  };

  return (
    <>
      <Row style={{ marginBottom: 12 }}>
        <Label>
          Статус
          <Select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | "")}>
            <option value="">все</option>
            {Object.entries(STATUS_TITLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Label>
      </Row>
      <Errors errors={errors} />
      <TableWrap>
        <Table>
          <thead>
            <tr><th>№</th><th>Дата</th><th>Покупатель</th><th>VIN</th><th className="num">Шт.</th><th className="num">Сумма</th><th>Статус</th><th>Действия</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>{o.id}</td>
                <td>{new Date(o.createdAt).toLocaleString("ru-RU")}</td>
                <td>{o.customer}<br /><Muted>{o.phone}</Muted></td>
                <td><Muted>{o.vin ?? "—"}</Muted></td>
                <td className="num">{o.units}</td>
                <td className="num">{rub(o.total)}</td>
                <td><Badge $tone={STATUS_TONE[o.status]}>{STATUS_TITLES[o.status]}</Badge></td>
                <td>
                  <Row $wrap>
                    {o.next.map((to) => (
                      <Button key={to} $variant={to === "cancelled" ? "danger" : "ghost"} onClick={() => move(o.id, to)}>
                        {ACTION_TITLES[to]}
                      </Button>
                    ))}
                  </Row>
                </td>
              </tr>
            ))}
            {!orders.length && <tr><td colSpan={8}><Muted>Заказов нет</Muted></td></tr>}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}

const EMPTY_FORM: PartForm = { sku: "", name: "", category: "", brand: "", oem: "", price: "", fits: "", qty: 0, minQty: 2 };

/** Создание и правка карточки. Артикул - ключ обмена с 1С, поэтому у существующего товара не меняется. */
function PartEditor({ part, onDone }: { part: Part | null; onDone: (saved: boolean) => void }) {
  const [form, setForm] = useState<PartForm>(part ? {
    name: part.name, category: part.category, brand: part.brand, oem: part.oemNumber ?? "",
    price: part.price, fits: part.fitsText, minQty: part.minQty,
  } : EMPTY_FORM);
  const [categories, setCategories] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    api.categories().then((c) => setCategories(c.map((x) => x.name))).catch(() => setCategories([]));
  }, []);

  const set = (k: keyof PartForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (part) await api.editPart(part.id, form);
      else await api.createPart(form);
      onDone(true);
    } catch (err) {
      setErrors(errorsOf(err));
    }
  };

  return (
    <Card as="form" onSubmit={save} style={{ marginBottom: 16 }}>
      <h2 style={{ marginTop: 0 }}>{part ? `Товар ${part.sku}` : "Новый товар"}</h2>
      <Grid>
        {!part && <Label>Артикул<Input value={form.sku} onChange={set("sku")} placeholder="BRK-VF-010" required /></Label>}
        <Label>Наименование<Input value={form.name} onChange={set("name")} required /></Label>
        <Label>
          Категория (группа в 1С)
          <Input value={form.category} onChange={set("category")} list="part-categories" required />
          <datalist id="part-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Label>
        <Label>Производитель<Input value={form.brand} onChange={set("brand")} required /></Label>
        <Label>OEM-номер<Input value={form.oem} onChange={set("oem")} /></Label>
        <Label>Цена, ₽<Input type="number" min="0.01" step="0.01" value={form.price} onChange={set("price")} required /></Label>
        {!part && <Label>Начальный остаток<Input type="number" min="0" value={form.qty} onChange={set("qty")} /></Label>}
        <Label>Минимальный остаток<Input type="number" min="0" value={form.minQty} onChange={set("minQty")} /></Label>
      </Grid>
      <Label style={{ marginTop: 16 }}>
        Применимость: марка, модель и годы через «|»
        <Input value={form.fits} onChange={set("fits")} placeholder="Volvo FH 2012-2020|Scania R 2010-" />
      </Label>
      <Errors errors={errors} />
      <Row style={{ marginTop: 12 }}>
        <Button type="submit">{part ? "Сохранить" : "Добавить товар"}</Button>
        <Button type="button" $variant="ghost" onClick={() => onDone(false)}>Отмена</Button>
        <Muted>Изменения попадут в 1С при следующем обмене (каждые 5 секунд, пока в 1С открыта обработка).</Muted>
      </Row>
    </Card>
  );
}

function StockTab() {
  const [q, setQ] = useState("");
  const [parts, setParts] = useState<Part[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [delta, setDelta] = useState<Record<number, string>>({});
  // undefined - редактор закрыт, null - новый товар, Part - правка
  const [editing, setEditing] = useState<Part | null | undefined>(undefined);

  const load = useCallback(() => {
    api.adminParts(q || undefined).then((p) => { setParts(p); setErrors([]); }).catch((e) => setErrors(errorsOf(e)));
  }, [q]);
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const receive = async (p: Part) => {
    try {
      await api.adjustStock(p.id, Number(delta[p.id]), "receipt");
      setDelta((d) => ({ ...d, [p.id]: "" }));
      load();
    } catch (e) {
      setErrors(errorsOf(e));
    }
  };

  const toggle = async (p: Part) => {
    try {
      await api.updatePart(p.id, { isActive: !p.isActive });
      load();
    } catch (e) {
      setErrors(errorsOf(e));
    }
  };

  return (
    <>
      <Row style={{ marginBottom: 12, justifyContent: "space-between" }} $wrap>
        <Input placeholder="Поиск по названию, артикулу, OEM" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 320 }} />
        <Button onClick={() => setEditing(null)} disabled={editing !== undefined}>Добавить товар</Button>
      </Row>
      {editing !== undefined && (
        <PartEditor key={editing?.id ?? "new"} part={editing} onDone={(saved) => { setEditing(undefined); if (saved) load(); }} />
      )}
      <Errors errors={errors} />
      <TableWrap>
        <Table>
          <thead>
            <tr><th>Артикул</th><th>Наименование</th><th className="num">Цена</th><th>Остаток</th><th className="num">Мин.</th><th>Приход / списание</th><th>В продаже</th></tr>
          </thead>
          <tbody>
            {parts.map((p) => (
              <tr key={p.id} style={{ opacity: p.isActive ? 1 : 0.55 }}>
                <td>{p.sku}</td>
                <td>
                  {p.name}<br /><Muted>{p.category} · {p.brand}</Muted><br />
                  <Button $variant="ghost" style={{ padding: "2px 8px", marginTop: 4 }} onClick={() => setEditing(p)}>Изменить</Button>
                </td>
                <td className="num">{rub(p.price)}</td>
                <td>{stockBadge(p)}</td>
                <td className="num">{p.minQty}</td>
                <td>
                  <Row>
                    <Input type="number" style={{ width: 80 }} value={delta[p.id] ?? ""} placeholder="±шт."
                      onChange={(e) => setDelta((d) => ({ ...d, [p.id]: e.target.value }))} />
                    <Button $variant="ghost" disabled={!Number(delta[p.id])} onClick={() => receive(p)}>Провести</Button>
                  </Row>
                </td>
                <td><Button $variant="ghost" onClick={() => toggle(p)}>{p.isActive ? "Снять" : "Вернуть"}</Button></td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}

function ImportTab() {
  const [name, setName] = useState("price_list.csv");
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ accepted: number; created: number; rejected: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const onFile = async (file?: File) => {
    if (!file) return;
    setName(file.name);
    setText(await file.text());
  };

  const run = async () => {
    try {
      setResult(await api.importPrices(name, text));
      setErrors([]);
    } catch (e) {
      setErrors(errorsOf(e));
    }
  };

  return (
    <Card>
      <p>
        Формат CSV (разделитель «;»): <code>sku;name;category;brand;oem;price;qty;fits</code>. Применимость:
        <code> Volvo FH 2012-2020|Scania R 2010-</code>. Строки с ошибками не загружаются и попадают в отчёт с причиной.
      </p>
      <Row $wrap style={{ marginBottom: 12 }}>
        <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />
      </Row>
      <TextArea rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="или вставьте содержимое файла" />
      <Row style={{ marginTop: 12 }}>
        <Button disabled={!text.trim()} onClick={run}>Загрузить прайс-лист</Button>
      </Row>
      <Errors errors={errors} />
      {result && (
        <Alert $tone={result.rejected ? "warn" : "ok"}>
          Принято строк: {result.accepted} (новых товаров: {result.created}), отклонено: {result.rejected}.
          {result.rejected > 0 && " Причины - на вкладке «Отчёты»."}
        </Alert>
      )}
    </Card>
  );
}

function ReportsTab() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.reports>> | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    api.reports().then(setData).catch((e) => setErrors(errorsOf(e)));
  }, []);
  if (errors.length) return <Errors errors={errors} />;
  if (!data) return <Muted>Загрузка…</Muted>;
  const totalRevenue = data.byCategory.reduce((s, r) => s + Number(r.revenue), 0);
  return (
    <>
      <Row style={{ justifyContent: "flex-end" }}>
        <Button $variant="ghost" onClick={() => downloadSummary().catch((e) => setErrors(errorsOf(e)))}>
          Выгрузить сводку остатков (CSV)
        </Button>
      </Row>
      <Two>
        <div>
          <h2>Продажи по категориям</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Категория</th><th className="num">Заказов</th><th className="num">Шт.</th><th className="num">Выручка</th></tr></thead>
              <tbody>
                {data.byCategory.map((r) => (
                  <tr key={r.category}><td>{r.category}</td><td className="num">{r.orders}</td><td className="num">{r.units}</td><td className="num">{rub(Number(r.revenue))}</td></tr>
                ))}
                <tr><th>Итого</th><td /><td /><th className="num">{rub(totalRevenue)}</th></tr>
              </tbody>
            </Table>
          </TableWrap>
          <Muted>Учитываются отгруженные и выполненные заказы.</Muted>
        </div>
        <div>
          <h2>Остаток ниже минимального</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Артикул</th><th>Наименование</th><th className="num">Остаток</th><th className="num">Мин.</th></tr></thead>
              <tbody>
                {data.lowStock.map((r) => (
                  <tr key={r.sku}><td>{r.sku}</td><td>{r.name}</td><td className="num">{r.qty}</td><td className="num">{r.min_qty}</td></tr>
                ))}
                {!data.lowStock.length && <tr><td colSpan={4}><Muted>Все позиции в норме</Muted></td></tr>}
              </tbody>
            </Table>
          </TableWrap>
        </div>
      </Two>
      <Two>
        <div>
          <h2>Популярные позиции</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Артикул</th><th>Наименование</th><th className="num">Шт.</th><th className="num">Выручка</th></tr></thead>
              <tbody>
                {data.top.map((r) => (
                  <tr key={r.sku}><td>{r.sku}</td><td>{r.name}</td><td className="num">{r.units}</td><td className="num">{rub(Number(r.revenue))}</td></tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </div>
        <div>
          <h2>Заказы по дням (30 дней)</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Дата</th><th className="num">Заказов</th><th className="num">Сумма</th></tr></thead>
              <tbody>
                {data.byDay.map((r) => (
                  <tr key={r.day}><td>{r.day}</td><td className="num">{r.orders}</td><td className="num">{rub(Number(r.revenue))}</td></tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </div>
      </Two>
      <h2>Отклонённые строки прайс-листов</h2>
      <TableWrap>
        <Table>
          <thead><tr><th>Файл</th><th className="num">Строка</th><th>Содержимое</th><th>Причина</th></tr></thead>
          <tbody>
            {data.rejected.map((r) => (
              <tr key={r.id}><td>{r.sourceFile}</td><td className="num">{r.lineNo}</td><td><Muted>{r.raw}</Muted></td><td>{r.reason}</td></tr>
            ))}
            {!data.rejected.length && <tr><td colSpan={4}><Muted>Отклонённых строк нет</Muted></td></tr>}
          </tbody>
        </Table>
      </TableWrap>
    </>
  );
}

function OneCTab() {
  const [st, setSt] = useState<OneCStatus | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    const load = () => api.oneC().then((s) => { setSt(s); setErrors([]); }).catch((e) => setErrors(errorsOf(e)));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  if (errors.length) return <Errors errors={errors} />;
  if (!st) return <Muted>Загрузка…</Muted>;
  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <Row $wrap $gap={12}>
          <Badge $tone={st.online ? "ok" : "neutral"}>{st.online ? "1С на связи" : "1С не на связи"}</Badge>
          <Muted>
            Последний обмен: {st.lastSeenAt ? new Date(st.lastSeenAt).toLocaleString("ru-RU") : "ещё не было"}.
            Обмен запускает обработка «Синхронизация с сайтом» в 1С, раз в 5 секунд.
          </Muted>
        </Row>
      </Card>
      {st.errors.length > 0 && (
        <Alert $tone="warn">
          Товары из 1С, которые не приняты (исправьте их в 1С):
          <ul>{st.errors.map((e, i) => <li key={i}><b>{e.Артикул || "без артикула"}</b>: {e.Причина}</li>)}</ul>
        </Alert>
      )}
      <Two>
        <div>
          <h2>Ждут отправки в 1С</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Артикул</th><th>Наименование в 1С</th></tr></thead>
              <tbody>
                {st.pending.map((p) => <tr key={p.sku}><td>{p.sku}</td><td>{p.name}</td></tr>)}
                {!st.pending.length && <tr><td colSpan={2}><Muted>Всё согласовано с 1С</Muted></td></tr>}
              </tbody>
            </Table>
          </TableWrap>
        </div>
        <div>
          <h2>Журнал обмена</h2>
          <TableWrap>
            <Table>
              <thead><tr><th>Время</th><th>Артикул</th><th>Что произошло</th></tr></thead>
              <tbody>
                {st.log.map((l) => (
                  <tr key={l.id}>
                    <td><Muted>{new Date(l.createdAt).toLocaleString("ru-RU")}</Muted></td>
                    <td>{l.sku}</td>
                    <td>{l.direction === "from1c" ? "1С → сайт: " : "сайт → 1С: "}{l.action}</td>
                  </tr>
                ))}
                {!st.log.length && <tr><td colSpan={3}><Muted>Записей нет</Muted></td></tr>}
              </tbody>
            </Table>
          </TableWrap>
        </div>
      </Two>
    </>
  );
}

const TABS = { orders: "Заказы", stock: "Склад и каталог", onec: "Обмен с 1С", import: "Импорт прайс-листа", reports: "Отчёты" } as const;

export function AdminPage() {
  const [token, setTok] = useState(getToken());
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<keyof typeof TABS>("orders");

  if (!token) {
    return (
      <Page>
        <h1>Управление магазином</h1>
        <Card as="form" onSubmit={(e) => { e.preventDefault(); setToken(draft); setTok(draft); }} style={{ maxWidth: 420 }}>
          <Label>Токен администратора (ADMIN_TOKEN из файла .env)<Input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} /></Label>
          <Row style={{ marginTop: 12 }}><Button type="submit" disabled={!draft}>Войти</Button></Row>
        </Card>
      </Page>
    );
  }

  return (
    <Page>
      <Row style={{ justifyContent: "space-between" }}>
        <h1>Управление магазином</h1>
        <Button $variant="ghost" onClick={() => { setToken(""); setTok(""); }}>Выйти</Button>
      </Row>
      <Tabs role="tablist">
        {Object.entries(TABS).map(([k, v]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k as keyof typeof TABS)}>{v}</button>
        ))}
      </Tabs>
      {tab === "orders" && <OrdersTab />}
      {tab === "stock" && <StockTab />}
      {tab === "onec" && <OneCTab />}
      {tab === "import" && <ImportTab />}
      {tab === "reports" && <ReportsTab />}
    </Page>
  );
}
