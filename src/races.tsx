import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Edit3, Flag, MapPin, Plus, Target, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { daysBetween, displayDay, duration, localDay, monday, number, pace, shiftDay } from '../shared/dates';
import { raceSchema, sports, workoutSchema, workoutTypes, type Race, type Workout } from '../shared/model';
import type { ActivityPage } from './activities';
import { ConfirmDelete, Dialog, Empty, PageTitle, PanelHead, parseDecimal } from './components';
import { useApp, useRemote } from './data';

const halfMarathon = 21_097.5;
type RaceEdit = { record?: Race };

export function Races() {
  const { races } = useApp();
  const [editor, setEditor] = useState(false);
  const router = useNavigate();
  const today = localDay();
  const upcoming = races.filter((item) => !item.completed && item.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = races.filter((item) => item.completed || item.date < today).sort((a, b) => b.date.localeCompare(a.date));
  function collection(label: string, rows: Race[]) {
    return <section className="panel padded race-list-panel"><PanelHead title={label} />{rows.length ? <ul className="race-list">{rows.map((item) => (
      <li key={item.id}><Link to={`/provas/${item.id}`}>
        <span className="icon-tile violet"><Flag size={18} /></span><div><strong>{item.name}</strong><small>{displayDay(item.date, { dateStyle: 'long' })}{item.city ? ` · ${item.city}` : ''}</small></div>
        <span className="race-list-tag">{item.completed ? 'Concluída' : item.date >= today ? `${daysBetween(today, item.date)} dias` : 'Encerrada'}</span><ChevronRight size={19} />
      </Link></li>))}</ul> : <Empty title={label === 'Próximas provas' ? 'Nenhuma prova programada' : 'Nenhuma prova anterior'} />}</section>;
  }
  return <><PageTitle title="Provas" subtitle="Planeje suas meias maratonas e acompanhe a execução de cada ciclo." action={<button onClick={() => setEditor(true)} className="button primary"><Plus size={17} /> Nova prova</button>} />
    {collection('Próximas provas', upcoming)}{collection('Histórico de provas', past)}
    {editor && <RaceEditor onClose={() => setEditor(false)} onSaved={(race) => router(`/provas/${race.id}`)} />}
  </>;
}

export function RaceDetail() {
  const { id } = useParams();
  const { races, workouts, remove, notify, revision } = useApp();
  const navigate = useNavigate();
  const race = races.find((item) => item.id === id);
  const today = localDay();
  const first = monday(race?.start ?? today);
  const last = monday(race?.date ?? today);
  const current = [first, monday(today), last].sort()[1];
  const [chosenWeek, setChosenWeek] = useState<string | null>(null);
  const [raceEditor, setRaceEditor] = useState(false);
  const [workoutEditor, setWorkoutEditor] = useState<{ date: string; record?: Workout } | null>(null);
  const [deleteRace, setDeleteRace] = useState(false);
  const [deleteWorkout, setDeleteWorkout] = useState<Workout | null>(null);
  const chosen = chosenWeek && chosenWeek >= first && chosenWeek <= last ? chosenWeek : current;
  const weekDays = Array.from({ length: 7 }, (_, index) => shiftDay(chosen, index));
  const planned = workouts.filter((item) => item.raceId === race?.id && item.date >= chosen && item.date <= weekDays[6]);
  const ids = [...new Set(planned.flatMap((item) => item.activityId && item.type !== 'Descanso' ? [item.activityId] : []))];
  const linked = useRemote<ActivityPage>(ids.length ? `/activities?${new URLSearchParams({ ids: ids.join(',') })}` : null, revision);
  const weekSessions = planned.filter((item) => item.type !== 'Descanso');
  const done = weekSessions.filter((item) => item.state === 'Concluído' || item.state === 'Parcial');
  const actual = linked.data?.items ?? [];
  const plannedDistance = weekSessions.reduce((sum, item) => sum + (item.distance ?? 0), 0);
  const plannedMinutes = weekSessions.reduce((sum, item) => sum + (item.minutes ?? 0), 0);
  const actualDistance = actual.reduce((sum, item) => sum + (item.distance ?? 0), 0);
  const actualMinutes = actual.reduce((sum, item) => sum + item.seconds, 0);
  const longRun = [...planned].filter((item) => item.type === 'Longão').sort((a, b) => (b.distance ?? 0) - (a.distance ?? 0))[0];
  const longDone = longRun ? actual.find((item) => item.id === longRun.activityId) : undefined;
  const enableAdd = Boolean(race && !race.completed);
  return <><Link className="back-link" to="/provas"><ArrowLeft size={16} /> Todas as provas</Link>
    {race ? <>
      <PageTitle title={race.name} subtitle={`${displayDay(race.date, { dateStyle: 'long' })}${race.city ? ` · ${race.city}` : ''}`} action={<div className="group">
        <button className="button" onClick={() => setRaceEditor(true)}><Edit3 size={16} /> Editar prova</button>
        <button className="icon-button" onClick={() => setDeleteRace(true)} aria-label="Excluir prova"><Trash2 size={17} /></button>
      </div>} />
      <div className="race-detail-grid">
        <div className="panel padded race-target"><span className="icon-tile violet"><Flag size={21} /></span><span>{race.completed ? 'Prova concluída' : race.date < today ? 'Prova encerrada' : 'Contagem regressiva'}</span><strong>{race.completed ? race.finishSeconds ? duration(race.finishSeconds) : 'Concluída' : race.date < today ? 'Encerrada' : `${daysBetween(today, race.date)} dias`}</strong><small>Meia maratona · 21,0975 km</small></div>
        <div className="panel padded race-target"><span className="icon-tile green"><Target size={21} /></span><span>Meta de prova</span><strong>{race.targetMinutes ? duration(race.targetMinutes * 60) : '—'}</strong><small>{race.targetMinutes ? `${pace(race.targetMinutes * 60, halfMarathon)} /km de ritmo médio` : 'Tempo-alvo opcional'}</small>{race.activityId && <Link className="text-link" to={`/atividades/${race.activityId}`}>Ver atividade <ArrowRight size={14} /></Link>}</div>
        <div className="panel padded race-target"><span className="icon-tile blue"><CalendarDays size={21} /></span><span>Ciclo de preparação</span><strong>{displayDay(race.start)} – {displayDay(race.date)}</strong><small>{Math.floor(daysBetween(first, last) / 7) + 1} semanas no calendário</small></div>
      </div>
      <section className="panel padded calendar-panel">
        <PanelHead title={`Semana ${Math.floor(daysBetween(first, chosen) / 7) + 1}`} subtitle={`${displayDay(chosen)} – ${displayDay(weekDays[6])}`} action={<div className="group">
          <button className="icon-button" aria-label="Semana anterior" disabled={chosen <= first} onClick={() => setChosenWeek(shiftDay(chosen, -7))}><ChevronLeft size={17} /></button>
          <button className="icon-button" aria-label="Próxima semana" disabled={chosen >= last} onClick={() => setChosenWeek(shiftDay(chosen, 7))}><ChevronRight size={17} /></button>
          {enableAdd && <button className="button primary" onClick={() => setWorkoutEditor({ date: [race.start, chosen, race.date].sort()[1] })}><Plus size={16} /> Planejar treino</button>}
        </div>} />
        <div className="weekly-totals">
          <div><span>Sessões feitas / planejadas</span><strong>{done.length} / {weekSessions.length}</strong></div>
          <div><span>Distância feita / planejada</span><strong>{number(actualDistance / 1000, 1)} / {number(plannedDistance, 1)} km</strong></div>
          <div><span>Tempo feito / planejado</span><strong>{duration(actualMinutes)} / {duration(plannedMinutes * 60)}</strong></div>
          <div><span>Longão feito / planejado</span><strong>{longDone?.distance == null ? '—' : `${number(longDone.distance / 1000, 1)} km`} / {longRun?.distance == null ? '—' : `${number(longRun.distance, 1)} km`}</strong></div>
        </div>
        {linked.error && <p className="muted-note">Não foi possível carregar as atividades vinculadas.</p>}
        <div className="week-calendar">{weekDays.map((day) => {
          const sessions = planned.filter((item) => item.date === day);
          const inRange = day >= race.start && day <= race.date;
          return <section className={`calendar-day ${day === today ? 'is-today' : ''}`} key={day}>
            <header><div><small>{displayDay(day, { weekday: 'short' })}</small><strong>{day.slice(-2)}</strong></div>
              {enableAdd && inRange && <button className="icon-button bare" aria-label={`Planejar em ${displayDay(day)}`} onClick={() => setWorkoutEditor({ date: day })}><Plus size={15} /></button>}</header>
            {sessions.length ? sessions.map((item) => <div className="calendar-event" key={item.id}>
              <button className="event-action" onClick={() => setWorkoutEditor({ date: day, record: item })}><strong>{item.label || item.type}</strong><span>{item.distance != null ? `${number(item.distance, 1)} km` : item.minutes ? `${item.minutes} min` : item.type === 'Descanso' ? 'Descanso' : 'Sem meta'}</span><small>{item.state}</small></button>
              <button className="icon-button bare" aria-label={`Excluir ${item.label || item.type}`} onClick={() => setDeleteWorkout(item)}><Trash2 size={12} /></button>
            </div>) : <span className="calendar-empty">{inRange ? 'Sem treino' : 'Fora do ciclo'}</span>}
          </section>;
        })}</div>
      </section>
      {raceEditor && <RaceEditor record={race} onClose={() => setRaceEditor(false)} />}
      {workoutEditor && <WorkoutEditor race={race} {...workoutEditor} onClose={() => setWorkoutEditor(null)} />}
      {deleteWorkout && <ConfirmDelete title="Excluir treino planejado?" description="O treino sairá do calendário. A atividade Garmin vinculada continuará no histórico." onClose={() => setDeleteWorkout(null)} remove={async () => { await remove('workouts', deleteWorkout.id); notify('Treino excluído.'); }} />}
      {deleteRace && <ConfirmDelete title="Excluir prova?" description="A prova e seu calendário de preparação serão excluídos." onClose={() => setDeleteRace(false)} remove={async () => { await remove('races', race.id); notify('Prova excluída.'); navigate('/provas'); }} />}
    </> : <Empty title="Prova indisponível" action={<Link className="button" to="/provas">Ver provas</Link>} />}
  </>;
}

function ActivityPicker({ date, value, change, sport }: { date: string; value: string; change: (value: string) => void; sport?: string }) {
  const { revision } = useApp();
  const [search, setSearch] = useState('');
  const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const params = new URLSearchParams({ limit: '25', ...(sport ? { sport } : {}), ...(search.trim() ? { q: search } : hasDate ? { from: shiftDay(date, -2), to: shiftDay(date, 2) } : {}) });
  const { data, loading } = useRemote<ActivityPage>(`/activities?${params}`, revision);
  const current = useRemote<ActivityPage>(value ? `/activities?${new URLSearchParams({ ids: value })}` : null, revision);
  const options = current.data?.items.length && !data?.items.some((item) => item.id === value) ? [...current.data.items, ...(data?.items ?? [])] : data?.items ?? [];
  return <div className="field full activity-picker"><label className="field">Buscar atividade pelo nome<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Atividades próximas à data, ou busque por nome" /></label>
    <label className="field">Atividade vinculada<select value={value} onChange={(event) => change(event.target.value)}><option value="">{loading ? 'Carregando…' : 'Nenhuma atividade vinculada'}</option>{value && !options.some((item) => item.id === value) && <option value={value}>Atividade atual</option>}{options.map((item) => <option value={item.id} key={item.id}>{displayDay(item.date)} · {item.title} · {sports[item.sport]}</option>)}</select></label></div>;
}

function RaceEditor({ record, onClose, onSaved }: RaceEdit & { onClose: () => void; onSaved?: (race: Race) => void }) {
  const { save, notify } = useApp();
  const today = localDay();
  const [date, setDate] = useState(record?.date ?? shiftDay(today, 84));
  const [activityId, setActivity] = useState(record?.activityId ?? '');
  const [completed, setCompleted] = useState(record?.completed ?? false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const parse = (key: string) => parseDecimal(String(fields.get(key) ?? ''));
    const finish = parse('result');
    const check = raceSchema.safeParse({ id: record?.id ?? crypto.randomUUID(), name: fields.get('name'), city: fields.get('city'), start: fields.get('start'), date,
      targetMinutes: parse('target'), finishSeconds: finish != null ? Math.round(finish * 60) : undefined, activityId: activityId || undefined, completed });
    if (!check.success) { setError('Revise nome, datas e tempos. O início deve ser anterior ou igual à data da prova.'); return; }
    setPending(true);
    try { await save('races', check.data); notify('Prova salva.'); onClose(); onSaved?.(check.data); } catch (err) { setError((err as Error).message); setPending(false); }
  }
  return <Dialog title={record ? 'Editar prova' : 'Cadastrar meia maratona'} subtitle="Defina a data da prova e o início da sua preparação." onClose={onClose}>
    <form onSubmit={submit}><div className="form-grid">
      <label className="field full">Nome da prova<input name="name" defaultValue={record?.name} required maxLength={100} /></label>
      <label className="field full">Cidade ou local<input name="city" defaultValue={record?.city} maxLength={80} placeholder="Opcional" /></label>
      <label className="field">Início do ciclo<input name="start" type="date" defaultValue={record?.start ?? today} max={date} required /></label>
      <label className="field">Data da prova<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label>
      <label className="field">Tempo-alvo em minutos<input name="target" inputMode="decimal" defaultValue={record?.targetMinutes} placeholder="Ex. 105" /></label>
      <label className="field">Tempo oficial em minutos<input name="result" inputMode="decimal" defaultValue={record?.finishSeconds ? String(Math.round(record.finishSeconds / 60 * 100) / 100) : ''} placeholder="Opcional" /></label>
      <label className="check-field full"><input type="checkbox" checked={completed} onChange={(event) => setCompleted(event.target.checked)} /> Marcar como concluída</label>
      {(record || completed) && <ActivityPicker date={date} value={activityId} change={setActivity} sport="run" />}
    </div>{error && <p className="form-error" role="alert">{error}</p>}
    <footer className="dialog-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button type="submit" className="button primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar prova'}</button></footer></form>
  </Dialog>;
}

function WorkoutEditor({ race, date: initialDate, record, onClose }: { race: Race; date: string; record?: Workout; onClose: () => void }) {
  const { save, notify } = useApp();
  const [date, setDate] = useState(initialDate);
  const [activityId, setActivity] = useState(record?.activityId ?? '');
  const [type, setType] = useState<Workout['type']>(record?.type ?? 'Corrida leve');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const entry = workoutSchema.safeParse({ id: record?.id ?? crypto.randomUUID(), raceId: race.id, type, date, label: form.get('label'),
      distance: parseDecimal(String(form.get('distance'))), minutes: parseDecimal(String(form.get('minutes'))), target: form.get('target'), notes: form.get('notes'),
      effort: parseDecimal(String(form.get('effort'))), state: form.get('state'), activityId: type === 'Descanso' ? undefined : activityId || undefined });
    if (!entry.success || date < race.start || date > race.date) { setError('Revise a data do treino, as metas e o esforço informado.'); return; }
    setPending(true);
    try { await save('workouts', entry.data); notify('Treino salvo.'); onClose(); } catch (err) { setError((err as Error).message); setPending(false); }
  }
  return <Dialog title={record ? 'Editar treino' : 'Planejar treino'} subtitle={race.name} onClose={onClose}><form onSubmit={submit}>
    <div className="form-grid">
      <label className="field">Data<input type="date" required min={race.start} max={race.date} value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label className="field">Tipo<select value={type} onChange={(event) => setType(event.target.value as Workout['type'])}>{workoutTypes.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="field full">Nome<input name="label" defaultValue={record?.label} maxLength={100} placeholder="Opcional" /></label>
      <label className="field">Distância planejada (km)<input name="distance" inputMode="decimal" defaultValue={record?.distance} /></label>
      <label className="field">Duração planejada (min)<input name="minutes" inputMode="decimal" defaultValue={record?.minutes} /></label>
      <label className="field full">Ritmo ou esforço alvo<input name="target" defaultValue={record?.target} maxLength={100} placeholder="Ex. 5:30 /km" /></label>
      <label className="field">Situação<select name="state" defaultValue={record?.state}>{['Planejado', 'Concluído', 'Parcial', 'Adiado', 'Ignorado'].map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="field">Esforço percebido (1–10)<input name="effort" type="number" min={1} max={10} defaultValue={record?.effort} /></label>
      <label className="field full">Observações<textarea name="notes" rows={2} maxLength={1500} defaultValue={record?.notes} /></label>
      {type !== 'Descanso' && <ActivityPicker date={date} value={activityId} change={setActivity} sport={type === 'Força' ? 'strength' : type === 'Personalizado' ? undefined : 'run'} />}
    </div>{error && <p className="form-error" role="alert">{error}</p>}
    <footer className="dialog-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button type="submit" className="button primary" disabled={pending}>{pending ? 'Salvando…' : 'Salvar treino'}</button></footer>
  </form></Dialog>;
}
