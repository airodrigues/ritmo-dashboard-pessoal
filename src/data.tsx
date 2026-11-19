import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { demoMeasurements, demoRaces, demoWorkouts } from '../shared/demo';
import { saoPaulo, type Measurement, type Place, type Race, type Status, type Weather, type Workout } from '../shared/model';

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  });
  if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('ritmo:session-expired'));
  const isJson = response.headers.get('content-type')?.includes('application/json');
  if (!response.ok || !isJson) {
    const message = isJson ? (await response.json() as { error?: string }).error : undefined;
    throw new Error(message ?? 'Não foi possível acessar o painel.');
  }
  return response.json() as Promise<T>;
}

async function loadMeasurements(options: RequestInit) {
  const all: Measurement[] = [];
  const limit = 60;
  let page: Measurement[];
  do {
    page = await api<Measurement[]>(`/measurements?limit=${limit}&offset=${all.length}`, options);
    all.push(...page);
  } while (page.length === limit);
  return all;
}

export function useRemote<T>(path: string | null, revision = 0) {
  const [value, setValue] = useState<{ path: string | null; revision: number; data: T | null; error: string | null }>({ path: null, revision: -1, data: null, error: null });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal })
      .then((data) => setValue({ path, revision, data, error: null }))
      .catch((error: Error) => { if (!controller.signal.aborted) setValue({ path, revision, data: null, error: error.message }); });
    return () => controller.abort();
  }, [path, revision]);
  const pending = Boolean(path) && (value.path !== path || value.revision !== revision);
  return { data: value.path === path ? value.data : null, error: pending ? null : value.error, loading: pending };
}

type Collection = { measurements: Measurement; races: Race; workouts: Workout };
type LocalData = { [Key in keyof Collection]: Collection[Key][] };
const storageKey = 'ritmo-demo-v1';
const preferencesKey = 'ritmo-demo-weather-v1';

type WeatherSettings = { place: Place; window: 1 | 2 };
const defaults: WeatherSettings = { place: saoPaulo, window: 2 };

function stored<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback();
  } catch { return fallback(); }
}

const demoData = () => ({ measurements: demoMeasurements(), races: demoRaces(), workouts: demoWorkouts() });
const emptyData: LocalData = { measurements: [], races: [], workouts: [] };

interface Data extends LocalData {
  status: Status | null;
  error: string | null;
  recordsError: string | null;
  revision: number;
  refresh: () => void;
  sync: () => Promise<string>;
  syncing: boolean;
  save: <K extends keyof Collection>(key: K, item: Collection[K]) => Promise<void>;
  remove: (key: keyof Collection, id: string) => Promise<void>;
  settings: WeatherSettings;
  weather: Weather | null;
  weatherError: string | null;
  weatherLoading: boolean;
  saveSettings: (value: WeatherSettings) => Promise<void>;
  notify: (message: string, kind?: 'status' | 'error') => void;
  toast: { message: string; kind: 'status' | 'error' } | null;
}

const AppData = createContext<Data | null>(null);
export function useApp() {
  const context = useContext(AppData);
  if (!context) throw new Error('AppDataProvider ausente');
  return context;
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  const status = useRemote<Status>('/status', revision);
  const [local, setLocal] = useState(() => stored(storageKey, demoData));
  const [localWeather, setLocalWeather] = useState(() => stored(preferencesKey, () => defaults));
  const [live, setLive] = useState<LocalData>(emptyData);
  const [liveWeather, setLiveWeather] = useState<WeatherSettings>(defaults);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<Data['toast']>(null);
  const [weatherRevision, setWeatherRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const demo = status.data?.mode === 'demo';
  const activeMode = status.data?.mode;
  const settings = demo ? localWeather : liveWeather;
  const customPlace = settings.place.name !== saoPaulo.name || settings.place.latitude !== saoPaulo.latitude || settings.place.longitude !== saoPaulo.longitude;
  const params = new URLSearchParams({ window: String(settings.window) });
  if (customPlace) params.set('place', JSON.stringify(settings.place));
  const weather = useRemote<Weather>(activeMode ? `/weather?${params}` : null, weatherRevision);

  useEffect(() => {
    if (activeMode !== 'live') return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([loadMeasurements(options), api<Race[]>('/races', options), api<Workout[]>('/workouts', options), api<WeatherSettings>('/settings/weather', options)])
      .then(([measurements, races, workouts, location]) => { setLive({ measurements, races, workouts }); setLiveWeather(location); setRecordsError(null); })
      .catch((error: Error) => { if (!controller.signal.aborted) setRecordsError(error.message); });
    return () => controller.abort();
  }, [activeMode, revision]);

  useEffect(() => {
    const timer = window.setInterval(() => setWeatherRevision((value) => value + 1), 20 * 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(id);
  }, [toast]);

  function update(key: keyof Collection, id: string, record?: Collection[keyof Collection]) {
    const mutate = (current: LocalData) => {
      const items = current[key].filter((item) => item.id !== id);
      const next = { ...current, [key]: record ? [...items, record] : items } as LocalData;
      if (key === 'races' && !record) next.workouts = next.workouts.filter((item) => item.raceId !== id);
      return next;
    };
    if (demo) {
      const next = mutate(local);
      localStorage.setItem(storageKey, JSON.stringify(next));
      setLocal(next);
    } else setLive(mutate);
  }

  const save: Data['save'] = async (key, item) => {
    if (demo && key === 'measurements') {
      const value = item as Measurement;
      if (local.measurements.some((row) => row.id !== value.id && row.date === value.date && row.time === value.time && row.source === value.source)) throw new Error('Já existe uma medição daquela balança no mesmo horário.');
    }
    if (demo && key === 'races') {
      const value = item as Race;
      if (local.workouts.some((row) => row.raceId === value.id && (row.date < value.start || row.date > value.date))) throw new Error('As novas datas deixariam treinos planejados fora do ciclo.');
    }
    if (!demo) await api(`/${key}`, { method: 'PUT', body: JSON.stringify(item) });
    update(key, item.id, item);
  };

  const remove: Data['remove'] = async (key, id) => {
    if (!demo) await api(`/${key}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    update(key, id);
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const result = await api<{ state: string; ran: boolean }>('/sync', { method: 'POST' });
      refresh();
      if (!result.ran) throw new Error(result.state);
      return result.state;
    } finally { setSyncing(false); }
  };

  const saveSettings = async (value: WeatherSettings) => {
    if (demo) { localStorage.setItem(preferencesKey, JSON.stringify(value)); setLocalWeather(value); }
    else { await api('/settings/weather', { method: 'PUT', body: JSON.stringify(value) }); setLiveWeather(value); }
    setWeatherRevision((count) => count + 1);
  };

  return <AppData.Provider value={{ ...(demo ? local : live), status: status.data, error: status.error, recordsError, revision, refresh,
    sync, syncing, save, remove, settings, weather: weather.data, weatherError: weather.error, weatherLoading: weather.loading, saveSettings,
    notify: (message, kind = 'status') => setToast(message ? { message, kind } : null), toast }}>{children}</AppData.Provider>;
}
