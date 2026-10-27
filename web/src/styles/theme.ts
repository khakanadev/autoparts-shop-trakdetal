import { createGlobalStyle } from "styled-components";

export const theme = {
  color: {
    bg: "#f3f4f6",
    surface: "#ffffff",
    ink: "#111827",
    muted: "#6b7280",
    line: "#e5e7eb",
    header: "#1f2937",
    accent: "#ea580c",
    accentDark: "#c2410c",
    ok: "#15803d",
    warn: "#b45309",
    danger: "#b91c1c",
  },
  radius: "8px",
  shadow: "0 1px 2px rgba(0,0,0,.06), 0 1px 3px rgba(0,0,0,.08)",
};

export type Theme = typeof theme;

declare module "styled-components" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  export interface DefaultTheme extends Theme {}
}

export const GlobalStyle = createGlobalStyle`
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    background: ${({ theme }) => theme.color.bg};
    color: ${({ theme }) => theme.color.ink};
    font-size: 15px;
    line-height: 1.45;
  }
  a { color: inherit; }
  h1 { font-size: 24px; margin: 0 0 16px; }
  h2 { font-size: 18px; margin: 24px 0 12px; }
`;
