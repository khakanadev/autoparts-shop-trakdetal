import { useEffect, useState, type FormEvent } from "react";
import styled from "styled-components";
import { ApiError, api, type Part, type VinInfo } from "../api/client";
import { useCart } from "../cart";
import { PartCard } from "../components/PartCard";
import { Alert, Button, Card, Errors, Grid, Input, Label, Muted, Page, Row, Select } from "../components/ui";

const VinInput = styled(Input)`
  font-family: ui-monospace, Menlo, monospace;
  font-size: 18px;
  letter-spacing: 1px;
  text-transform: uppercase;
  width: 100%;
`;

const Facts = styled.dl`
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 4px 16px;
  margin: 12px 0 0;
  dt { color: ${({ theme }) => theme.color.muted}; }
  dd { margin: 0; font-weight: 600; }
`;

export function VinPage() {
  const cart = useCart();
  const [vin, setVin] = useState(cart.vin);
  const [info, setInfo] = useState<VinInfo | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [modelId, setModelId] = useState<number | undefined>();
  const [parts, setParts] = useState<Part[] | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setInfo(null);
    setParts(null);
    setModelId(undefined);
    try {
      const r = await api.vin(vin);
      setInfo(r);
      setErrors([]);
      cart.setVin(r.vin);
      if (r.models?.length === 1) setModelId(r.models[0].id);
    } catch (err) {
      setErrors(err instanceof ApiError ? err.errors : [String(err)]);
    }
  };

  useEffect(() => {
    if (!info?.makeId) return;
    api.parts({ makeId: info.makeId, modelId, year: info.modelYear ?? undefined })
      .then(setParts)
      .catch((e) => setErrors(e.errors ?? [String(e)]));
  }, [info, modelId]);

  return (
    <Page>
      <h1>Подбор запчастей по VIN</h1>
      <Card>
        <form onSubmit={submit}>
          <Label>
            VIN-код (17 символов, указан в свидетельстве о регистрации ТС)
            <Row>
              <VinInput value={vin} maxLength={20} placeholder="YV2RT40A1BB123456" onChange={(e) => setVin(e.target.value)} />
              <Button type="submit" disabled={!vin.trim()}>Найти</Button>
            </Row>
          </Label>
          <Muted>Буквы I, O и Q в VIN не используются - их легко спутать с 1 и 0.</Muted>
        </form>
        <Errors errors={errors} />
        {info && (
          <>
            {info.warnings.map((w) => <Alert key={w} $tone="warn">{w}. Для европейских грузовиков это допустимо.</Alert>)}
            <Facts>
              <dt>VIN</dt><dd>{info.vin}</dd>
              <dt>Изготовитель (WMI {info.wmi})</dt><dd>{info.make ?? "нет в справочнике"}</dd>
              <dt>Модельный год</dt><dd>{info.modelYear ?? "не определён"}</dd>
            </Facts>
            {info.models && info.models.length > 0 && (
              <Label style={{ marginTop: 12, maxWidth: 280 }}>
                Модель (по VIN не определяется однозначно - уточните)
                <Select value={modelId ?? ""} onChange={(e) => setModelId(e.target.value ? Number(e.target.value) : undefined)}>
                  <option value="">все модели марки</option>
                  {info.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              </Label>
            )}
          </>
        )}
      </Card>
      {info && !info.make && (
        <Alert $tone="warn">Изготовитель с кодом {info.wmi} не найден в справочнике. Воспользуйтесь подбором по марке в каталоге.</Alert>
      )}
      {parts && (
        <>
          <h2>Подходящие запчасти: {parts.length}</h2>
          <Grid>{parts.map((p) => <PartCard key={p.id} part={p} />)}</Grid>
        </>
      )}
    </Page>
  );
}
