import { decodeJwt } from 'jose';
import { dayMs, localDay, shiftDay } from '../shared/dates';
import { daySchema, type Activity, type Sport, type Wellness } from '../shared/model';
import { saveActivity } from './database';

const base = 'https://personal.connectapi.garmin.com';
const tokenPath = '/personalapitoken-service/personal-api/personal-api-key/token';
const jobSources = ['activities', 'vitals', 'sleep', 'hrv', 'vo2'] as const;
type Source = typeof jobSources[number];
type Row = Record<string, unknown>;
type Task = { to: string; offset: number; from?: string; checkedAt?: number; done?: boolean };
type Progress = { cycle?: number; oldest?: string; rowsToday?: number; budgetDay?: string; interruptions?: number; jobs?: Record<string, Task> };
type SyncRow = { lock_id: string | null; lock_until: number; last_attempt: string | null; last_success: string | null; blocked_until: number; state: string; body: string };

export type GarminEnv = {
  DB: D1Database; GARMIN_PERSONAL_API_KEY?: string; GARMIN_HISTORY_FROM?: string;
  APP_TIMEZONE?: string; SYNC_DAILY_WRITE_BUDGET?: string;
};

class ProviderError extends Error {
  constructor(message: string, readonly retryAt: number) { super(message); }
}

let tokenCache: { key: string; token: string; expires: number } | undefined;
const row = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const list = (value: unknown): Row[] => Array.isArray(value) ? value.map(row) : [];
const real = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const text = (value: unknown): string => typeof value === 'string' ? value : '';

function failure(response: Response, token = false): never {
  if (response.status === 429) {
    const after = response.headers.get('Retry-After') ?? '';
    const wait = /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    throw new ProviderError('Limite da Garmin. A sincronização será retomada automaticamente.', Date.now() + Math.max(Number.isFinite(wait) ? wait : 0, 30 * 60_000));
  }
  if (response.status === 401 || response.status === 403 || token && response.status === 400) {
    throw new ProviderError('A Garmin recusou a autenticação. Verifique o secret e a validade da sua chave.', Date.now() + 6 * 3600_000);
  }
  const stage = token ? 'ao emitir o token' : 'ao consultar os dados';
  throw new ProviderError(`A Garmin retornou HTTP ${response.status} ${stage}.`, Date.now() + 30 * 60_000);
}

