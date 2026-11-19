import { localDay } from '../shared/dates';
import type { Place, Weather, WeatherHour } from '../shared/model';

type Columns = Record<string, (number | null)[]>;
type Forecast = {
  current: Record<string, number | null>;
  hourly: Columns & { time: number[] };
  daily: Omit<Columns, 'time'> & { time: number[] };
};

const fields = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'dew_point_2m', 'wind_gusts_10m', 'wind_speed_10m', 'precipitation_probability', 'precipitation', 'uv_index', 'weather_code', 'is_day'];

function readHour(values: Record<string, number | null>): WeatherHour {
  return {
    time: values.time ?? 0, temp: values.temperature_2m ?? null, feels: values.apparent_temperature ?? null,
    humidity: values.relative_humidity_2m ?? null, dew: values.dew_point_2m ?? null,
    gust: values.wind_gusts_10m ?? null, wind: values.wind_speed_10m ?? null,
    rain: values.precipitation_probability ?? null, precipitation: values.precipitation ?? null,
    uv: values.uv_index ?? null, code: values.weather_code ?? null, day: values.is_day === 1,
  };
}

export function suggestedWindows(hours: WeatherHour[], now: number, duration = 2): Weather['windows'] {
  const candidates: (Weather['windows'][number] & { score: number })[] = [];
  for (let index = 0; index <= hours.length - duration; index++) {
    const window = hours.slice(index, index + duration);
    if (window[0].time < now || window.some((item, offset) =>
      item.time !== window[0].time + offset * 3600 || !item.day || item.feels == null || item.rain == null || item.gust == null || item.uv == null || item.dew == null ||
      item.feels < 9 || item.feels > 29 || item.rain > 40 || item.gust > 33 || item.uv > 5 || item.dew > 22 || (item.code ?? 0) >= 95)) continue;
    const score = window.reduce((sum, item) => sum + Math.abs(item.feels! - 18) * 2 + item.rain! * .4 + item.gust! * .55 + item.uv! * 3 + Math.max(0, item.dew! - 12), 0);
    candidates.push({ start: window[0].time, end: window.at(-1)!.time + 3600, reason: 'Sensação térmica moderada, chuva pouco provável e rajadas abaixo do limite.', score });
  }
  const chosen: Weather['windows'] = [];
  for (const { score: _score, ...item } of candidates.sort((a, b) => a.score - b.score)) {
    if (chosen.some((saved) => item.start < saved.end && saved.start < item.end)) continue;
    chosen.push(item);
    if (chosen.length === 2) break;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

export async function forecast(db: D1Database, place: Place, duration: number): Promise<Weather> {
  const key = `${place.latitude.toFixed(3)}:${place.longitude.toFixed(3)}:${place.timezone}`;
  const now = Math.floor(Date.now() / 1000);
  const cache = await db.prepare('SELECT updated, body FROM weather_cache WHERE key=?').bind(key).first<{ updated: number; body: string }>();
  const restore = (stale: boolean): Weather => {
    const saved = JSON.parse(cache!.body) as Weather;
    const hours = saved.hours.filter((item) => item.time >= Math.floor(now / 3600) * 3600).slice(0, 24);
    return { ...saved, place, hours, stale, windows: suggestedWindows(hours, now, duration) };
  };
  if (cache && now - cache.updated < 1200) return restore(false);
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({ latitude: String(place.latitude), longitude: String(place.longitude), timezone: place.timezone,
    timeformat: 'unixtime', forecast_days: '7', hourly: fields.join(','), current: fields.join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' }).toString();
  try {
    const result = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!result.ok) throw new Error('Forecast upstream error');
    const data = await result.json<Forecast>();
    if (!data.current || !Array.isArray(data.hourly?.time) || !Array.isArray(data.daily?.time)) throw new Error('Unexpected forecast');
    const hours = data.hourly.time.filter((time) => time >= Math.floor(now / 3600) * 3600).slice(0, 26).map((time) => {
      const index = data.hourly.time.indexOf(time);
      return readHour({ time, ...Object.fromEntries(fields.map((field) => [field, data.hourly[field]?.[index] ?? null])) });
    });
    const value: Weather = {
      place, current: readHour(data.current), hours, stale: false, demo: false, fetchedAt: new Date().toISOString(),
      days: data.daily.time.map((time, index) => ({ date: localDay(new Date(time * 1000), place.timezone),
        high: data.daily.temperature_2m_max?.[index] ?? null, low: data.daily.temperature_2m_min?.[index] ?? null,
        rain: data.daily.precipitation_probability_max?.[index] ?? null, code: data.daily.weather_code?.[index] ?? null })),
      windows: [],
    };
    await db.prepare('INSERT INTO weather_cache VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET updated=excluded.updated, body=excluded.body').bind(key, now, JSON.stringify(value)).run().catch(() => undefined);
    return { ...value, hours: hours.slice(0, 24), windows: suggestedWindows(hours.slice(0, 24), now, duration) };
  } catch {
    if (cache && now - cache.updated < 86400) return restore(true);
    throw new Error('A previsão está indisponível no momento.');
  }
}

export async function geocode(name: string): Promise<Place[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name, count: '7', language: 'pt', format: 'json' }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Busca de cidades indisponível.');
  const data = await response.json<{ results?: { name: string; admin1?: string; country_code?: string; latitude: number; longitude: number; timezone?: string }[] }>();
  return (data.results ?? []).flatMap((item) => item.timezone ? [{ name: item.name,
    region: [item.admin1, item.country_code].filter(Boolean).join(', '), latitude: item.latitude, longitude: item.longitude, timezone: item.timezone }] : []);
}
