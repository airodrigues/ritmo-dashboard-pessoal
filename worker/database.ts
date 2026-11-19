import { localDay, monday, shiftDay } from '../shared/dates';
import { demoActivities, demoWellness } from '../shared/demo';
import type { Activity, Range, Sport, Summary, Totals, Wellness } from '../shared/model';

interface Body { body: string }
export const unpack = <T>(rows: Body[]) => rows.map((row) => JSON.parse(row.body) as T);

export async function bodies<T>(query: D1PreparedStatement): Promise<T[]> {
  return unpack<T>((await query.all<Body>()).results);
}

const emptyTotals = (): Totals => ({ count: 0, seconds: 0, distance: 0 });

function aggregate(items: Activity[]): Totals {
  return items.reduce((out, item) => ({ count: out.count + 1, seconds: out.seconds + item.seconds, distance: out.distance + (item.distance ?? 0) }), emptyTotals());
}

export function period(range: Range, today: string, oldest: string | null) {
  const length = range === 'all' ? null : Number(range);
  const from = length ? shiftDay(today, 1 - length) : oldest ?? today;
  return { from, to: today, previousFrom: length ? shiftDay(from, -length) : null, previousTo: shiftDay(from, -1) };
}

function bucket(date: string, range: Range) {
  return (range === '365' || range === 'all') ? `${date.slice(0, 7)}-01` : range === '90' ? monday(date) : date;
}

function seriesWithGaps(sparse: Summary['series'], from: string, to: string, range: Range) {
  const values = new Map(sparse.map((item) => [item.date, item]));
  const first = bucket(from, range);
  const last = bucket(to, range);
  const output: Summary['series'] = [];
  for (let date = first; date <= last;) {
    output.push(values.get(date) ?? { date, count: 0, distance: 0, seconds: 0 });
    if (range === '365' || range === 'all') {
      const next = new Date(`${date}T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      date = next.toISOString().slice(0, 10);
    } else date = shiftDay(date, range === '90' ? 7 : 1);
  }
  return output;
}

export function demoSummary(range: Range, sport?: Sport, today = localDay()): Summary {
  const all = demoActivities(today);
  const earliest = all.at(-1)?.date ?? null;
  const { from, to, previousFrom, previousTo } = period(range, today, earliest);
  const matching = sport ? all.filter((item) => item.sport === sport) : all;
  const current = matching.filter((item) => item.date >= from && item.date <= to);
  const groups = Map.groupBy(current, (item) => bucket(item.date, range));
  return {
    from, to, earliest, totals: aggregate(current),
    previous: previousFrom && earliest && previousFrom >= earliest ? aggregate(matching.filter((item) => item.date >= previousFrom && item.date <= previousTo)) : null,
    series: seriesWithGaps([...groups].map(([date, items]) => ({ date, ...aggregate(items) })), from, to, range),
    sports: [...Map.groupBy(current, (item) => item.sport)].map(([key, items]) => ({ sport: key, count: items.length, seconds: aggregate(items).seconds })).sort((a, b) => b.seconds - a.seconds),
    recent: current.slice(0, 5), wellness: demoWellness(today).slice(0, 7),
    longRun: all.find((item) => item.sport === 'run' && (item.distance ?? 0) >= 12000) ?? null,
  };
}

export async function liveSummary(db: D1Database, range: Range, sport: Sport | undefined, today: string): Promise<Summary> {
  const earliest = await db.prepare('SELECT date FROM activities ORDER BY date ASC LIMIT 1').first<string>('date');
  const { from, to, previousFrom, previousTo } = period(range, today, earliest);
  const filters = `date BETWEEN ? AND ?${sport ? ' AND sport = ?' : ''}`;
  const args = sport ? [from, to, sport] : [from, to];
  const timeGroup = range === 'all' || range === '365'
    ? "substr(date, 1, 7) || '-01'" : range === '90' ? "date(date, '-6 days', 'weekday 1')" : 'date';
  const totalsColumns = 'COUNT(*) AS count, COALESCE(SUM(distance), 0) AS distance, COALESCE(SUM(seconds), 0) AS seconds';
  const queries = [
    db.prepare(`SELECT ${totalsColumns} FROM activities WHERE ${filters}`).bind(...args),
    db.prepare(`SELECT ${timeGroup} AS date, ${totalsColumns} FROM activities WHERE ${filters} GROUP BY 1 ORDER BY 1`).bind(...args),
    db.prepare(`SELECT sport, COUNT(*) AS count, SUM(seconds) AS seconds FROM activities WHERE ${filters} GROUP BY sport ORDER BY seconds DESC`).bind(...args),
    db.prepare(`SELECT body FROM activities WHERE ${filters} ORDER BY date DESC, started_at DESC LIMIT 5`).bind(...args),
    db.prepare('SELECT body FROM wellness WHERE date BETWEEN ? AND ? ORDER BY date DESC').bind(shiftDay(today, -30), today),
    db.prepare("SELECT body FROM activities WHERE sport = 'run' AND distance >= 12000 AND date <= ? ORDER BY date DESC, started_at DESC LIMIT 1").bind(today),
  ];
  if (previousFrom && earliest && previousFrom >= earliest) {
    queries.push(db.prepare(`SELECT ${totalsColumns} FROM activities WHERE ${filters}`).bind(...(sport ? [previousFrom, previousTo, sport] : [previousFrom, previousTo])));
  }
  const [totalResult, series, sports, recent, rawWellness, longRun, previous] = await db.batch(queries);
  const wellness = new Map<string, Wellness>();
  for (const sample of unpack<Wellness>(rawWellness.results as Body[])) {
    const current = wellness.get(sample.date) ?? { date: sample.date, battery: null, resting: null, hrv: null, sleepSeconds: null, sleepScore: null, vo2: null };
    for (const key of ['battery', 'resting', 'hrv', 'sleepSeconds', 'sleepScore', 'vo2'] as const) {
      if (sample[key] != null) current[key] = sample[key];
    }
    wellness.set(sample.date, current);
  }
  return {
    from, to, earliest, totals: totalResult.results[0] as unknown as Totals,
    previous: previous ? previous.results[0] as unknown as Totals : null,
    series: seriesWithGaps(series.results as unknown as Summary['series'], from, to, range),
    sports: sports.results as unknown as Summary['sports'], recent: unpack<Activity>(recent.results as Body[]),
    wellness: [...wellness.values()], longRun: unpack<Activity>(longRun.results as Body[])[0] ?? null,
  };
}

export function saveActivity(db: D1Database, item: Activity, lockId?: string) {
  const lock = lockId ? ' WHERE EXISTS (SELECT 1 FROM sync_state WHERE id = 1 AND lock_id = ?)' : ' WHERE 1';
  return db.prepare(`INSERT INTO activities (id,date,started_at,sport,seconds,distance,source,body)
    SELECT ?,?,?,?,?,?,?,?${lock}
    ON CONFLICT(id) DO UPDATE SET date=excluded.date, started_at=excluded.started_at,
      sport=excluded.sport, seconds=excluded.seconds, distance=excluded.distance, source=excluded.source, body=excluded.body
    WHERE activities.body != excluded.body AND (activities.source = 'csv' OR excluded.source = 'garmin')`)
    .bind(item.id, item.date, item.start, item.sport, item.seconds, item.distance, item.source, JSON.stringify(item), ...(lockId ? [lockId] : []));
}