async function issueToken(key: string, renew = false) {
  if (!renew && tokenCache?.key === key && tokenCache.expires > Date.now()) return tokenCache.token;
  const response = await fetch(`${base}${tokenPath}`, {
    method: 'POST', headers: { Authorization: `ApiKey ${key}`, Accept: '*/*' }, signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) failure(response, true);
  const token = (await response.text()).trim();
  const now = Date.now();
  let expiration: number | undefined;
  try {
    // Read the expiration for caching. Garmin validates the signature on API requests.
    expiration = decodeJwt(token).exp;
  } catch {
    throw new ProviderError('A Garmin retornou um token em formato inesperado.', now + 3600_000);
  }
  if (typeof expiration !== 'number' || !Number.isFinite(expiration) || expiration * 1000 <= now) {
    throw new ProviderError('A Garmin retornou um token expirado ou sem validade.', now + 3600_000);
  }
  tokenCache = { key, token, expires: expiration * 1000 - 60_000 };
  return token;
}

async function getJson(key: string, path: string): Promise<unknown> {
  const get = (token: string) => fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  let response = await get(await issueToken(key));
  if (response.status === 401) response = await get(await issueToken(key, true));
  if (!response.ok) failure(response);
  return response.status === 204 ? null : response.json();
}

export function sportKey(key: string): Sport {
  const normalized = key.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  if (/cycl|bike|cicl|biking|pedal/.test(normalized)) return 'bike';
  if (/running|run|corrida/.test(normalized)) return 'run';
  if (/walk|hik|caminhada|trilha/.test(normalized)) return 'walk';
  if (/strength|forca|muscula/.test(normalized)) return 'strength';
  if (/swim|natac/.test(normalized)) return 'swim';
  if (/cardio|hiit/.test(normalized)) return 'cardio';
  return 'other';
}

export function normalizeActivity(input: Row): Activity | null {
  const id = input.activityId;
  const date = text(input.startTimeLocal).slice(0, 10);
  const startRaw = text(input.startTimeGMT).replace(' ', 'T');
  const seconds = real(input.duration ?? input.elapsedDuration);
  const start = new Date(startRaw && (/Z$|[+-]\d{2}:?\d{2}$/.test(startRaw) ? startRaw : `${startRaw}Z`));
  if (!((typeof id === 'number' && Number.isSafeInteger(id)) || typeof id === 'string' && /^\d+$/.test(id)) || !daySchema.safeParse(date).success || seconds === null || !Number.isFinite(start.getTime())) return null;
  return { id: `garmin:${id}`, title: text(input.activityName).slice(0, 180) || 'Atividade Garmin', sport: sportKey(text(row(input.activityType).typeKey)), date,
    start: start.toISOString(), distance: real(input.distance), seconds: Math.round(seconds), heartRate: real(input.averageHR),
    elevation: real(input.elevationGain), source: 'garmin', trainingLoad: real(input.activityTrainingLoad),
    zones: Array.from({ length: 5 }, (_, index) => real(input[`hrTimeInZone_${index + 1}`])),
  };
}

function wellness(source: Exclude<Source, 'activities'>, payload: unknown): Wellness[] {
  let data = list(payload);
  if (source === 'vitals') data = list(row(payload).data);
  if (source === 'hrv') data = list(row(payload).hrvSummaries);
  if (source === 'vo2') data = data.map((value) => row(value.generic));
  return data.flatMap((value) => {
    const date = text(value.calendarDate);
    if (!daySchema.safeParse(date).success) return [];
    return [
      { date, battery: real(row(value.bodyBattery).latestValue ?? row(value.bodyBattery).endOfDayValue), resting: real(row(value.heartRate).restingValue),
        hrv: real(value.lastNightAvg), sleepSeconds: real(value.sleepTimeSeconds), sleepScore: real(row(row(value.sleepScores).overall).value),
        vo2: real(value.vo2MaxPreciseValue ?? value.vo2MaxValue) },
    ];
  });
}

function activityPath(search: Record<string, string | number>) {
  return `/activitylist-service/activities/search/activities?${new URLSearchParams(Object.entries(search).map(([key, value]) => [key, String(value)]))}`;
}

function wellnessPath(source: Exclude<Source, 'activities'>, from: string, to: string) {
  return {
    vitals: `/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`,
    sleep: `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`,
    hrv: `/hrv-service/hrv/daily/${from}/${to}`,
    vo2: `/metrics-service/metrics/maxmet/daily/${from}/${to}`,
  }[source];
}

function expectedList(value: unknown, nested?: string) {
  const data = nested ? row(value)[nested] : value;
  if (data !== null && !Array.isArray(data)) throw new Error('Formato de resposta inesperado da Garmin');
}

export async function syncGarmin(env: GarminEnv, manual = false) {
  const { DB: db, GARMIN_PERSONAL_API_KEY: key } = env;
  if (!key) return { state: 'Configure a chave pessoal da Garmin.', ran: false };
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const today = localDay(new Date(now), env.APP_TIMEZONE);
  const id = crypto.randomUUID();
  const locked = await db.prepare(`UPDATE sync_state SET lock_id=?, lock_until=?, last_attempt=?,
    body=CASE WHEN lock_id IS NOT NULL THEN json_set(body, '$.interruptions', COALESCE(json_extract(body, '$.interruptions'),0)+1) ELSE body END
    WHERE id=1 AND lock_until <= ? AND blocked_until <= ? RETURNING *`).bind(id, now + 120_000, iso, now, now).first<SyncRow>();
  if (!locked) return { state: 'Sincronização em andamento ou pausada.', ran: false };
  const progress = JSON.parse(locked.body) as Progress;
  const divisor = 2 ** Math.min(progress.interruptions ?? 0, 4);
  const pageSize = Math.max(1, Math.floor(20 / divisor));
  const rangeDays = Math.max(1, Math.floor(7 / divisor));
  const utcDay = iso.slice(0, 10);
  const budget = Math.min(Math.max(Number(env.SYNC_DAILY_WRITE_BUDGET) || 1500, 100), 20_000);
  const jobs = progress.jobs ??= {};
  if (progress.budgetDay !== utcDay) { progress.budgetDay = utcDay; progress.rowsToday = 0; }
  const unlock = (state: string, blocked = 0, checkpoint?: Progress) => db.prepare('UPDATE sync_state SET lock_until=0, lock_id=NULL, state=?, blocked_until=?, body=COALESCE(?, body) WHERE id=1 AND lock_id=?').bind(state, blocked, checkpoint ? JSON.stringify(checkpoint) : null, id).run();

  if ((progress.rowsToday ?? 0) + 100 >= budget) {
    const state = 'Orçamento diário de sincronização alcançado.';
    await unlock(state, Date.parse(`${utcDay}T00:00:00Z`) + dayMs);
    return { state, ran: false };
  }

  try {
    const cycle = progress.cycle ?? 0;
    // Alternate current data with historical work. Manual refresh favors current activities.
    const order = ['recent:activities', 'history:activities', 'recent:vitals', 'history:vitals', 'recent:sleep', 'history:sleep', 'recent:hrv', 'history:hrv', 'recent:vo2', 'history:vo2'];
    const rotated = [...order.slice(cycle), ...order.slice(0, cycle)];
    const eligible = (job: string) => job.startsWith('history') ? !jobs[job]?.done : !jobs[job]?.checkedAt || (jobs[job].checkedAt ?? 0) < now - (job.endsWith('activities') ? 3600_000 : 4 * 3600_000);
    const picked = manual ? order[0] : rotated.find(eligible);
    if (!picked) { await unlock('Histórico atualizado'); return { state: 'Histórico atualizado', ran: false }; }
    if (!manual) progress.cycle = (order.indexOf(picked) + 1) % order.length;
    const [lane, source] = picked.split(':') as ['recent' | 'history', Source];
    if (!jobSources.includes(source)) throw new Error('Fonte de sincronização inválida');
    const previous = jobs[picked];
    const history = lane === 'history';
    let task = !previous || !history && previous.checkedAt ? { to: history ? shiftDay(today, source === 'activities' ? -30 : -rangeDays) : today, offset: 0 } as Task : { ...previous };
    const writes: D1PreparedStatement[] = [];

    if (picked === 'history:activities' && !progress.oldest) {
      const payload = await getJson(key, activityPath({ limit: 1, start: 0, sortBy: 'startLocal', sortOrder: 'asc' }));
      expectedList(payload);
      const first = list(payload)[0];
      const earliest = first ? text(first.startTimeLocal).slice(0, 10) : today;
      if (!daySchema.safeParse(earliest).success) throw new Error('Atividade antiga sem data');
      progress.oldest = earliest;
    } else {
      const configured = daySchema.safeParse(env.GARMIN_HISTORY_FROM);
      const oldest = configured.success ? configured.data : source === 'activities' ? progress.oldest ?? shiftDay(today, -365) : shiftDay(progress.oldest ?? today, -365);
      const floor = history ? oldest : shiftDay(today, source === 'activities' ? -29 : 1 - rangeDays);
      const rangeStart = task.from ?? shiftDay(task.to, source === 'activities' ? -29 : 1 - rangeDays);
      const from = rangeStart < floor ? floor : rangeStart;
      if (from > task.to) task.done = true;
      else if (source === 'activities') {
        const payload = await getJson(key, activityPath({ startDate: from, endDate: task.to, start: task.offset, limit: pageSize, sortBy: 'startLocal', sortOrder: 'desc' }));
        expectedList(payload);
        const records = list(payload).map((record) => {
          const activity = normalizeActivity(record);
          if (!activity) throw new Error('Resumo de atividade incompatível com o contrato esperado');
          return activity;
        });
        const matches = records.length ? await db.batch<{ id: string; kind: string }>(records.map((activity) => db.prepare(`
          SELECT local_id AS id, 'alias' AS kind FROM activity_aliases WHERE garmin_id=?
          UNION ALL SELECT id, 'existing' FROM activities WHERE id=?
          UNION ALL SELECT id, 'csv' FROM activities WHERE source='csv' AND date=? AND sport=? AND ABS(seconds - ?) <= 2
            AND ABS(unixepoch(started_at) - unixepoch(?)) <= 59 AND (distance IS NULL OR ? IS NULL OR ABS(distance - ?) <= 35)`)
          .bind(activity.id, activity.id, activity.date, activity.sport, activity.seconds, activity.start, activity.distance, activity.distance))) : [];
        for (const [index, activity] of records.entries()) {
          const candidates = matches[index].results;
          const existing = candidates.find((candidate) => candidate.kind !== 'csv');
          const csv = candidates.length === 1 && candidates[0].kind === 'csv' ? candidates[0] : undefined;
          // Retain the local ID when pairing a CSV row with its Garmin identity.
          if (csv) {
            writes.push(db.prepare('INSERT OR IGNORE INTO activity_aliases (garmin_id, local_id) SELECT ?,? WHERE EXISTS (SELECT 1 FROM sync_state WHERE lock_id=?)').bind(activity.id, csv.id, id));
          }
          const alias = existing?.id ?? csv?.id;
          writes.push(saveActivity(db, alias ? { ...activity, id: alias } : activity, id));
        }
        task = records.length >= pageSize ? { ...task, from, offset: task.offset + pageSize }
          : history ? { to: shiftDay(from, -1), offset: 0, done: from === floor }
            : { to: today, offset: 0, checkedAt: now };
      } else {
        const payload = await getJson(key, wellnessPath(source, from, task.to));
        if (payload !== null) expectedList(payload, source === 'vitals' ? 'data' : source === 'hrv' ? 'hrvSummaries' : undefined);
        for (const value of wellness(source, payload)) {
          writes.push(db.prepare(`INSERT INTO wellness (source,date,body) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM sync_state WHERE id=1 AND lock_id=?)
            ON CONFLICT(source,date) DO UPDATE SET body=excluded.body WHERE wellness.body != excluded.body`).bind(source, value.date, JSON.stringify(value), id));
        }
        task = history ? { to: shiftDay(from, -1), offset: 0, done: from === floor } : { to: today, offset: 0, checkedAt: now };
      }
    }
    jobs[picked] = task;
    // Reserve a conservative write allowance before committing the checkpoint. D1 indexes also count.
    progress.rowsToday = (progress.rowsToday ?? 0) + writes.length * 5 + 2;
    const state = 'Último lote sincronizado';
    writes.push(db.prepare('UPDATE sync_state SET lock_id=NULL, lock_until=0, last_success=?, state=?, blocked_until=0, body=? WHERE id=1 AND lock_id=?').bind(iso, state, JSON.stringify(progress), id));
    await db.batch(writes);
    return { state, ran: true };
  } catch (error) {
    const limit = error instanceof Error && /quota|exceeded|too many|storage limit|daily row/i.test(error.message);
    const state = error instanceof ProviderError ? error.message : limit ? 'Sincronização pausada pelo limite da base.' : 'O lote falhou. A sincronização pode ser retomada.';
    const retry = error instanceof ProviderError ? error.retryAt : limit ? Date.parse(`${utcDay}T00:00:00Z`) + dayMs : now + 15 * 60_000;
    const checkpoint = JSON.parse(locked.body) as Progress;
    if (!manual && !limit && !(error instanceof ProviderError)) checkpoint.cycle = progress.cycle;
    await unlock(state, retry, checkpoint).catch(() => undefined);
    return { state, ran: false };
  }
}

export async function garminStatus(env: GarminEnv) {
  const results = await env.DB.batch([
    env.DB.prepare('SELECT last_attempt, last_success, state, body FROM sync_state WHERE id=1'),
    env.DB.prepare('SELECT MIN(date) AS oldest, MAX(date) AS latest, COUNT(*) AS total FROM activities'),
  ]);
  const snapshot = results[0].results[0] as Pick<SyncRow, 'body' | 'state' | 'last_attempt' | 'last_success'>;
  const coverage = results[1].results[0] as { oldest: string | null; latest: string | null; total: number };
  const progress = JSON.parse(snapshot?.body ?? '{}') as Progress;
  return { mode: 'live' as const, garmin: Boolean(env.GARMIN_PERSONAL_API_KEY), state: snapshot?.state ?? 'Aguardando primeira sincronização',
    lastAttempt: snapshot?.last_attempt ?? null, lastSuccess: snapshot?.last_success ?? null, oldest: coverage.oldest, latest: coverage.latest,
    historyThrough: progress.jobs?.['history:activities']?.to ? shiftDay(progress.jobs['history:activities'].to, 1) : null,
    rowsToday: progress.budgetDay === new Date().toISOString().slice(0, 10) ? progress.rowsToday ?? 0 : 0, activities: coverage.total };
}
