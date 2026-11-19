import { z } from 'zod';

export const sports = {
  run: 'Corrida', walk: 'Caminhada', strength: 'Força', bike: 'Ciclismo',
  swim: 'Natação', cardio: 'Cardio', other: 'Outros',
} as const;
export type Sport = keyof typeof sports;
export type Source = 'garmin' | 'csv' | 'demo';

export interface Activity {
  id: string;
  title: string;
  sport: Sport;
  date: string;
  start: string;
  distance: number | null;
  seconds: number;
  heartRate: number | null;
  elevation: number | null;
  source: Source;
  zones?: (number | null)[];
  trainingLoad?: number | null;
  laps?: { label: string; meters: number | null; seconds: number | null; heartRate: number | null }[];
}

export interface Wellness {
  date: string;
  battery: number | null;
  resting: number | null;
  hrv: number | null;
  sleepSeconds: number | null;
  sleepScore: number | null;
  vo2: number | null;
}

export interface Summary {
  from: string;
  to: string;
  earliest: string | null;
  totals: Totals;
  previous: Totals | null;
  series: { date: string; distance: number; seconds: number; count: number }[];
  sports: { sport: Sport; count: number; seconds: number }[];
  recent: Activity[];
  wellness: Wellness[];
  longRun: Activity | null;
}

export interface Totals { count: number; distance: number; seconds: number }
export type Range = '7' | '30' | '90' | '365' | 'all';

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
export const daySchema = z.string().regex(dayPattern).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Data inválida.');
const uid = z.string().min(1).max(100).regex(/^[\w:-]+$/);
const optionalNumber = (max: number) => z.number().finite().min(0).max(max).optional();

export const measurementFields = {
  weight: { label: 'Peso', unit: 'kg', max: 500 },
  fat: { label: 'Gordura corporal', unit: '%', max: 100 },
  fatKg: { label: 'Massa de gordura', unit: 'kg', max: 500 },
  muscle: { label: 'Massa muscular total', unit: 'kg', max: 500 },
  musclePct: { label: 'Massa muscular total', unit: '%', max: 100 },
  skeletal: { label: 'Músculo esquelético', unit: 'kg', max: 500 },
  skeletalPct: { label: 'Músculo esquelético', unit: '%', max: 100 },
  lean: { label: 'Peso livre de gordura', unit: 'kg', max: 500 },
  bmi: { label: 'IMC', unit: 'kg/m²', max: 200 },
  water: { label: 'Água corporal', unit: '%', max: 100 },
  waterKg: { label: 'Água corporal', unit: 'kg', max: 500 },
  bone: { label: 'Massa óssea', unit: 'kg', max: 500 },
  bonePct: { label: 'Massa óssea', unit: '%', max: 100 },
  protein: { label: 'Massa proteica', unit: '%', max: 100 },
  proteinKg: { label: 'Massa proteica', unit: 'kg', max: 500 },
  visceral: { label: 'Grau de gordura visceral', unit: '', max: 200 },
  subcutaneous: { label: 'Gordura subcutânea', unit: '%', max: 100 },
  bmr: { label: 'Taxa metabólica basal', unit: 'kcal/dia', max: 10000 },
  asmi: { label: 'ASMI', unit: 'kg/m²', max: 100 },
  whr: { label: 'WHR', unit: '', max: 10 },
  bodyAge: { label: 'Idade corporal estimada', unit: 'anos', max: 200 },
  heartRate: { label: 'Frequência cardíaca', unit: 'bpm', max: 300 },
  heartIndex: { label: 'Índice de coração', unit: '', max: 10000 },
  obesity: { label: 'Obesidade · índice Fitdays', unit: '%', max: 1000 },
  bodyScore: { label: 'Pontuação corporal', unit: 'pts', max: 1000 },
  recommendedWeight: { label: 'Peso-alvo estimado', unit: 'kg', max: 500 },
  weightControl: { label: 'Controle de peso', unit: 'kg', min: -500, max: 500 },
  fatControl: { label: 'Controle de gordura', unit: 'kg', min: -500, max: 500 },
  muscleControl: { label: 'Controle muscular', unit: 'kg', min: -500, max: 500 },
} as const;

