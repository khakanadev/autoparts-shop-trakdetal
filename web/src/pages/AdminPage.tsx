import { useCallback, useEffect, useState } from "react";
import styled from "styled-components";
import {
  ApiError, STATUS_TITLES, api, downloadSummary, getToken, rub, setToken, type OrderStatus, type OrderSummary, type Part,
} from "../api/client";
import { stockBadge } from "../components/PartCard";
import {
  Alert, Badge, Button, Card, Errors, Input, Label, Muted, Page, Row, Select, Table, TableWrap, TextArea,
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

function StockTab() {
  const [q, setQ] = useState("");
  const [parts, setParts] = useState<Part[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [delta, setDelta] = useState<Record<number, string>>({});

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
      <Row style={{ marginBottom: 12 }}>
        <Input placeholder="Поиск по названию, артикулу, OEM" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 320 }} />
      </Row>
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
                <td>{p.name}<br /><Muted>{p.category} · {p.brand}</Muted></td>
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

const TABS = { orders: "Заказы", stock: "Склад и каталог", import: "Импорт прайс-листа", reports: "Отчёты" } as const;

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
      {tab === "import" && <ImportTab />}
      {tab === "reports" && <ReportsTab />}
    </Page>
  );
}
