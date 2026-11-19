import { useId, useState, type ReactNode } from 'react';
import { Activity as ActivityIcon, ArrowDownRight, ArrowRight, ArrowUpRight, BatteryMedium, CalendarDays, ChevronRight, Clock3, CloudSun, Droplets, FileUp, Flag, HeartPulse, MapPin, MoonStar, Mountain, MoveUpRight, Plus, Route, Timer, Wind } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { daysBetween, displayDay, duration, hour, localDay, monday, number, pace, shiftDay } from '../shared/dates';
import { measurementFields, sports, type Measurement, type Metric, type Race, type Range, type Sport, type Summary, type Totals } from '../shared/model';
import { ActivityList, Empty, Loading, PageTitle, PanelHead, Segmented, SportSelect, StatValue, TextLink, WeatherIcon, weatherDescription } from './components';
import { useApp, useRemote } from './data';

export const rangeOptions = [
  { label: '7 dias', value: '7' }, { label: '30 dias', value: '30' }, { label: '90 dias', value: '90' },
  { label: '1 ano', value: '365' }, { label: 'Tudo', value: 'all' },
] as const;

export function activeRace(races: Race[], today = localDay()) {
  return races.filter((item) => !item.completed && item.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
}

export function increment(current: number, previous: number | undefined) {
  if (previous == null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function Trend({ change, fallback }: { change: number | null; fallback?: string }) {
  return <div className="stat-foot">{change !== null && change !== 0 ? <>
    <span className={change > 0 ? 'trend-up' : 'trend-down'}>{change > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{number(Math.abs(change))}%</span>
    <span>vs. período anterior</span>
  </> : <span>{change === 0 ? 'Igual ao período anterior' : fallback ?? 'No período selecionado'}</span>}</div>;
}

function Stat({ label, icon, tone, value, unit, change, fallback }: { label: string; icon: ReactNode; tone: string; value: ReactNode; unit?: string; change?: number | null; fallback?: string }) {
  return <article className="panel stat"><div className="stat-top"><span className={`icon-tile ${tone}`}>{icon}</span><span>{label}</span></div>
    <StatValue value={value} unit={unit} /><Trend change={change ?? null} fallback={fallback} />
  </article>;
}

function Stats({ summary }: { summary: Summary }) {
  const { count, distance, seconds } = summary.totals;
  const shortTime = `${Math.floor(seconds / 3600)}h ${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}m`;
  const delta = (key: keyof Totals) => increment(summary.totals[key], summary.previous?.[key]);
  return <div className="stats-grid">
    <Stat label="Atividades" value={number(count)} change={delta('count')} icon={<ActivityIcon size={18} />} tone="violet" />
    <Stat label="Tempo de treino" value={shortTime} change={delta('seconds')} icon={<Clock3 size={18} />} tone="blue" />
    <Stat label="Distância total" value={number(distance / 1000, 1)} unit="km" change={delta('distance')} icon={<Route size={18} />} tone="green" />
    <Stat label="Último longão" value={summary.longRun?.distance ? number(summary.longRun.distance / 1000, 1) : '—'} unit={summary.longRun ? 'km' : undefined}
      fallback={summary.longRun ? `${displayDay(summary.longRun.date)} · ${pace(summary.longRun.seconds, summary.longRun.distance)} /km` : 'Corridas de 12 km ou mais'} icon={<Mountain size={18} />} tone="amber" />
  </div>;
}

function VolumeChart({ summary, range }: { summary: Summary; range: Range }) {
  const [metric, setMetric] = useState<'distance' | 'time'>('distance');
  const gradient = useId().replace(/:/g, '');
  const monthly = range === '365' || range === 'all';
  const chart = summary.series.map((item) => ({ ...item, value: metric === 'distance' ? item.distance / 1000 : item.seconds / 60, label: displayDay(item.date, monthly ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }) }));
  const label = metric === 'distance' ? 'Distância' : 'Tempo';
  const unit = metric === 'distance' ? 'km' : 'min';
  const high = Math.max(0, ...chart.map((item) => item.value));
  const coverage = `${displayDay(summary.from)} – ${displayDay(summary.to)}`;
  return <section className="panel volume-panel">
    <PanelHead title="Volume de treino" subtitle={coverage} action={<Segmented items={[{ value: 'distance', label: 'Distância' }, { value: 'time', label: 'Tempo' }]} value={metric} onChange={setMetric} label="Métrica do gráfico" />} />
    {!summary.totals.count ? <Empty title="Sem atividades no período" text="Altere os filtros ou consulte o estado da sincronização." /> : <div className="volume-chart" aria-label={`${label} em ${unit}, ${coverage}`}>
      <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
        <BarChart data={chart} margin={{ top: 8, right: 4, bottom: 1, left: -16 }} accessibilityLayer>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ab8cff" /><stop offset="100%" stopColor="#6f49d6" /></linearGradient></defs>
          <CartesianGrid stroke="#2b2e3c" vertical={false} strokeDasharray="3 5" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={10} minTickGap={24} tick={{ fill: '#969bb1', fontSize: 10 }} />
          <YAxis axisLine={false} tickLine={false} tickMargin={7} tickCount={5} allowDecimals={false} tick={{ fill: '#969bb1', fontSize: 11 }} />
          <Tooltip cursor={{ fill: '#ffffff0a' }} formatter={(value) => [`${number(Number(value), 1)} ${unit}`, label]} contentStyle={{ background: '#222433', border: '1px solid #373a4b', borderRadius: 10 }} labelStyle={{ color: '#e8e9f6' }} itemStyle={{ color: '#c3abff' }} />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={29} isAnimationActive={false}>
            {chart.map((item) => <Cell key={item.date} fill={item.value === high ? '#bc9dff' : `url(#${gradient})`} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <span className="sr-only">Total de {metric === 'distance' ? `${number(summary.totals.distance / 1000, 1)} km` : duration(summary.totals.seconds)}.</span>
    </div>}
    <div className="volume-bottom"><span><i />{label} {range === '90' ? 'por semana' : monthly ? 'por mês' : 'por dia'}</span><small>{summary.earliest && summary.earliest > summary.from ? `Há dados desde ${displayDay(summary.earliest)}` : `${summary.totals.count} atividades`}</small></div>
  </section>;
}

function RaceCard() {
  const { races, workouts } = useApp();
  const today = localDay();
  const race = activeRace(races, today);
  if (!race) return <section className="panel race-card no-race"><span className="race-flag"><Flag size={18} /></span><h2>Próxima prova</h2><p>Cadastre uma meia maratona para acompanhar o ciclo.</p><Link className="button race-button" to="/provas">Ver provas <ArrowRight size={15} /></Link></section>;
  const days = daysBetween(today, race.date);
  const length = Math.max(1, daysBetween(race.start, race.date));
  const progress = Math.max(0, Math.min(100, Math.round(daysBetween(race.start, today) / length * 100)));
  const week = Math.max(1, Math.floor(daysBetween(monday(race.start), monday(today)) / 7) + 1);
  const totalWeeks = Math.floor(daysBetween(monday(race.start), monday(race.date)) / 7) + 1;
  const coming = workouts.filter((item) => item.raceId === race.id && item.date >= today && item.state === 'Planejado' && item.type !== 'Descanso').sort((a, b) => a.date.localeCompare(b.date))[0];
  return <section className="panel race-card">
    <div className="race-card-content">
      <div className="race-kicker"><span className="race-flag"><Flag size={17} /></span><span>Próxima prova</span><span className="race-tag">21,1 km</span></div>
      <h2>{race.name}</h2>
      <span className="race-date"><CalendarDays size={14} />{displayDay(race.date, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      <div className="countdown">{days === 0 ? 'Hoje' : <>{days}<small> {days === 1 ? 'dia' : 'dias'}</small></>}</div>
      <div className="progress-meta"><span>{today < race.start ? 'Ciclo programado' : `Semana ${week} de ${totalWeeks}`}</span><strong>{progress}%</strong></div>
      <progress className="race-progress" value={progress} max={100} aria-label="Tempo decorrido no ciclo" />
      <div className="race-bottom"><span>{coming ? `A seguir · ${coming.label || coming.type}` : race.targetMinutes ? `Meta · ${duration(race.targetMinutes * 60)}` : 'Preparação'}</span>
        <Link to={`/provas/${race.id}`} aria-label="Abrir plano da prova" className="race-arrow"><ArrowRight size={17} /></Link></div>
    </div>
  </section>;
}

export const bodyHighlights = [
  { key: 'weight', tone: '#a789fb', label: 'Peso' }, { key: 'fat', tone: '#f4ab82', label: 'Gordura corporal' }, { key: 'skeletal', tone: '#58d8ae', label: 'Músculo esquelético' },
] as const;

export function BodyTrendCards({ measurements }: { measurements: Measurement[] }) {
  return <div className="mini-grid">{bodyHighlights.map(({ key, tone, label }) => <BodyTrend key={key} metric={key} tone={tone} label={label} measurements={measurements} />)}</div>;
}

function BodyTrend({ metric, label, tone, measurements }: { metric: Metric; label: string; tone: string; measurements: Measurement[] }) {
  const source = measurements.some((item) => item.source === 'Fitdays' && item.values[metric] != null) ? 'Fitdays' : 'Outra balança';
  const data = measurements.filter((item) => item.source === source && item.values[metric] != null).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).map((item) => ({ date: item.date, value: item.values[metric]! }));
  const last = data.at(-1);
  const first = last ? data.find((item) => item.date >= shiftDay(last.date, -30)) : undefined;
  const delta = last && first && first !== last ? Math.round((last.value - first.value) * 10) / 10 : null;
  const unit = measurementFields[metric].unit;
  return <article className="mini-stat"><span>{label}</span><strong>{last ? number(last.value, 1) : '—'} <small>{unit}</small></strong>
    {data.length >= 2 && <div className="mini-chart" aria-hidden="true"><ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}><LineChart data={data} margin={{ top: 7, bottom: 7, left: 0, right: 0 }}><YAxis hide domain={['dataMin', 'dataMax']} /><Line dataKey="value" type="monotone" stroke={tone} strokeWidth={2} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div>}
    <small className="mini-caption">{delta === null ? last ? `${displayDay(last.date)} · ${source}` : 'Sem medição' : <><b style={{ color: tone }}>{delta > 0 ? '+' : ''}{number(delta, 1)} {unit === '%' ? 'p.p.' : unit}</b> <span>· janela de 30 dias</span></>}</small>
  </article>;
}

function WeatherCard() {
  const { weather, weatherError, weatherLoading } = useApp();
  const window = weather?.windows[0];
  const zone = weather?.place.timezone;
  const windowDay = window && localDay(new Date(window.start * 1000), zone) === localDay(new Date(), zone) ? 'Hoje' : 'Amanhã';
  return <section className="panel weather-mini"><PanelHead title="Clima para treinar" action={<Link to="/clima" aria-label="Ver previsão completa" className="icon-button bare"><MoveUpRight size={16} /></Link>} />
    {weather ? <>
      <div className="weather-now"><div><span className="weather-place"><MapPin size={13} />{weather.place.name}{weather.stale ? ' · Em cache' : weather.demo ? ' · Simulado' : ''}</span>
      <div className="weather-temp">{weather.current.temp == null ? '—' : `${number(weather.current.temp)}°`}</div>
      <span className="weather-description">{weatherDescription(weather.current.code)}</span></div><div className="weather-glyph"><WeatherIcon code={weather.current.code} day={weather.current.day} size={60} /></div></div>
      <div className="weather-facts"><span><Droplets size={15} />{weather.current.rain == null ? '—' : `${number(weather.current.rain)}%`} chuva</span><span><Wind size={15} />{weather.current.wind == null ? '—' : `${number(weather.current.wind)} km/h`}</span></div>
      <Link className="window-chip" to="/clima"><CloudSun size={17} /><span>{window ? `${windowDay} · ${hour(window.start, zone)}–${hour(window.end, zone)} para treinar` : 'Sem janela sugerida nas próximas horas'}</span><ChevronRight size={15} /></Link>
    </> : weatherLoading ? <Loading label="Buscando previsão…" /> : <Empty title="Previsão indisponível" text={weatherError ?? undefined} />}
  </section>;
}

function Recovery({ wellness }: Pick<Summary, 'wellness'>) {
  const battery = wellness.find((item) => item.battery != null);
  const sleep = wellness.find((item) => item.sleepSeconds != null);
  const resting = wellness.find((item) => item.resting != null);
  const hrv = wellness.find((item) => item.hrv != null);
  const vo2 = wellness.find((item) => item.vo2 != null);
  const metric = (label: string, value: string, date: string | undefined, icon: ReactNode) => <div className="recovery-item"><span>{icon}{label}</span><strong>{value}</strong><small>{date ? displayDay(date) : 'Sem dados'}</small></div>;
  return <section className="panel recovery"><PanelHead title="Recuperação" subtitle="Últimas medições disponíveis" /><div className="recovery-grid">
    {metric('Body Battery', battery?.battery != null ? `${number(battery.battery)}/100` : '—', battery?.date, <BatteryMedium size={16} />)}
    {metric('Sono', sleep?.sleepSeconds != null ? duration(sleep.sleepSeconds) : '—', sleep?.date, <MoonStar size={16} />)}
    {metric('FC em repouso', resting?.resting != null ? `${number(resting.resting)} bpm` : '—', resting?.date, <HeartPulse size={16} />)}
    {metric('HRV noturna', hrv?.hrv != null ? `${number(hrv.hrv)} ms` : '—', hrv?.date, <ActivityIcon size={16} />)}
    {metric('VO₂ máx. · geral', vo2?.vo2 != null ? number(vo2.vo2, 1) : '—', vo2?.date, <Timer size={16} />)}
  </div></section>;
}

export function Dashboard() {
  const { measurements, revision, status } = useApp();
  const [range, setRange] = useState<Range>('30');
  const [sport, setSport] = useState('');
  const query = new URLSearchParams({ range, ...(sport ? { sport } : {}) });
  const { data, error, loading } = useRemote<Summary>(`/summary?${query}`, revision);
  const date = displayDay(localDay(), { weekday: 'long', day: 'numeric', month: 'long' });
  const body = measurements.filter((item) => item.date <= localDay() && (range === 'all' || item.date >= shiftDay(localDay(), 1 - Number(range))));
  return <>
    <PageTitle title="Visão geral" subtitle={date.charAt(0).toUpperCase() + date.slice(1)} action={<Segmented items={rangeOptions} value={range} onChange={setRange} label="Período" />} />
    {data ? <Stats summary={data} /> : error ? <div className="panel"><Empty title="Resumo indisponível" text={error} /></div> : <div className="panel stats-loading"><Loading label="Carregando histórico…" /></div>}
    <div className="dashboard-columns">
      {data ? <VolumeChart summary={data} range={range} /> : <section className="panel volume-panel"><PanelHead title="Volume de treino" />{loading ? <Loading /> : <Empty title="Sem volume para exibir" />}</section>}
      <RaceCard />
    </div>
    <div className="dashboard-columns body-weather">
      <section className="panel composition-panel"><PanelHead title="Composição corporal" subtitle="Evolução nas suas medições" action={status?.mode === 'live'
        ? <Link className="button button-small" to="/composicao?importar=1"><FileUp size={15} /> Importar</Link>
        : <Link className="button button-small" to="/composicao?novo=1"><Plus size={15} /> Registrar</Link>} />
        <BodyTrendCards measurements={body} /><div className="composition-footer"><span><ActivityIcon size={14} /> Bioimpedância</span><TextLink to="/composicao">Ver medições</TextLink></div>
      </section>
      <WeatherCard />
    </div>
    <div className="dashboard-columns dashboard-lower">
      <section className="panel recent-panel"><PanelHead title="Atividades recentes" subtitle={sport ? sports[sport as Sport] : 'Todas as modalidades'} action={<SportSelect value={sport} change={setSport} />} />
        {data?.recent.length ? <ActivityList items={data.recent} /> : loading ? <Loading /> : <Empty title="Sem atividades neste período" text={status?.garmin ? 'As atividades aparecem aqui conforme o Garmin sincroniza.' : undefined} />}
        <div className="panel-footer"><TextLink to="/atividades">Ver todas as atividades</TextLink></div>
      </section>
      <Recovery wellness={data?.wellness ?? []} />
    </div>
  </>;
}
