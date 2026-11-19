import { useDeferredValue, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Clock3, FileUp, Gauge, HeartPulse, MapPin, Mountain, Route, Search } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import Papa from 'papaparse';
import { defaultZone, displayDay, duration, localDay, number, pace, shiftDay } from '../shared/dates';
import { daySchema, sports, type Activity, type Range, type Sport } from '../shared/model';
import { ActivityList, Dialog, Empty, Loading, PageTitle, PanelHead, SportIcon, SportSelect } from './components';
import { rangeOptions } from './dashboard';
import { api, useApp, useRemote } from './data';

export type ActivityPage = { items: Activity[]; next: number | null };

export function Activities() {
  const { status, revision } = useApp();
  const [range, setRange] = useState<Range>('all');
  const [sport, setSport] = useState('');
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search);
  const [offset, setOffset] = useState(0);
  const [upload, setUpload] = useState(false);
  const from = range === 'all' ? '1900-01-01' : shiftDay(localDay(), 1 - Number(range));
  const params = new URLSearchParams({ from, q, sport, offset: String(offset) });
  const page = useRemote<ActivityPage>(`/activities?${params}`, revision);
  return <>
    <PageTitle title="Atividades" subtitle="Seu histórico de treinos, em todas as modalidades." action={status?.mode === 'live' && <button className="button" onClick={() => setUpload(true)}><FileUp size={16} /> Importar CSV</button>} />
    <section className="panel activity-page">
      <div className="list-toolbar">
        <label className="search-field"><Search size={17} /><span className="sr-only">Buscar atividade</span><input placeholder="Buscar atividade" value={search} onChange={(event) => { setOffset(0); setSearch(event.target.value); }} /></label>
        <SportSelect value={sport} change={(value) => { setSport(value); setOffset(0); }} />
        <select aria-label="Período" value={range} onChange={(event) => { setRange(event.target.value as Range); setOffset(0); }}>{rangeOptions.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select>
      </div>
      {page.data?.items.length ? <ActivityList items={page.data.items} /> : page.loading ? <Loading /> : <Empty title="Nenhuma atividade encontrada" text={page.error ?? 'Tente outro filtro ou aguarde a sincronização.'} />}
      <div className="pagination"><span>Página {Math.floor(offset / 12) + 1}</span>
        <button className="icon-button" aria-label="Página anterior" disabled={!offset} onClick={() => setOffset((value) => Math.max(0, value - 12))}><ChevronLeft size={17} /></button>
        <button className="icon-button" aria-label="Próxima página" disabled={page.data?.next == null} onClick={() => setOffset(page.data?.next ?? offset)}><ChevronRight size={17} /></button>
      </div>
    </section>
    {upload && <ImportDialog onClose={() => setUpload(false)} />}
  </>;
}

