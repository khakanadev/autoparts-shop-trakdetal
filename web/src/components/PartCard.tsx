import styled from "styled-components";
import { rub, type Part } from "../api/client";
import { useCart } from "../cart";
import { Badge, Button, Card, Muted, Row } from "./ui";

const Wrap = styled(Card)`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

const Name = styled.h3`
  font-size: 16px;
  margin: 0;
`;

const Price = styled.div`
  font-size: 20px;
  font-weight: 700;
  margin-top: auto;
`;

const Fits = styled.ul`
  margin: 0;
  padding-left: 16px;
  font-size: 13px;
  color: ${({ theme }) => theme.color.muted};
`;

export function stockBadge(p: Pick<Part, "qty" | "minQty">) {
  if (p.qty <= 0) return <Badge $tone="danger">нет в наличии</Badge>;
  if (p.qty < p.minQty) return <Badge $tone="warn">мало: {p.qty} шт.</Badge>;
  return <Badge $tone="ok">в наличии: {p.qty} шт.</Badge>;
}

export function PartCard({ part }: { part: Part }) {
  const { add, lines } = useCart();
  const inCart = lines.find((l) => l.part.id === part.id)?.qty ?? 0;
  const canAdd = part.qty > inCart;
  return (
    <Wrap>
      <Row $wrap>
        <Muted>{part.category}</Muted>
        {stockBadge(part)}
      </Row>
      <Name>{part.name}</Name>
      <Muted>
        {part.brand} · арт. {part.sku}
        {part.oemNumber && <> · OEM {part.oemNumber}</>}
      </Muted>
      <Fits>
        {part.fits.slice(0, 3).map((f) => <li key={f}>{f}</li>)}
        {part.fits.length > 3 && <li>и ещё {part.fits.length - 3}</li>}
      </Fits>
      <Row style={{ justifyContent: "space-between", marginTop: "auto" }}>
        <Price>{rub(part.price)}</Price>
        <Button disabled={!canAdd} onClick={() => add(part)}>
          {inCart ? `В корзине: ${inCart}` : "В корзину"}
        </Button>
      </Row>
    </Wrap>
  );
}
