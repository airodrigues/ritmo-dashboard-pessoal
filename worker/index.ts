import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { z, type ZodType } from 'zod';
import { localDay, shiftDay } from '../shared/dates';
import { demoActivities, demoWeather } from '../shared/demo';
import { daySchema, fitdaysBatchSize, measurementSchema, placeSchema, raceSchema, saoPaulo, sports, workoutSchema, type Activity, type Place, type Sport, type Status } from '../shared/model';
import { bodies, demoSummary, liveSummary, saveActivity, unpack } from './database';
import { garminStatus, syncGarmin, type GarminEnv } from './garmin';
import { forecast, geocode } from './weather';
import { allowsAuth, auth, checkSession, isAuthPath, sessionCookie, type AuthEnv } from './auth';

interface Env extends GarminEnv, AuthEnv { DATA_MODE?: string }
type App = { Bindings: Env };
type ApiContext = Context<App>;
const app = new Hono<App>().basePath('/api');
const rangeSchema = z.enum(['7', '30', '90', '365', 'all']);
const sportSchema = z.enum(Object.keys(sports) as [Sport, ...Sport[]]);
const idSchema = z.string().max(100).regex(/^[\w:-]+$/);
const placeSetting = z.object({ place: placeSchema, window: z.union([z.literal(1), z.literal(2)]) });
const importSchema = z.array(z.object({
  id: idSchema, title: z.string().trim().min(1).max(180), sport: sportSchema, date: daySchema,
  start: z.iso.datetime(), seconds: z.number().int().min(0).max(5_000_000),
  distance: z.number().min(0).max(10_000_000).nullable(), heartRate: z.number().min(0).max(300).nullable(),
  elevation: z.number().min(0).max(500_000).nullable(),
})).max(10);

class BadRequest extends Error {}
async function input<T>(c: ApiContext, schema: ZodType<T>): Promise<T> {
  const body = await c.req.text();
  if (body.length > 48_000) throw new BadRequest('O lote excede o tamanho permitido.');
  const value = schema.safeParse(JSON.parse(body));
  if (!value.success) throw new BadRequest(value.error.issues[0]?.message ?? 'Dados inválidos.');
  return value.data;
}

const mode = (env: Env) => env.DATA_MODE === 'live' ? 'live' : 'demo';

app.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  const requestUrl = new URL(c.req.url);
  if (!allowsAuth(requestUrl)) return c.json({ error: 'Abra o Ritmo por HTTPS.' }, 403);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.req.header('Origin') !== requestUrl.origin) return c.json({ error: 'Origem inválida.' }, 403);
  if (!isAuthPath(c.req.path) && !await checkSession(c.env, requestUrl, getCookie(c, sessionCookie(requestUrl)))) return c.json({ error: 'Entre com sua senha.' }, 401);
  return next();
});

app.onError((error, c) => {
  if (error instanceof BadRequest || error instanceof SyntaxError) return c.json({ error: error instanceof BadRequest ? error.message : 'Dados inválidos.' }, 400);
  if (error.message.includes('UNIQUE constraint failed: measurements')) return c.json({ error: 'Já existe uma medição daquela balança no mesmo horário.' }, 409);
  return c.json({ error: 'O serviço está temporariamente indisponível.' }, 503);
});
app.notFound((c) => c.json({ error: 'Rota não encontrada.' }, 404));
app.route('/auth', auth);

app.get('/status', async (c) => {
  if (mode(c.env) === 'live') return c.json(await garminStatus(c.env));
  const data = demoActivities();
  return c.json<Status>({ mode: 'demo', garmin: false, state: 'Ambiente de demonstração', lastAttempt: null, lastSuccess: null,
    oldest: data.at(-1)?.date ?? null, latest: data[0].date, historyThrough: null, rowsToday: 0, activities: data.length });
});

app.get('/summary', async (c) => {
  const range = rangeSchema.safeParse(c.req.query('range')).data ?? '30';
  const sport = sportSchema.safeParse(c.req.query('sport')).data;
  const today = localDay(new Date(), c.env.APP_TIMEZONE);
  return c.json(mode(c.env) === 'demo' ? demoSummary(range, sport, today) : await liveSummary(c.env.DB, range, sport, today));
});

