import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { ApiError, api, rub, type PlacedOrder } from "../api/client";
import { useCart } from "../cart";
import { Alert, Button, Card, Errors, Input, Label, Muted, Page, Row, Table, TableWrap } from "../components/ui";

const Layout = styled.div`
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 16px;
  align-items: start;
  @media (max-width: 860px) { grid-template-columns: 1fr; }
`;

const Form = styled(Card)`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

const Total = styled.div`
  font-size: 22px;
  font-weight: 700;
`;

const Code = styled.div`
  font-family: ui-monospace, Menlo, monospace;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 2px;
  margin: 8px 0 12px;
`;

/** Сразу после оформления: номер заказа и код доступа, без которого заказ никому не показывается. */
function OrderPlaced({ order }: { order: PlacedOrder }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(order.accessCode).then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <Page>
      <Alert $tone="ok">
        Заказ № {order.id} на сумму {rub(order.total)} оформлен. Менеджер свяжется с вами для подтверждения.
      </Alert>
      <Card style={{ marginBottom: 16 }}>
        <Muted>Код доступа к заказу</Muted>
        <Code>{order.accessCode}</Code>
        <p>
          Сохраните номер заказа и этот код: по ним заказ можно посмотреть на странице «Мой заказ».
          Код показывается только сейчас; без него посторонние не увидят ни заказ, ни ваши контакты.
        </p>
        <Row $wrap>
          <Button type="button" $variant="ghost" onClick={copy}>{copied ? "Скопировано" : "Скопировать код"}</Button>
          <Link to="/order" state={{ id: order.id, code: order.accessCode }}>Открыть заказ</Link>
        </Row>
      </Card>
      <Link to="/">Вернуться в каталог</Link>
    </Page>
  );
}

export function CartPage() {
  const cart = useCart();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<PlacedOrder | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const r = await api.placeOrder({
        customer: { name, phone, email: email || undefined },
        items: cart.lines.map((l) => ({ partId: l.part.id, qty: l.qty })),
        vin: cart.vin || undefined,
      });
      setDone(r);
      cart.clear();
    } catch (err) {
      setErrors(err instanceof ApiError ? err.errors : [String(err)]);
    } finally {
      setSending(false);
    }
  };

  if (done) return <OrderPlaced order={done} />;

  if (!cart.lines.length) {
    return (
      <Page>
        <h1>Корзина</h1>
        <Card>Корзина пуста. <Link to="/">Перейти в каталог</Link> или <Link to="/vin">подобрать по VIN</Link>.</Card>
      </Page>
    );
  }

  return (
    <Page>
      <h1>Корзина</h1>
      <Layout>
        <TableWrap>
          <Table>
            <thead>
              <tr><th>Товар</th><th className="num">Цена</th><th className="num">Кол-во</th><th className="num">Сумма</th><th /></tr>
            </thead>
            <tbody>
              {cart.lines.map((l) => (
                <tr key={l.part.id}>
                  <td>{l.part.name}<br /><Muted>арт. {l.part.sku} · на складе {l.part.qty}</Muted></td>
                  <td className="num">{rub(l.part.price)}</td>
                  <td className="num">
                    <Input type="number" min={1} max={l.part.qty} value={l.qty} style={{ width: 72 }}
                      onChange={(e) => cart.setQty(l.part.id, Number(e.target.value))} />
                  </td>
                  <td className="num">{rub(l.part.price * l.qty)}</td>
                  <td><Button $variant="ghost" onClick={() => cart.remove(l.part.id)} aria-label="Удалить">✕</Button></td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        <Form as="form" onSubmit={submit}>
          <Total>Итого: {rub(cart.total)}</Total>
          {cart.vin && <Muted>Подбор выполнен по VIN {cart.vin}</Muted>}
          <Label>Имя или организация<Input value={name} onChange={(e) => setName(e.target.value)} required /></Label>
          <Label>Телефон<Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 900 123-45-67" required /></Label>
          <Label>Электронная почта (необязательно)<Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Label>
          <Errors errors={errors} />
          <Row>
            <Button type="submit" disabled={sending}>{sending ? "Оформляем…" : "Оформить заказ"}</Button>
          </Row>
        </Form>
      </Layout>
    </Page>
  );
}