export type Metric = keyof typeof measurementFields;
const metricKeys = Object.keys(measurementFields) as Metric[];
const metricShape = Object.fromEntries(metricKeys.map((key) => {
  const field = measurementFields[key];
  return [key, z.number().finite().min('min' in field ? field.min : 0).max(field.max).optional()];
})) as Record<Metric, ReturnType<typeof optionalNumber>>;

export const bodyParts = {
  rightArm: 'Braço direito', leftArm: 'Braço esquerdo', trunk: 'Tronco',
  rightLeg: 'Perna direita', leftLeg: 'Perna esquerda',
} as const;
export type BodyPart = keyof typeof bodyParts;
const bodyPartKeys = Object.keys(bodyParts) as [BodyPart, ...BodyPart[]];
const segmentEstimate = z.object({ kg: optionalNumber(500), percent: optionalNumber(1000), rating: z.string().max(80).optional() });
const fitdaysSchema = z.object({
  raw: z.array(z.tuple([z.string().min(1).max(150), z.string().max(300)])).min(2).max(80),
  segments: z.partialRecord(z.enum(bodyPartKeys), z.object({
    fat: segmentEstimate.optional(), muscle: segmentEstimate.optional(),
    impedance: z.object({ low: optionalNumber(100000), high: optionalNumber(100000) }).optional(),
  })),
});

export const measurementSchema = z.object({
  id: uid,
  date: daySchema,
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/).transform((value) => value.length === 8 && value.endsWith(':00') ? value.slice(0, 5) : value),
  source: z.enum(['Fitdays', 'Outra balança']),
  values: z.object(metricShape).refine((value) => Object.values(value).some((entry) => entry !== undefined), 'Informe pelo menos uma medição.'),
  fitdays: fitdaysSchema.optional(),
});
export type Measurement = z.infer<typeof measurementSchema>;
export const fitdaysBatchSize = 8;

export const raceSchema = z.object({
  id: uid,
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().max(80),
  date: daySchema,
  start: daySchema,
  targetMinutes: optionalNumber(720),
  finishSeconds: optionalNumber(86400),
  activityId: uid.optional(),
  completed: z.boolean(),
}).refine((item) => item.start <= item.date, { message: 'O ciclo precisa começar antes da prova.', path: ['start'] });
export type Race = z.infer<typeof raceSchema>;

export const workoutTypes = ['Corrida leve', 'Intervalado', 'Ritmo', 'Longão', 'Força', 'Descanso', 'Personalizado'] as const;
export const workoutSchema = z.object({
  id: uid,
  raceId: uid,
  date: daySchema,
  type: z.enum(workoutTypes),
  label: z.string().trim().max(100),
  distance: optionalNumber(1000),
  minutes: optionalNumber(1440),
  target: z.string().trim().max(100),
  notes: z.string().trim().max(1500),
  effort: z.number().int().min(1).max(10).optional(),
  state: z.enum(['Planejado', 'Concluído', 'Parcial', 'Adiado', 'Ignorado']),
  activityId: uid.optional(),
});
export type Workout = z.infer<typeof workoutSchema>;

export const placeSchema = z.object({
  name: z.string().trim().min(1).max(100), region: z.string().max(100),
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
  timezone: z.string().max(80).refine((value) => {
    try { new Intl.DateTimeFormat('pt-BR', { timeZone: value }); return true; } catch { return false; }
  }),
});
export type Place = z.infer<typeof placeSchema>;
export const saoPaulo: Place = { name: 'São Paulo', region: 'São Paulo, BR', latitude: -23.55, longitude: -46.63, timezone: 'America/Sao_Paulo' };

export interface WeatherHour {
  time: number; temp: number | null; feels: number | null; humidity: number | null;
  dew: number | null; gust: number | null; wind: number | null; rain: number | null;
  precipitation: number | null; uv: number | null; code: number | null; day: boolean;
}
export interface Weather {
  place: Place;
  fetchedAt: string;
  stale: boolean;
  demo: boolean;
  current: WeatherHour;
  hours: WeatherHour[];
  days: { date: string; high: number | null; low: number | null; rain: number | null; code: number | null }[];
  windows: { start: number; end: number; reason: string }[];
}

export interface Status {
  mode: 'demo' | 'live';
  garmin: boolean;
  state: string;
  lastAttempt: string | null;
  lastSuccess: string | null;
  oldest: string | null;
  latest: string | null;
  historyThrough: string | null;
  rowsToday: number;
  activities: number;
}
