import { NavLink, Outlet } from "react-router-dom";
import styled from "styled-components";
import { useCart } from "../cart";

const Header = styled.header`
  background: ${({ theme }) => theme.color.header};
  color: #fff;
`;

const Bar = styled.div`
  max-width: 1200px;
  margin: 0 auto;
  padding: 12px 16px;
  display: flex;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
`;

const Logo = styled(NavLink)`
  font-weight: 800;
  font-size: 20px;
  text-decoration: none;
  letter-spacing: .3px;
  span { color: ${({ theme }) => theme.color.accent}; }
`;

const Nav = styled.nav`
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  flex: 1;
  a {
    text-decoration: none;
    padding: 6px 12px;
    border-radius: 6px;
    color: #d1d5db;
    &:hover { color: #fff; background: rgba(255,255,255,.08); }
    &.active { color: #fff; background: rgba(255,255,255,.14); }
  }
`;

const CartLink = styled(NavLink)`
  text-decoration: none;
  background: ${({ theme }) => theme.color.accent};
  padding: 6px 14px;
  border-radius: 6px;
  font-weight: 600;
`;

const Footer = styled.footer`
  text-align: center;
  color: ${({ theme }) => theme.color.muted};
  font-size: 13px;
  padding: 24px 16px;
`;

export function Layout() {
  const { count } = useCart();
  return (
    <>
      <Header>
        <Bar>
          <Logo to="/">Трак<span>Деталь</span></Logo>
          <Nav>
            <NavLink to="/" end>Каталог</NavLink>
            <NavLink to="/vin">Подбор по VIN</NavLink>
            <NavLink to="/order">Мой заказ</NavLink>
            <NavLink to="/admin">Управление</NavLink>
          </Nav>
          <CartLink to="/cart">Корзина · {count}</CartLink>
        </Bar>
      </Header>
      <Outlet />
      <Footer>Учебный проект: интернет-магазин запчастей для грузовых автомобилей. Данные условные.</Footer>
    </>
  );
}
