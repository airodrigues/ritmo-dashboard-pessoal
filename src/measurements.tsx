import { useState, type FormEvent } from 'react';
import { CalendarDays, Edit3, FileUp, Plus, Scale, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { displayDay, hour, localDay, number, shiftDay } from '../shared/dates';
import { measurementFields, measurementSchema, type Measurement, type Metric, type Range } from '../shared/model';
import { ConfirmDelete, Dialog, Empty, PageTitle, PanelHead, parseDecimal } from './components';
import { BodyTrendCards, rangeOptions } from './dashboard';
import { BodyMetrics } from './body-metrics';
import { FitdaysImport } from './fitdays-import';
import { useApp } from './data';

const primary = ['weight', 'fat', 'fatKg', 'muscle', 'skeletal', 'lean'] as const;
const allMetrics = Object.keys(measurementFields) as Metric[];
const secondary = allMetrics.filter((key) => !primary.some((item) => item === key));

function parseMetric(key: Metric, value: string) {
  const input = value.trim();
  if (input.startsWith('-') && 'min' in measurementFields[key]) return -(parseDecimal(input.slice(1)) ?? NaN);
  return parseDecimal(input);
}

export function Measurements() {
  const { measurements, remove, notify, status } = useApp();
  const [search, setSearch] = useSearchParams();
  const [editing, setEditing] = useState<Measurement | null>(null);
  const [removing, setRemoving] = useState<Measurement | null>(null);
  const [details, setDetails] = useState<Measurement | null>(null);
  const [source, setSource] = useState<Measurement['source']>('Fitdays');
  const [range, setRange] = useState<Range>('all');
  const [visible, setVisible] = useState(12);
  const from = range === 'all' ? undefined : shiftDay(localDay(), 1 - Number(range));
  const latest = measurements.filter((item) => item.source === source && (!from || item.date >= from)).sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  const open = search.get('novo') === '1' || editing !== null;
  const close = () => { setEditing(null); if (search.has('novo')) setSearch({}, { replace: true }); };
  return <>
    <PageTitle title="Composição corporal" subtitle="Histórico e evolução das medições da balança." action={<div className="group body-page-actions">
      <button className={`button${status?.mode === 'live' ? '' : ' primary'}`} onClick={() => setSearch({ novo: '1' })}><Plus size={17} /> Nova medição</button>
      {status?.mode === 'live' && <button className="button primary" onClick={() => setSearch({ importar: '1' })}><FileUp size={17} /> Importar Fitdays</button>}
    </div>} />
    <section className="panel padded measurement-summary"><PanelHead title="Últimas medições" subtitle={latest[0] ? `${latest.length} registros · Mais recente em ${displayDay(latest[0].date, { dateStyle: 'medium' })} às ${latest[0].time}` : 'Sem medições neste recorte.'} action={<div className="group body-filters">
      <select aria-label="Fonte da medição" value={source} onChange={(event) => { setSource(event.target.value as Measurement['source']); setVisible(12); }}><option>Fitdays</option><option>Outra balança</option></select>
      <select aria-label="Período das medições" value={range} onChange={(event) => { setRange(event.target.value as Range); setVisible(12); }}>{rangeOptions.map((option) => <option key={option.value} value={option.value}>{option.value === 'all' ? 'Todo o histórico' : option.label}</option>)}</select>
    </div>} /><BodyTrendCards measurements={latest} />
    </section>
    <BodyMetrics records={latest} />
    <section className="panel padded"><PanelHead title="Histórico de medições" subtitle={latest.length ? `${latest.length} registros` : undefined} />
      {latest.length ? <ul className="measurement-list">{latest.slice(0, visible).map((item) => <li key={item.id}>
        <span className="icon-tile violet"><Scale size={17} /></span>
        <button type="button" className="measurement-row-name measurement-details" onClick={() => setDetails(item)} aria-label={`Ver detalhes da medição de ${item.date} às ${item.time}`}><strong>{displayDay(item.date, { day: '2-digit', month: 'short', year: 'numeric' })}</strong><small><CalendarDays size={12} /> {item.time} · {item.source}</small></button>
        <div className="measurement-row-values">{([...new Set<Metric>(['weight', 'fat', 'skeletal', ...allMetrics])].filter((key) => item.values[key] !== undefined)).slice(0, 3).map((key) => <span key={key}><strong>{number(item.values[key]!, key === 'whr' ? 2 : 1)} {measurementFields[key].unit}</strong><small>{measurementFields[key].label}</small></span>)}</div>
        <button className="icon-button" aria-label={`Editar medição de ${displayDay(item.date)}`} onClick={() => setEditing(item)}><Edit3 size={16} /></button>
        <button className="icon-button" aria-label={`Excluir medição de ${displayDay(item.date)}`} onClick={() => setRemoving(item)}><Trash2 size={16} /></button>
      </li>)}</ul> : <Empty title="Nenhuma medição registrada" action={<button className="button primary" onClick={() => setSearch({ novo: '1' })}><Plus size={16} /> Registrar</button>} />}
      {latest.length > visible && <button className="button load-more" onClick={() => setVisible((value) => value + 12)}>Mostrar mais</button>}
    </section>
    {status?.mode === 'live' && search.get('importar') === '1' && <FitdaysImport onClose={() => setSearch({}, { replace: true })} />}
    {details && <Dialog title="Detalhes da medição" subtitle={`${displayDay(details.date, { dateStyle: 'medium' })} · ${details.time} · ${details.source}`} onClose={() => setDetails(null)}>
      <div className="table-scroll body-raw"><table><thead><tr><th>{details.fitdays ? 'Coluna do Fitdays' : 'Indicador'}</th><th>{details.fitdays ? 'Valor no arquivo' : 'Valor'}</th></tr></thead><tbody>
        {(details.fitdays?.raw ?? allMetrics.flatMap((id) => details.values[id] === undefined ? [] : [[measurementFields[id].label, `${number(details.values[id], id === 'whr' ? 2 : 1)} ${measurementFields[id].unit}`]])).map(([label, value], index) => <tr key={`${label}-${index}`}><th scope="row">{label}</th><td>{value.trim() || '—'}</td></tr>)}
      </tbody></table></div>
      <footer className="dialog-actions"><button className="button" onClick={() => setDetails(null)}>Fechar</button></footer>
    </Dialog>}
    {open && <MeasurementEditor record={editing} onClose={close} />}
    {removing && <ConfirmDelete title="Excluir medição?" description="A medição será retirada do histórico e dos gráficos." onClose={() => setRemoving(null)} remove={async () => { await remove('measurements', removing.id); notify('Medição excluída.'); }} />}
  </>;
}

function MeasurementEditor({ record, onClose }: { record: Measurement | null; onClose: () => void }) {
  const { save, notify } = useApp();
  const [date, setDate] = useState(record?.date ?? localDay());
  const [time, setTime] = useState(record?.time ?? hour(Date.now() / 1000));
  const [source, setSource] = useState<Measurement['source']>(record?.source ?? 'Fitdays');
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(record?.values ?? {}).map(([key, value]) => [key, String(value).replace('.', ',')])));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const entry = measurementSchema.safeParse({ id: record?.id ?? crypto.randomUUID(), date, time, source, fitdays: record?.fitdays,
      values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, parseMetric(key as Metric, value)])) });
    if (!entry.success) { setError('Informe data, hora e pelo menos um valor válido. Use o número da medição, como 72,4.'); return; }
    setPending(true);
    try { await save('measurements', entry.data); notify('Medição salva.'); onClose(); } catch (err) { setError((err as Error).message); setPending(false); }
  }
  const field = (key: Metric) => <label className="field" key={key}>{measurementFields[key].label}{measurementFields[key].unit ? ` (${measurementFields[key].unit})` : ''}
    <input placeholder="—" inputMode="decimal" aria-label={`${measurementFields[key].label}${measurementFields[key].unit ? ` (${measurementFields[key].unit})` : ''}`} value={values[key] ?? ''} onChange={(event) => setValues({ ...values, [key]: event.target.value })} />
  </label>;
  return <Dialog title={record ? 'Editar medição' : 'Registrar medição'} subtitle="Preencha os valores disponíveis no relatório ou na balança." onClose={onClose}>
    <form onSubmit={submit}>
      <div className="form-grid"><label className="field">Data<input type="date" value={date} max={localDay()} required readOnly={Boolean(record?.fitdays)} onChange={(event) => setDate(event.target.value)} /></label><label className="field">Hora<input type="time" step="1" value={time} required readOnly={Boolean(record?.fitdays)} onChange={(event) => setTime(event.target.value)} /></label>
        <label className="field full">Fonte<select value={source} disabled={Boolean(record?.fitdays)} onChange={(event) => setSource(event.target.value as Measurement['source'])}><option>Fitdays</option><option>Outra balança</option></select></label>{primary.map(field)}</div>
      <details className="more-metrics" open={record ? secondary.some((key) => record.values[key] !== undefined) || undefined : undefined}><summary>Mais métricas</summary><div className="form-grid">{secondary.map(field)}</div></details>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button type="submit" className="button primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar medição'}</button></footer>
    </form>
  </Dialog>;
}