export function ActivityDetail() {
  const { id } = useParams();
  const { revision } = useApp();
  const activity = useRemote<Activity>(id ? `/activities/${encodeURIComponent(id)}` : null, revision);
  const item = activity.data;
  const zoneTotal = (item?.zones ?? []).reduce<number>((total, value) => total + (value ?? 0), 0);
  return <>
    <Link className="back-link" to="/atividades"><ArrowLeft size={16} /> Todas as atividades</Link>
    {!item ? activity.loading ? <Loading /> : <Empty title="Atividade indisponível" text={activity.error ?? undefined} /> : <>
      <PageTitle title={item.title} subtitle={`${sports[item.sport]} · ${displayDay(item.date, { dateStyle: 'full' })}`} action={<SportIcon sport={item.sport} size={22} />} />
      <div className="stats-grid detail-stats">
        {[[Route, 'Distância', item.distance == null ? '—' : `${number(item.distance / 1000, 2)} km`],
          [Clock3, 'Duração', duration(item.seconds)], [HeartPulse, 'FC média', item.heartRate == null ? '—' : `${number(item.heartRate)} bpm`],
          [Mountain, 'Ganho de elevação', item.elevation == null ? '—' : `${number(item.elevation)} m`]].map(([Icon, label, value]) => {
          const MetricIcon = Icon as typeof Route;
          return <article className="panel stat" key={String(label)}><div className="stat-top"><span className="icon-tile violet"><MetricIcon size={17} /></span>{String(label)}</div><div className="stat-value">{String(value)}</div></article>;
        })}
      </div>
      <div className="dashboard-columns detail-columns">
        <section className="panel padded"><PanelHead title="Voltas" subtitle={item.laps?.length ? 'Voltas disponíveis para esta sessão' : undefined} />
          {item.laps?.length ? <div className="table-scroll"><table><thead><tr><th>Volta</th><th>Distância</th><th>Tempo</th><th>Ritmo</th><th>FC</th></tr></thead><tbody>{item.laps.map((lap, index) => <tr key={index}><td>{lap.label}</td><td>{lap.meters == null ? '—' : `${number(lap.meters / 1000, 2)} km`}</td><td>{lap.seconds == null ? '—' : duration(lap.seconds)}</td><td>{lap.seconds == null ? '—' : pace(lap.seconds, lap.meters)}</td><td>{lap.heartRate == null ? '—' : `${lap.heartRate} bpm`}</td></tr>)}</tbody></table></div> : <Empty title="Sem voltas disponíveis" text="Este registro contém somente o resumo da atividade." />}
        </section>
        <section className="panel padded"><PanelHead title="Intensidade" subtitle={`Origem · ${item.source === 'demo' ? 'demonstração' : item.source === 'csv' ? 'CSV do Garmin Connect' : 'Garmin'}`} />
          {zoneTotal ? <div className="zone-list">{item.zones?.map((value, index) => <div className={`zone zone-${index + 1}`} key={index}><span>Z{index + 1}</span><progress max={zoneTotal} value={value ?? 0} aria-label={`Tempo na zona ${index + 1}`} /><strong>{value == null ? '—' : duration(value)}</strong></div>)}</div> : <p className="muted-note">Não há tempos em zonas neste registro.</p>}
          <div className="intensity-footer"><span><Gauge size={16} /> {item.sport === 'run' ? 'Ritmo médio' : 'Velocidade média'} <strong>{item.sport === 'run' ? `${pace(item.seconds, item.distance)} /km` : item.distance != null && item.seconds > 0 ? `${number(item.distance / item.seconds * 3.6, 1)} km/h` : '—'}</strong></span><span><MapPin size={16} /> Carga da atividade <strong>{item.trainingLoad ?? '—'}</strong></span></div>
        </section>
      </div>
    </>}
  </>;
}

function flat(value: string) { return value.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, ''); }

function csvSport(value: string): Sport {
  const text = flat(value);
  const patterns = { run: /runn|corrida|^run$/, walk: /walk|hik|caminhada/, bike: /cycl|bik|cicl|pedal/, strength: /muscul|strength|forca/, swim: /swim|natac/, cardio: /cardio|hiit/ } as const;
  return (Object.keys(patterns) as (keyof typeof patterns)[]).find((key) => patterns[key].test(text)) ?? 'other';
}

function csvNumber(input: string) {
  const raw = input.trim().replace(/\s/g, '');
  const cleaned = raw.includes(',') && raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
}

function dateFromCsv(input: string) {
  const iso = /^(\d{4}-\d{2}-\d{2})[T ](\d\d:\d\d)(?::(\d\d))?(Z|[+-]\d\d:?\d\d)?$/.exec(input.trim());
  const br = /^(\d\d)\/(\d\d)\/(\d{4})\s+(\d\d:\d\d)(?::(\d\d))?$/.exec(input.trim());
  if (!iso && !br) return null;
  const day = iso ? iso[1] : `${br![3]}-${br![2]}-${br![1]}`;
  if (!daySchema.safeParse(day).success) return null;
  const time = iso ? `${iso[2]}:${iso[3] ?? '00'}` : `${br![4]}:${br![5] ?? '00'}`;
  if (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)) return null;
  if (iso?.[4]) {
    const when = new Date(`${day}T${time}${iso[4]}`);
    return Number.isFinite(when.getTime()) ? { date: localDay(when), start: when.toISOString() } : null;
  }
  const utc = new Date(`${day}T${time}Z`);
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: defaultZone, timeZoneName: 'longOffset' }).formatToParts(utc).find((part) => part.type === 'timeZoneName')?.value.slice(3) || '+00:00';
  return { date: day, start: new Date(`${day}T${time}${offset}`).toISOString() };
}

