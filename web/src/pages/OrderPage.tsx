import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import styled from "styled-components";
import { ApiError, api, rub, sumKopecks, type OrderDetails } from "../api/client";
import { Button, Card, Errors, Input, Label, Muted, Page, Row, StatusBadge, Table, TableWrap } from "../components/ui";

const Form = styled(Card)`
  display: grid;
  grid-template-columns: 1fr 2fr auto;
  gap: 12px;
  align-items: end;
  margin-bottom: 16px;
  @media (max-width: 860px) { grid-template-columns: 1fr; }
`;

const Total = styled.div`
  font-size: 20px;
  font-weight: 700;
  margin-top: 12px;
  text-align: right;
`;

/** Со страницы корзины сразу после оформления приходят номер и код - заказ открывается без ввода. */
type FromCart = { id?: number; code?: string } | null;

/** Покупатель смотрит свой заказ по номеру и коду доступа, выданному при оформлении. */
export function OrderPage() {
  const from = useLocation().state as FromCart;
  const [id, setId] = useState(from?.id ? String(from.id) : "");
  const [code, setCode] = useState(from?.code ?? "");
  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const show = useCallback(async (orderId: string, accessCode: string) => {
    setOrder(null);
    if (!/^\d+$/.test(orderId.trim())) {
      setErrors(["номер заказа - число, например 15"]);
      return;
    }
    try {
      setOrder(await api.order(Number(orderId), accessCode.trim()));
      setErrors([]);
    } catch (err) {
      setErrors(err instanceof ApiError ? err.errors : [String(err)]);
    }
  }, []);

  useEffect(() => {
    if (from?.id && from.code) void show(String(from.id), from.code);
  }, [from, show]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void show(id, code);
  };

  return (
    <Page>
      <h1>Мой заказ</h1>
      <Form as="form" onSubmit={submit}>
        <Label>Номер заказа<Input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" required /></Label>
        <Label>
          Код доступа (выдан при оформлении)
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" required autoComplete="off" />
        </Label>
        <Button type="submit">Показать</Button>
      </Form>
      <Errors errors={errors} />
      {order && (
        <Card>
          <Row $wrap $gap={12}>
            <h2 style={{ margin: 0 }}>Заказ № {order.id}</h2>
            <StatusBadge status={order.status} />
            <Muted>оформлен {new Date(order.createdAt).toLocaleString("ru-RU")}</Muted>
          </Row>
          <p>
            {order.customer}, {order.phone}{order.email ? `, ${order.email}` : ""}
            {order.vin && <><br /><Muted>Подбор по VIN {order.vin}</Muted></>}
          </p>
          <TableWrap>
            <Table>
              <thead>
                <tr><th>Артикул</th><th>Товар</th><th className="num">Цена</th><th className="num">Кол-во</th><th className="num">Сумма</th></tr>
              </thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.partId}>
                    <td>{i.sku}</td>
                    <td>{i.name}</td>
                    <td className="num">{rub(i.price)}</td>
                    <td className="num">{i.qty}</td>
                    <td className="num">{rub(sumKopecks([i]))}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableWrap>
          <Total>Итого: {rub(sumKopecks(order.items))}</Total>
        </Card>
      )}
    </Page>
  );
}
