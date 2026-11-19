import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Activity as ActivityIcon, Bike, ChevronRight, CircleOff, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Dumbbell, Footprints, Gauge, HeartPulse, LoaderCircle, MoveUpRight, Sun, Waves, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { defaultZone, displayDay, duration, number, pace } from '../shared/dates';
import { sports, type Activity, type Sport } from '../shared/model';

export const sportIcons = { run: Footprints, walk: Footprints, strength: Dumbbell, bike: Bike, swim: Waves, cardio: HeartPulse, other: ActivityIcon };
export const sportTones = { run: 'violet', walk: 'green', strength: 'amber', bike: 'blue', swim: 'blue', cardio: 'rose', other: 'muted' };

export function SportIcon({ sport, size = 18 }: { sport: Sport; size?: number }) {
  const Icon = sportIcons[sport];
  return <span className={`icon-tile ${sportTones[sport]}`}><Icon size={size} aria-hidden="true" /></span>;
}

export function WeatherIcon({ code, day = true, size = 22, className }: { code: number | null; day?: boolean; size?: number; className?: string }) {
  const Icon = code == null ? Cloud : code === 0 ? day ? Sun : CloudMoon : code <= 2 ? day ? CloudSun : CloudMoon
    : code === 3 ? Cloud : code < 50 ? CloudFog : code < 60 ? CloudDrizzle : code < 70 ? CloudRain : code < 80 ? CloudSnow : code < 95 ? CloudRain : CloudLightning;
  return <Icon size={size} strokeWidth={1.65} aria-hidden="true" className={className} />;
}

export function weatherDescription(code: number | null) {
  if (code === null) return 'Condição indisponível';
  if (code === 0) return 'Céu limpo';
  if (code <= 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code < 50) return 'Neblina';
  if (code < 60) return 'Garoa';
  if (code < 70 || code >= 80 && code <= 82) return 'Chuva';
  if (code < 95) return 'Neve';
  return 'Trovoadas';
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return <div className="empty"><CircleOff size={23} strokeWidth={1.5} /><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>;
}

export function Loading({ label = 'Carregando…' }: { label?: string }) {
  return <div className="loading" role="status"><LoaderCircle size={20} className="spin" />{label}</div>;
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <header className="page-title"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</header>;
}

export function PanelHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="panel-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>;
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="text-link" to={to}>{children}<MoveUpRight size={14} /></Link>;
}

export function Segmented<T extends string>({ items, value, onChange, label }: {
  items: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return <div className="segmented" role="group" aria-label={label}>{items.map((item) => <button key={item.value} type="button" aria-pressed={value === item.value}
    className={value === item.value ? 'selected' : undefined} onClick={() => onChange(item.value)}>{item.label}</button>)}</div>;
}

export function ActivityList({ items }: { items: Activity[] }) {
  return <ul className="activity-list">{items.map((item) => (
    <li key={item.id}>
      <Link to={`/atividades/${encodeURIComponent(item.id)}`} className="activity-row">
        <SportIcon sport={item.sport} />
        <span className="activity-name"><strong>{item.title}</strong><small>{sports[item.sport]} <span>·</span> {displayDay(item.date)}</small></span>
        <span className="activity-distance">{item.distance == null ? '—' : `${number(item.distance / 1000, 2)} km`}</span>
        <span className="activity-time">{duration(item.seconds)}</span>
        <span className="activity-pace">{item.sport === 'run' ? `${pace(item.seconds, item.distance)}${item.distance ? ' /km' : ''}` : item.heartRate == null ? '—' : `${number(item.heartRate)} bpm`}</span>
        <ChevronRight size={17} className="activity-chevron" />
      </Link>
    </li>
  ))}</ul>;
}

export function Dialog({ title, subtitle, children, onClose }: { title: string; subtitle?: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { const element = ref.current; element?.showModal(); return () => { if (element?.open) element.close(); }; }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="dialog-inner" onClick={(event) => event.stopPropagation()}>
      <div className="dialog-head"><div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="icon-button" onClick={onClose} aria-label="Fechar"><X size={20} /></button></div>
      {children}
    </section>
  </dialog>;
}

export function ConfirmDelete({ title, description, onClose, remove }: { title: string; description: string; onClose: () => void; remove: () => Promise<void> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return <Dialog title={title} subtitle={description} onClose={onClose}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <footer className="dialog-actions"><button className="button" type="button" onClick={onClose}>Cancelar</button><button className="button danger" type="button" disabled={pending} onClick={async () => {
      setPending(true);
      try { await remove(); onClose(); } catch (err) { setError((err as Error).message); setPending(false); }
    }}>{pending ? 'Excluindo…' : 'Excluir'}</button></footer>
  </Dialog>;
}

export function formattedInstant(instant: string | null, zone = defaultZone) {
  if (!instant) return '—';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: zone }).format(new Date(instant));
}

export function StatValue({ value, unit }: { value: ReactNode; unit?: string }) {
  return <div className="stat-value">{value}{unit && <small>{unit}</small>}</div>;
}

export function parseDecimal(input: string) {
  const value = input.trim().replace(',', '.');
  if (!value) return undefined;
  return /^\d+(\.\d+)?$/.test(value) ? Number(value) : Number.NaN;
}

export function SportSelect({ value, change }: { value: string; change: (value: string) => void }) {
  return <label className="select-icon"><Gauge size={15} /><span className="sr-only">Modalidade</span><select value={value} onChange={(event) => change(event.target.value)}><option value="">Todas as modalidades</option>{Object.entries(sports).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>;
}
