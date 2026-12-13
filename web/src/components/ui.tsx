// Общие элементы интерфейса на styled-components.
import styled, { css } from "styled-components";
import { STATUS_TITLES, type OrderStatus } from "../api/client";

export const Page = styled.main`
  max-width: 1200px;
  margin: 0 auto;
  padding: 24px 16px 48px;
`;

export const Card = styled.section`
  background: ${({ theme }) => theme.color.surface};
  border-radius: ${({ theme }) => theme.radius};
  box-shadow: ${({ theme }) => theme.shadow};
  padding: 16px;
`;

export const Row = styled.div<{ $gap?: number; $wrap?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${({ $gap = 8 }) => $gap}px;
  flex-wrap: ${({ $wrap }) => ($wrap ? "wrap" : "nowrap")};
`;

export const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
`;

const field = css`
  font: inherit;
  padding: 8px 10px;
  border: 1px solid ${({ theme }) => theme.color.line};
  border-radius: 6px;
  background: #fff;
  min-width: 0;
  &:focus {
    outline: 2px solid ${({ theme }) => theme.color.accent};
    outline-offset: -1px;
  }
`;

export const Input = styled.input`
  ${field}
`;

export const Select = styled.select`
  ${field}
`;

export const TextArea = styled.textarea`
  ${field}
  width: 100%;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 13px;
`;

export const Button = styled.button<{ $variant?: "primary" | "ghost" | "danger" }>`
  font: inherit;
  font-weight: 600;
  padding: 8px 14px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
  white-space: nowrap;
  ${({ $variant = "primary", theme }) =>
    $variant === "primary"
      ? css`
          background: ${theme.color.accent};
          color: #fff;
          &:hover:not(:disabled) { background: ${theme.color.accentDark}; }
        `
      : $variant === "danger"
        ? css`
            background: #fff;
            color: ${theme.color.danger};
            border-color: ${theme.color.danger};
          `
        : css`
            background: #fff;
            color: ${theme.color.ink};
            border-color: ${theme.color.line};
            &:hover:not(:disabled) { border-color: ${theme.color.muted}; }
          `}
  &:disabled { opacity: .5; cursor: not-allowed; }
`;

export const Label = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  color: ${({ theme }) => theme.color.muted};
`;

export const Muted = styled.span`
  color: ${({ theme }) => theme.color.muted};
  font-size: 13px;
`;

export const Badge = styled.span<{ $tone?: "ok" | "warn" | "danger" | "neutral" }>`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  ${({ $tone = "neutral", theme }) => {
    const c = { ok: theme.color.ok, warn: theme.color.warn, danger: theme.color.danger, neutral: theme.color.muted }[$tone];
    return css`
      color: ${c};
      background: color-mix(in srgb, ${c} 12%, white);
    `;
  }}
`;

const STATUS_TONE: Record<OrderStatus, "ok" | "warn" | "danger" | "neutral"> = {
  new: "warn", confirmed: "neutral", shipped: "neutral", completed: "ok", cancelled: "danger",
};

/** Статус заказа цветной меткой: в админке и на странице «Мой заказ». */
export function StatusBadge({ status }: { status: OrderStatus }) {
  return <Badge $tone={STATUS_TONE[status]}>{STATUS_TITLES[status]}</Badge>;
}

export const Alert = styled.div<{ $tone?: "danger" | "ok" | "warn" }>`
  padding: 10px 12px;
  border-radius: 6px;
  margin: 12px 0;
  ${({ $tone = "danger", theme }) => {
    const c = theme.color[$tone];
    return css`
      color: ${c};
      background: color-mix(in srgb, ${c} 10%, white);
      border: 1px solid color-mix(in srgb, ${c} 30%, white);
    `;
  }}
  ul { margin: 0; padding-left: 18px; }
`;

export const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  background: #fff;
  font-size: 14px;
  th, td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid ${({ theme }) => theme.color.line};
    vertical-align: top;
  }
  th { font-size: 12px; text-transform: uppercase; color: ${({ theme }) => theme.color.muted}; }
  td.num, th.num { text-align: right; white-space: nowrap; }
`;

export const TableWrap = styled.div`
  overflow-x: auto;
  border-radius: ${({ theme }) => theme.radius};
  box-shadow: ${({ theme }) => theme.shadow};
`;

export function Errors({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return (
    <Alert role="alert">
      <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
    </Alert>
  );
}
