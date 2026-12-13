import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import styled from "styled-components";
import { api, type Part, type Ref } from "../api/client";
import { PartCard } from "../components/PartCard";
import { Card, Errors, Grid, Input, Label, Muted, Page, Select } from "../components/ui";

const Filters = styled(Card)`
  display: grid;
  grid-template-columns: 2fr repeat(4, 1fr) auto;
  gap: 12px;
  align-items: end;
  margin-bottom: 16px;
  @media (max-width: 860px) { grid-template-columns: 1fr 1fr; }
`;

const Check = styled.label`
  display: flex;
  gap: 6px;
  align-items: center;
  padding-bottom: 8px;
  white-space: nowrap;
`;

// Фильтр из адресной строки: не число (например, ?year=abc) просто не применяется - сервер ответил бы 400
const num = (v: string | null) => (v && /^\d{1,9}$/.test(v) ? Number(v) : undefined);

export function CatalogPage() {
  // Фильтры хранятся в адресной строке: подборку можно отправить ссылкой
  const [params, setParams] = useSearchParams();
  const [makes, setMakes] = useState<Ref[]>([]);
  const [models, setModels] = useState<Ref[]>([]);
  const [categories, setCategories] = useState<Ref[]>([]);
  const [parts, setParts] = useState<Part[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const q = params.get("q") ?? "";
  const makeId = num(params.get("makeId"));
  const modelId = num(params.get("modelId"));
  const year = num(params.get("year"));
  const categoryId = num(params.get("categoryId"));
  const inStock = params.get("inStock") === "1";

  const set = (patch: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === "") next.delete(k);
      else next.set(k, String(v));
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    Promise.all([api.makes(), api.categories()])
      .then(([m, c]) => { setMakes(m); setCategories(c); })
      .catch((e) => setErrors(e.errors ?? [String(e)]));
  }, []);

  useEffect(() => {
    if (!makeId) { setModels([]); return; }
    api.models(makeId).then(setModels).catch(() => setModels([]));
  }, [makeId]);

  useEffect(() => {
    const t = setTimeout(() => {
      api.parts({ q, makeId, modelId, year, categoryId, inStock })
        .then((p) => { setParts(p); setErrors([]); })
        .catch((e) => setErrors(e.errors ?? [String(e)]));
    }, 250); // не отправляем запрос на каждую набранную букву
    return () => clearTimeout(t);
  }, [q, makeId, modelId, year, categoryId, inStock]);

  return (
    <Page>
      <h1>Каталог запчастей</h1>
      <Filters>
        <Label>
          Поиск по названию, артикулу или OEM
          <Input value={q} placeholder="например, фильтр или 21707132" onChange={(e) => set({ q: e.target.value })} />
        </Label>
        <Label>
          Марка
          <Select value={makeId ?? ""} onChange={(e) => set({ makeId: e.target.value, modelId: undefined })}>
            <option value="">любая</option>
            {makes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Label>
        <Label>
          Модель
          <Select value={modelId ?? ""} disabled={!makeId} onChange={(e) => set({ modelId: e.target.value })}>
            <option value="">любая</option>
            {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Label>
        <Label>
          Год выпуска
          <Input type="number" min={1950} max={2030} value={year ?? ""} onChange={(e) => set({ year: e.target.value })} />
        </Label>
        <Label>
          Категория
          <Select value={categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">все</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Label>
        <Check>
          <input type="checkbox" checked={inStock} onChange={(e) => set({ inStock: e.target.checked ? "1" : undefined })} />
          в наличии
        </Check>
      </Filters>
      <Errors errors={errors} />
      {parts === null ? (
        <Muted>Загрузка…</Muted>
      ) : parts.length === 0 ? (
        <Card>По выбранным условиям ничего не найдено. Попробуйте убрать год или модель.</Card>
      ) : (
        <>
          <p><Muted>Найдено позиций: {parts.length}</Muted></p>
          <Grid>{parts.map((p) => <PartCard key={p.id} part={p} />)}</Grid>
        </>
      )}
    </Page>
  );
}
