import { localDay, monday, shiftDay } from './dates.ts';
import { saoPaulo, type Activity, type Measurement, type Race, type Sport, type Weather, type WeatherHour, type Wellness, type Workout } from './model.ts';

export function demoActivities(today = localDay()): Activity[] {
  const items: Activity[] = [];
  for (let index = 0; index < 90; index++) {
    if ([3, 6].includes(index % 7)) continue;
    const pattern = index % 7;
    const date = shiftDay(today, -index);
    const sport: Sport = pattern === 2 ? 'strength' : pattern === 5 ? 'bike' : 'run';
    const title = ['Corrida leve', 'Longão progressivo', 'Treino de força', '', 'Intervalado na pista', 'Pedal de recuperação'][pattern];
    const variation = ((index * 37) % 23) / 10;
    const distance = sport === 'strength' ? null : Math.round(((pattern === 1 ? 14 : pattern === 5 ? 19 : pattern === 4 ? 7 : 6) + variation - Math.floor(index / 21) * .35) * 1000);
    const seconds = sport === 'strength' ? (44 + index % 13) * 60 : Math.round((distance ?? 0) / 1000 * (sport === 'bike' ? 177 : pattern === 4 ? 296 : 334 + index % 19));
    items.push({
      id: `demo-${index}`, title, date, sport, distance, seconds, source: 'demo',
      start: `${date}T${sport === 'strength' ? '21:15' : '09:12'}:00Z`,
      heartRate: (sport === 'run' ? 143 : 126) + index % 12,
      elevation: distance === null ? null : 22 + index * 31 % 136,
      zones: [Math.round(seconds * .13), Math.round(seconds * .51), Math.round(seconds * .24), Math.round(seconds * .1), Math.round(seconds * .02)],
      trainingLoad: 35 + index * 31 % 100,
      laps: sport === 'run' && distance ? Array.from({ length: Math.floor(distance / 1000) }, (_, lap) => ({ label: `Km ${lap + 1}`, meters: 1000, seconds: Math.round(seconds / (distance / 1000) + (lap % 3 - 1) * 7), heartRate: 141 + lap % 17 })) : undefined,
    });
  }
  return items;
}

export function demoWellness(today = localDay()): Wellness[] {
  return Array.from({ length: 90 }, (_, i) => ({
    date: shiftDay(today, -i), battery: 76 - i * 13 % 24, resting: 53 + i * 3 % 6,
    hrv: 58 + i * 7 % 14, sleepSeconds: (452 - i * 21 % 73) * 60,
    sleepScore: 87 - i * 5 % 18, vo2: 52 - Math.floor(i / 30),
  }));
}

export function demoMeasurements(today = localDay()): Measurement[] {
  return [
    [0, 72.4, 15.8, 36.2], [7, 72.7, 16.3, 36.0], [14, 72.5, 16.5, 35.8],
    [21, 73.0, 16.3, 35.9], [28, 73.2, 17.2, 35.5], [35, 73.5, 16.9, 35.7], [42, 73.3, 17.5, 35.4],
  ].map(([offset, weight, fat, skeletal], index) => ({
    id: `demo-measure-${index}`, date: shiftDay(today, -offset), time: '07:15', source: 'Fitdays',
    values: { weight, fat, skeletal, fatKg: Math.round(weight * fat / 10) / 10 },
  })) as Measurement[];
}

export function demoRaces(today = localDay()): Race[] {
  return [{ id: 'demo-race', name: 'Meia Maratona de São Paulo', city: 'São Paulo, SP', start: shiftDay(monday(today), -35), date: shiftDay(today, 53), targetMinutes: 105, completed: false }];
}

export function demoWorkouts(today = localDay()): Workout[] {
  const start = monday(today);
  return [
    { id: 'demo-workout-1', date: start, type: 'Corrida leve', distance: 7, minutes: 42, state: 'Planejado' },
    { id: 'demo-workout-2', date: shiftDay(start, 2), type: 'Intervalado', distance: 8, minutes: 45, state: 'Planejado' },
    { id: 'demo-workout-3', date: shiftDay(start, 4), type: 'Ritmo', distance: 8, minutes: 46, state: 'Planejado' },
    { id: 'demo-workout-4', date: shiftDay(start, 6), type: 'Longão', distance: 16, minutes: 94, state: 'Planejado' },
  ].map((row) => {
    const activity = demoActivities(today).find((item) => item.date === row.date && item.sport === 'run' && row.date <= today);
    return { ...row, raceId: 'demo-race', label: '', target: '', notes: '', ...(activity ? { activityId: activity.id, state: 'Concluído' } : {}) } as Workout;
  });
}

export function demoWeather(now = Date.now()): Weather {
  const epoch = Math.floor(now / 3600000) * 3600;
  const hours: WeatherHour[] = Array.from({ length: 24 }, (_, i) => ({
    time: epoch + i * 3600, temp: Math.round(22 + Math.sin(i / 3) * 4), feels: Math.round(23 + Math.sin(i / 3) * 4),
    code: i < 7 ? 2 : 3, humidity: 64 + i % 9, dew: 14 + i % 4, wind: 10 + i % 4,
    gust: 15 + i % 4, rain: i < 6 ? 10 : 25, precipitation: 0, uv: i < 5 ? 3 : 1, day: i < 10,
  }));
  return {
    place: saoPaulo, fetchedAt: new Date(now).toISOString(), stale: false, demo: true, current: hours[0], hours,
    days: Array.from({ length: 7 }, (_, i) => ({ date: shiftDay(localDay(new Date(now)), i), high: 24 + i % 4, low: 16 + i % 3, code: i === 2 ? 61 : 2, rain: i === 2 ? 60 : 20 })),
    windows: [{ start: hours[1].time, end: hours[3].time, reason: 'Pouca chance de chuva e vento leve.' }],
  };
}