app.get('/activities', async (c) => {
  const linked = c.req.query('ids');
  if (linked) {
    const ids = [...new Set(linked.split(','))].slice(0, 50).filter((id) => idSchema.safeParse(id).success);
    const items = !ids.length ? [] : mode(c.env) === 'demo' ? demoActivities().filter((item) => ids.includes(item.id))
      : await bodies<Activity>(c.env.DB.prepare(`SELECT body FROM activities WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids));
    return c.json({ items, next: null });
  }
  const start = daySchema.safeParse(c.req.query('from')).data ?? '1900-01-01';
  const end = daySchema.safeParse(c.req.query('to')).data ?? localDay(new Date(), c.env.APP_TIMEZONE);
  const sport = sportSchema.safeParse(c.req.query('sport')).data;
  const search = (c.req.query('q') ?? '').trim().slice(0, 100);
  const offset = Math.min(Math.max(Math.trunc(Number(c.req.query('offset')) || 0), 0), 1_000_000);
  const limit = Math.min(Math.max(Math.trunc(Number(c.req.query('limit')) || 12), 1), 50);
  let page: Activity[];
  if (mode(c.env) === 'demo') {
    page = demoActivities().filter((item) => item.date >= start && item.date <= end && (!sport || item.sport === sport) && item.title.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))).slice(offset, offset + limit + 1);
  } else {
    const args: (string | number)[] = [start, end];
    let sql = 'SELECT body FROM activities WHERE date BETWEEN ? AND ?';
    if (sport) { sql += ' AND sport=?'; args.push(sport); }
    if (search) { sql += " AND instr(lower(json_extract(body, '$.title')), lower(?)) > 0"; args.push(search); }
    sql += ' ORDER BY date DESC, started_at DESC, id LIMIT ? OFFSET ?';
    page = await bodies<Activity>(c.env.DB.prepare(sql).bind(...args, limit + 1, offset));
  }
  return c.json({ items: page.slice(0, limit), next: page.length > limit ? offset + limit : null });
});

app.get('/activities/:id', async (c) => {
  const id = idSchema.safeParse(c.req.param('id')).data;
  if (!id) return c.json({ error: 'Atividade inválida.' }, 400);
  const item = mode(c.env) === 'demo' ? demoActivities().find((data) => data.id === id)
    : (await bodies<Activity>(c.env.DB.prepare('SELECT body FROM activities WHERE id=? OR id=(SELECT local_id FROM activity_aliases WHERE garmin_id=?)').bind(id, id)))[0];
  return item ? c.json(item) : c.json({ error: 'Atividade não encontrada.' }, 404);
});

app.post('/activities/import', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ error: 'A importação de dados pessoais requer o modo real.' }, 409);
  const rows = await input(c, importSchema);
  const db = c.env.DB;
  const existing = rows.length ? await db.batch<{ id: string }>(rows.map((row) => db.prepare(`SELECT id FROM activities
     WHERE id=? OR (date=? AND sport=? AND ABS(seconds - ?) <= 2 AND ABS(unixepoch(started_at) - unixepoch(?)) <= 59
       AND (distance IS NULL OR ? IS NULL OR ABS(distance - ?) <= 35))`)
    .bind(row.id, row.date, row.sport, row.seconds, row.start, row.distance, row.distance))) : [];
  const seen = new Set<string>();
  const candidates = rows.filter((row, index) => {
    const signature = `${row.start}|${row.sport}|${row.seconds}|${row.distance ?? ''}`;
    if (existing[index].results.length || seen.has(row.id) || seen.has(signature)) return false;
    seen.add(row.id); seen.add(signature);
    return true;
  });
  const results = candidates.length ? await db.batch(candidates.map((row) => saveActivity(db, { ...row, source: 'csv' }))) : [];
  const imported = results.filter((result) => result.meta.changes > 0).length;
  return c.json({ imported, skipped: rows.length - imported, needsReview: existing.filter((result) => result.results.length > 1).length });
});

app.post('/sync', async (c) => {
  if (mode(c.env) === 'demo') return c.json({ state: 'Demonstração: nenhuma consulta à Garmin foi feita.', ran: false });
  return c.json(await syncGarmin(c.env, true));
});

app.get('/measurements', async (c) => {
  if (mode(c.env) !== 'live') return c.json([]);
  const limit = Math.max(1, Math.min(100, Math.trunc(Number(c.req.query('limit')) || 100)));
  const offset = Math.max(0, Math.trunc(Number(c.req.query('offset')) || 0));
  const { results } = await c.env.DB.prepare('SELECT body FROM measurements ORDER BY date DESC, time DESC, id LIMIT ? OFFSET ?').bind(limit, offset).all<{ body: string }>();
  return c.body(`[${results.map((row) => row.body).join(',')}]`, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
});
app.post('/measurements/import/fitdays', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ error: 'Ative o modo real para guardar suas medições no banco.' }, 409);
  const schema = z.array(measurementSchema.refine((item) => item.source === 'Fitdays' && item.fitdays, 'Medição Fitdays inválida.')).min(1).max(fitdaysBatchSize);
  const rows = await input(c, schema);
  const db = c.env.DB;
  const writes = await db.batch(rows.map((item) => db.prepare(`INSERT INTO measurements (id,date,time,source,body) VALUES (?,?,?,?,?)
    ON CONFLICT(source,date,time) DO UPDATE SET body=json_set(measurements.body,
      '$.values', json_patch(json_extract(excluded.body, '$.values'), json_extract(measurements.body, '$.values')),
      '$.fitdays', json_extract(excluded.body, '$.fitdays'))
    WHERE json_type(measurements.body, '$.fitdays') IS NULL`)
    .bind(item.id, item.date, item.time, item.source, JSON.stringify(item))));
  const skipped = rows.filter((_, index) => !writes[index].meta.changes);
  const checks = skipped.length ? await db.batch<{ conflict: number }>(skipped.map((item) => db.prepare(`SELECT
    json_extract(body, '$.fitdays.raw') IS NOT json(?) AS conflict FROM measurements
    WHERE source='Fitdays' AND date=? AND time=?`).bind(JSON.stringify(item.fitdays!.raw), item.date, item.time))) : [];
  const conflicts = checks.filter((check) => check.results[0]?.conflict !== 0).length;
  return c.json({ saved: rows.length - skipped.length, duplicates: skipped.length - conflicts, conflicts });
});
app.put('/measurements', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ error: 'Ambiente de demonstração.' }, 409);
  const item = await input(c, measurementSchema);
  await c.env.DB.prepare(`INSERT INTO measurements (id,date,time,source,body) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET date=excluded.date, time=excluded.time, source=excluded.source, body=excluded.body`).bind(item.id, item.date, item.time, item.source, JSON.stringify(item)).run();
  return c.json(item);
});
app.get('/races', async (c) => c.json(mode(c.env) === 'live' ? await bodies(c.env.DB.prepare('SELECT body FROM races ORDER BY date')) : []));
app.put('/races', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ error: 'Ambiente de demonstração.' }, 409);
  const race = await input(c, raceSchema);
  if (race.activityId && !await c.env.DB.prepare('SELECT 1 FROM activities WHERE id=?').bind(race.activityId).first()) throw new BadRequest('Atividade da prova não encontrada.');
  const bounds = await c.env.DB.prepare('SELECT MIN(date) AS earliest, MAX(date) AS latest FROM workouts WHERE race_id=?').bind(race.id).first<{ earliest: string | null; latest: string | null }>();
  if (bounds?.earliest && (bounds.earliest < race.start || bounds.latest! > race.date)) throw new BadRequest('As novas datas deixariam treinos planejados fora do ciclo.');
  await c.env.DB.prepare('INSERT INTO races VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET date=excluded.date, body=excluded.body').bind(race.id, race.date, JSON.stringify(race)).run();
  return c.json(race);
});
app.get('/workouts', async (c) => c.json(mode(c.env) === 'live' ? await bodies(c.env.DB.prepare('SELECT body FROM workouts ORDER BY date')) : []));
app.put('/workouts', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ error: 'Ambiente de demonstração.' }, 409);
  const item = await input(c, workoutSchema);
  const race = await c.env.DB.prepare('SELECT body FROM races WHERE id=?').bind(item.raceId).first<string>('body');
  if (!race) throw new BadRequest('Prova não encontrada.');
  const bounds = raceSchema.parse(JSON.parse(race));
  if (item.date < bounds.start || item.date > bounds.date) throw new BadRequest('Escolha uma data dentro do ciclo.');
  if (item.activityId && !await c.env.DB.prepare('SELECT 1 FROM activities WHERE id=?').bind(item.activityId).first()) throw new BadRequest('Atividade vinculada não encontrada.');
  await c.env.DB.prepare('INSERT INTO workouts VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET race_id=excluded.race_id, date=excluded.date, body=excluded.body').bind(item.id, item.raceId, item.date, JSON.stringify(item)).run();
  return c.json(item);
});

for (const table of ['measurements', 'races', 'workouts'] as const) {
  app.delete(`/${table}/:id`, async (c) => {
    if (mode(c.env) !== 'live') return c.json({ error: 'Ambiente de demonstração.' }, 409);
    const id = idSchema.safeParse(c.req.param('id')).data;
    if (!id) throw new BadRequest('Identificador inválido.');
    await c.env.DB.prepare(`DELETE FROM ${table} WHERE id=?`).bind(id).run();
    return c.json({ ok: true });
  });
}

const defaultWeather = { place: saoPaulo, window: 2 as const };
async function weatherSetting(db: D1Database) {
  const saved = await db.prepare("SELECT body FROM preferences WHERE key='weather'").first<string>('body');
  return saved ? placeSetting.safeParse(JSON.parse(saved)).data ?? defaultWeather : defaultWeather;
}
app.get('/settings/weather', async (c) => c.json(await weatherSetting(c.env.DB)));
app.put('/settings/weather', async (c) => {
  const data = await input(c, placeSetting);
  if (mode(c.env) === 'live') await c.env.DB.prepare("INSERT INTO preferences VALUES ('weather', ?) ON CONFLICT(key) DO UPDATE SET body=excluded.body").bind(JSON.stringify(data)).run();
  return c.json(data);
});
app.get('/weather', async (c) => {
  try {
    const setting = await weatherSetting(c.env.DB);
    const given = c.req.query('place');
    const place: Place = given ? placeSchema.parse(JSON.parse(given)) : setting.place;
    const window = c.req.query('window') === '1' ? 1 : c.req.query('window') === '2' ? 2 : setting.window;
    return c.json(await forecast(c.env.DB, place, window));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) throw new BadRequest('Localização inválida.');
    if (mode(c.env) === 'demo' && !c.req.query('place')) return c.json(demoWeather());
    return c.json({ error: 'A previsão está indisponível no momento.' }, 503);
  }
});
app.get('/weather/search', async (c) => {
  const q = c.req.query('q')?.trim().slice(0, 80);
  return c.json(q && q.length >= 2 ? await geocode(q) : []);
});

app.get('/export/wellness', async (c) => {
  if (mode(c.env) !== 'live') return c.json({ items: [], next: null });
  const to = daySchema.safeParse(c.req.query('to')).data ?? localDay(new Date(), c.env.APP_TIMEZONE);
  const from = shiftDay(to, -29);
  const earliest = await c.env.DB.prepare('SELECT date FROM wellness ORDER BY date LIMIT 1').first<string>('date');
  const values = await c.env.DB.prepare('SELECT source, body FROM wellness WHERE date BETWEEN ? AND ? ORDER BY date DESC').bind(from, to).all<{ source: string; body: string }>();
  const items = values.results.map((row) => ({ origin: row.source, ...unpack<Record<string, unknown>>([row])[0] }));
  return c.json({ items, next: earliest && earliest < from ? shiftDay(from, -1) : null });
});

export default {
  fetch: app.fetch,
  scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext) {
    if (mode(env) === 'live' && env.GARMIN_PERSONAL_API_KEY) context.waitUntil(syncGarmin(env));
  },
};