async function previewCsv(text: string, imperial: boolean) {
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: flat });
  const fields = parsed.meta.fields ?? [];
  const dateKeys = ['date', 'data', 'data de inicio', 'start time'];
  if (!dateKeys.some((key) => fields.includes(key))) throw new Error('O CSV precisa conter a coluna Data ou Date.');
  const items: Activity[] = [];
  let invalid = 0;
  for (const row of parsed.data) {
    const read = (keys: string[]) => keys.map((key) => row[key]).find((value) => typeof value === 'string' && value.trim())?.trim() ?? '';
    const start = dateFromCsv(read(dateKeys));
    const rawTime = read(['time', 'tempo', 'duration', 'duracao', 'tempo total']);
    const segments = rawTime.split(':');
    const parts = segments.map(Number);
    const seconds = /^(?:\d+:)?\d{1,3}:[0-5]\d(?:[.,]\d+)?$/.test(rawTime) ? parts.slice(0, -1).reduce((total, value) => total * 60 + value, 0) * 60 + Number(segments.at(-1)!.replace(',', '.')) : NaN;
    const sport = csvSport(read(['activity type', 'tipo de atividade', 'activity', 'modalidade']));
    if (!start || !Number.isSafeInteger(Math.round(seconds)) || seconds < 0) { invalid++; continue; }
    const dist = csvNumber(read(['distance', 'distancia']));
    const up = csvNumber(read(['total ascent', 'elevacao total', 'subida total', 'ganho de elevacao']));
    const id = read(['activity id', 'id da atividade', 'activityid']);
    const signature = `${start.start}|${sport}|${Math.round(seconds)}|${dist ?? ''}`;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature));
    const key = [...new Uint8Array(digest)].slice(0, 12).map((value) => value.toString(16).padStart(2, '0')).join('');
    items.push({ ...start, id: /^\d+$/.test(id) ? `garmin:${id}` : `csv:${key}`,
      title: read(['title', 'titulo', 'nome', 'activity name']).slice(0, 180) || sports[sport], sport, seconds: Math.round(seconds),
      distance: dist == null ? null : Math.round(dist * (imperial ? 1609.344 : 1000)), elevation: up == null ? null : Math.round(up * (imperial ? .3048 : 1)),
      heartRate: csvNumber(read(['avg hr', 'fc media', 'frequencia cardiaca media', 'average heart rate'])), source: 'csv' });
  }
  return { items, invalid, warnings: parsed.errors.length };
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { notify, refresh } = useApp();
  const [imperial, setImperial] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewCsv>> | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  async function execute() {
    if (!file) return;
    setWorking(true); setMessage('');
    let imported = 0;
    let skipped = 0;
    let needsReview = 0;
    try {
      if (!preview) { setPreview(await previewCsv(await file.text(), imperial)); return; }
      for (let offset = 0; offset < preview.items.length; offset += 10) {
        const result = await api<{ imported: number; skipped: number; needsReview: number }>('/activities/import', { method: 'POST', body: JSON.stringify(preview.items.slice(offset, offset + 10)) });
        imported += result.imported; skipped += result.skipped; needsReview += result.needsReview;
      }
      notify(`${imported} atividades importadas · ${skipped} já cadastradas ou ignoradas.${needsReview ? ` ${needsReview} correspondências ambíguas.` : ''}`);
      refresh(); onClose();
    } catch (error) {
      setMessage(`${(error as Error).message}${imported ? ` ${imported} atividades já foram salvas. Você pode repetir o envio.` : ''}`);
      if (imported) refresh();
    } finally { setWorking(false); }
  }
  return <Dialog title="Importar atividades" subtitle="Use um CSV exportado pela lista de atividades do Garmin Connect." onClose={working ? () => {} : onClose}>
    <div className="form-grid"><label className="field full">Arquivo CSV<input type="file" accept=".csv,text/csv" disabled={working} onChange={(event) => { const selected = event.target.files?.[0] ?? null; setPreview(null); setMessage(''); setFile(selected && selected.size <= 2_000_000 ? selected : null); if (selected && selected.size > 2_000_000) setMessage('Escolha um arquivo de até 2 MB.'); }} /></label>
    <label className="field full">Unidades do arquivo<select value={imperial ? 'imperial' : 'metric'} disabled={working} onChange={(event) => { setImperial(event.target.value === 'imperial'); setPreview(null); }}><option value="metric">Métricas (km e m)</option><option value="imperial">Imperiais (mi e ft)</option></select></label></div>
    {preview && <div className="muted-note"><strong>{preview.items.length} linhas válidas</strong> · {preview.invalid} inválidas{preview.warnings ? ` · ${preview.warnings} avisos de formatação` : ''}
      <ul>{preview.items.slice(0, 4).map((item, index) => <li key={`${item.id}-${index}`}>{displayDay(item.date)} · {item.title} · {duration(item.seconds)}</li>)}</ul></div>}
    {message && <p className="form-error" role="alert">{message}</p>}
    <footer className="dialog-actions"><button className="button" onClick={onClose} disabled={working}>Cancelar</button><button className="button primary" disabled={!file || working || preview?.items.length === 0} onClick={execute}>{working ? 'Processando…' : preview ? 'Confirmar importação' : 'Ver prévia'}</button></footer>
  </Dialog>;
}
