import { useId, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { displayDay } from '../shared/dates';
import { bodyParts, measurementFields, type BodyPart, type Measurement, type Metric } from '../shared/model';
import { Empty, PanelHead, Segmented } from './components';

const groups = [
  { value: 'body', label: 'Composição' }, { value: 'indicators', label: 'Indicadores e metas' }, { value: 'segments', label: 'Segmentar' },
] as const;
type Group = typeof groups[number]['value'];
const composition: Metric[] = ['weight', 'fat', 'fatKg', 'subcutaneous', 'visceral', 'muscle', 'musclePct', 'skeletal', 'skeletalPct', 'lean', 'water', 'waterKg', 'bone', 'bonePct', 'protein', 'proteinKg'];
const indicators: Metric[] = ['bmi', 'asmi', 'whr', 'bmr', 'bodyAge', 'bodyScore', 'obesity', 'heartRate', 'heartIndex', 'recommendedWeight', 'weightControl', 'fatControl', 'muscleControl'];
const parts = Object.entries(bodyParts) as [BodyPart, string][];
type Segment = NonNullable<NonNullable<Measurement['fitdays']>['segments'][BodyPart]>;
type TrendMetric = { id: string; label: string; unit: string; value: (item: Measurement) => number | undefined };

function scalar(key: Metric): TrendMetric {
  return { id: key, ...measurementFields[key], value: (item) => item.values[key] };
}

const segmentMetrics = [
  { id: 'fatKg', label: 'Gordura segmentar', unit: 'kg', value: (segment: Segment | undefined) => segment?.fat?.kg },
  { id: 'fatPct', label: 'Gordura segmentar', unit: '%', value: (segment: Segment | undefined) => segment?.fat?.percent },
  { id: 'muscleKg', label: 'Músculo segmentar', unit: 'kg', value: (segment: Segment | undefined) => segment?.muscle?.kg },
  { id: 'musclePct', label: 'Músculo segmentar', unit: '%', value: (segment: Segment | undefined) => segment?.muscle?.percent },
  { id: 'low', label: 'Impedância · 20 kHz', unit: 'Ω', value: (segment: Segment | undefined) => segment?.impedance?.low },
  { id: 'high', label: 'Impedância · 100 kHz', unit: 'Ω', value: (segment: Segment | undefined) => segment?.impedance?.high },
] as const;

const catalog: { label: string; metrics: TrendMetric[] }[] = [
  { label: 'Composição', metrics: composition.map(scalar) },
  { label: 'Indicadores e metas', metrics: indicators.map(scalar) },
  ...parts.map(([key, label]) => ({ label, metrics: segmentMetrics.map((item) => ({
    id: `${key}:${item.id}`, label: `${label} · ${item.label}`, unit: item.unit, value: (entry: Measurement) => item.value(entry.fitdays?.segments[key]),
  })) })),
];

const asNumber = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const displayValue = (value: number | undefined, unit: string) => value === undefined ? '—' : `${asNumber(value)}${unit ? ` ${unit}` : ''}`;
const utcTimestamp = (item: Measurement) => Date.parse(`${item.date}T${item.time.length === 5 ? `${item.time}:00` : item.time}Z`);

export function BodyMetrics({ records }: { records: Measurement[] }) {
  const [group, setGroup] = useState<Group>('body');
  const [metric, setMetric] = useState('weight');
  const selectId = useId();
  const trend = catalog.flatMap((item) => item.metrics).find((item) => item.id === metric) ?? scalar('weight');
  const timeline = records.flatMap((record) => {
    const value = trend.value(record);
    return value === undefined ? [] : [{ date: utcTimestamp(record), value, time: record.time }];
  }).sort((a, b) => a.date - b.date);
  const latestSegment = records.find((record) => Object.keys(record.fitdays?.segments ?? {}).length);
  const names = group === 'body' ? composition : indicators;
  const dateLabel = (time: number, year = false) => displayDay(new Date(time).toISOString().slice(0, 10), year ? { dateStyle: 'medium' } : { day: 'numeric', month: 'short' });

  function selectTrend(id: string) {
    setMetric(id);
    setGroup(id.includes(':') ? 'segments' : composition.includes(id as Metric) ? 'body' : 'indicators');
  }

  return <>
    <section className="panel padded body-indicators"><PanelHead title="Indicadores da balança" subtitle="Último valor disponível de cada indicador no período selecionado" action={<Segmented label="Grupo de indicadores" items={groups} value={group} onChange={setGroup} />} />
      {group === 'segments' ? latestSegment ? <div className="body-segments">
        <p>Última análise segmentar · {displayDay(latestSegment.date, { dateStyle: 'medium' })} às {latestSegment.time}</p>
        <div className="table-scroll"><table><thead><tr><th>Região</th><th>Gordura segmentar</th><th>Equilíbrio muscular</th><th>Impedância · 20 / 100 kHz</th></tr></thead>
          <tbody>{parts.map(([key, label]) => {
            const data = latestSegment.fitdays?.segments[key];
            return <tr key={key}><th scope="row">{label}</th><td><button type="button" onClick={() => selectTrend(`${key}:fatKg`)}>{displayValue(data?.fat?.kg, 'kg')} · {displayValue(data?.fat?.percent, '%')}</button>{data?.fat?.rating && <small>{data.fat.rating}</small>}</td>
              <td><button type="button" onClick={() => selectTrend(`${key}:muscleKg`)}>{displayValue(data?.muscle?.kg, 'kg')} · {displayValue(data?.muscle?.percent, '%')}</button>{data?.muscle?.rating && <small>{data.muscle.rating}</small>}</td>
              <td><button type="button" onClick={() => selectTrend(`${key}:low`)}>{displayValue(data?.impedance?.low, 'Ω')} / {displayValue(data?.impedance?.high, 'Ω')}</button></td></tr>;
          })}</tbody></table></div></div> : <Empty title="Sem análise segmentar neste período" text="As regiões aparecem quando a balança as inclui na exportação." />
        : <div className="body-metric-grid">{names.map((id) => {
          const field = measurementFields[id];
          const entry = records.find((record) => record.values[id] !== undefined);
          return <button className="body-metric" key={id} type="button" aria-pressed={metric === id} onClick={() => selectTrend(id)}>
            <span>{field.label}{['muscle', 'musclePct', 'skeletal', 'skeletalPct', 'water', 'waterKg', 'protein', 'proteinKg', 'bone', 'bonePct'].includes(id) ? ` (${field.unit})` : ''}</span>
            <strong>{displayValue(entry?.values[id], field.unit)}</strong><small>{entry ? displayDay(entry.date, { dateStyle: 'medium' }) : 'Sem registro'}</small>
          </button>;
        })}</div>}
    </section>
    <section className="panel padded measurement-chart-panel"><PanelHead title="Evolução por métrica" subtitle={timeline.length ? `${timeline.length} ${timeline.length === 1 ? 'medição registrada' : 'medições registradas'} · ${trend.label}` : trend.label}
      action={<label className="body-trend-select" htmlFor={selectId}><span className="sr-only">Métrica do gráfico</span><select id={selectId} value={metric} onChange={(event) => selectTrend(event.target.value)}>
        {catalog.map((group) => <optgroup label={group.label} key={group.label}>{group.metrics.map((option) => <option value={option.id} key={option.id}>{option.label}{option.unit ? ` (${option.unit})` : ''}</option>)}</optgroup>)}</select></label>} />
      {timeline.length ? <div className="measurement-chart"><ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
        <LineChart data={timeline} margin={{ top: 10, right: 16, bottom: 4, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke="#2b2e3c" strokeDasharray="3 5" />
          <XAxis dataKey="date" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(value) => dateLabel(value, timeline.length > 15)} axisLine={false} tickLine={false} minTickGap={30} tick={{ fill: '#969bb1', fontSize: 11 }} />
          <YAxis domain={['auto', 'auto']} axisLine={false} tickLine={false} tickFormatter={asNumber} tick={{ fill: '#969bb1', fontSize: 11 }} />
          <Tooltip labelFormatter={(value, points) => `${dateLabel(Number(value), true)} · ${points[0]?.payload?.time ?? ''}`} formatter={(value) => [displayValue(Number(value), trend.unit), trend.label]}
            contentStyle={{ background: '#232635', border: '1px solid #393c4e', borderRadius: 10 }} labelStyle={{ color: '#eef0fc' }} itemStyle={{ color: '#c7afff' }} />
          <Line type="linear" dataKey="value" stroke="#a789fb" strokeWidth={2} dot={timeline.length < 40 ? { r: 3, fill: '#bda6ff' } : false} isAnimationActive={false} />
        </LineChart></ResponsiveContainer></div> : <Empty title="Sem medições para este filtro" text="Selecione outra métrica, período ou fonte." />}
    </section>
  </>;
}
