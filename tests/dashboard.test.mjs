import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { utils, write } from 'xlsx';
import { parseFitdays } from '../shared/fitdays.ts';
import { createPasswordConfig, passwordConfig, passwordProof } from '../shared/auth.ts';

const origin = 'http://localhost';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const start = `${today}T09:30:00.000Z`;
const migrations = ['0001_initial.sql', '0002_auth.sql'];
const worker = new URL('../dist/ritmo_dashboard_pessoal/index.js', import.meta.url);
const testPassword = 'somente-teste-do-ritmo';
const testAuth = await createPasswordConfig(testPassword);
const salt = passwordConfig(testAuth).salt;
const proof = await passwordProof(testPassword, salt);
let garminResponse = 200;
let calls = 0;
let tokenCalls = 0;
const encode = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url');
const token = `${encode({ alg: 'HS256' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600 })}.test-signature`;
const garminFixture = [{ activityId: 51, activityName: 'Corrida fictícia', activityType: { typeKey: 'running' }, startTimeLocal: `${today} 06:30:00`,
  startTimeGMT: `${today} 09:30:00`, distance: 8500, duration: 2700, averageHR: 142, elevationGain: 45, hrTimeInZone_2: 1100 }];

const app = new Miniflare({
  modules: true, scriptPath: fileURLToPath(worker),
  compatibilityDate: '2026-07-30', d1Databases: { DB: 'ritmo-integration' },
  bindings: { DATA_MODE: 'live', RITMO_AUTH: testAuth, APP_TIMEZONE: 'America/Sao_Paulo', GARMIN_PERSONAL_API_KEY: 'test-only' },
  outboundService(req) {
    if (req.url.includes('personal-api-key/token')) {
      tokenCalls++;
      if (req.method !== 'POST' || req.headers.get('Authorization') !== 'ApiKey test-only') return new Response(null, { status: 401 });
      if (req.headers.get('Accept') !== '*/*') return new Response(null, { status: 406 });
      return new Response(`${token}\n`, { headers: { 'Content-Type': 'text/plain' } });
    }
    if (req.url.includes('search/activities')) {
      calls++;
      if (req.headers.get('Authorization') !== `Bearer ${token}`) return Response.json({}, { status: 401 });
      return Response.json(garminResponse === 200 ? garminFixture : {}, { status: garminResponse, headers: { 'Retry-After': '60' } });
    }
    return Response.json({}, { status: 502 });
  },
});

let db;
let sessionCookie = '';
before(async () => {
  db = await app.getD1Database('DB');
  for (const file of migrations) {
    const sql = await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
    await db.batch(sql.split(';').map((query) => query.trim()).filter(Boolean).map((query) => db.prepare(query)));
  }
  const signedIn = await request('/auth/login', { method: 'POST', body: { proof, salt }, cookie: '' });
  assert.equal(signedIn.status, 200);
  sessionCookie = signedIn.headers.get('Set-Cookie').split(';')[0];
});
after(() => app.dispose());

function request(path, { method = 'GET', body, site = origin, headerOrigin = site, cookie = sessionCookie, ip } = {}) {
  return app.dispatchFetch(`${site}/api${path}`, { method, headers: { Origin: headerOrigin, ...(cookie ? { Cookie: cookie } : {}), ...(ip ? { 'CF-Connecting-IP': ip } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
}

async function json(path, options) {
  const response = await request(path, options);
  const payload = await response.json();
  assert.equal(response.status, 200, JSON.stringify(payload));
  return payload;
}

test('protege os dados no localhost e na internet, valida origem e revoga a sessão ao sair', async () => {
  assert.equal((await request('/measurements', { cookie: '' })).status, 401);
  const site = 'https://ritmo.example';
  assert.equal((await request('/status', { site, cookie: '' })).status, 401);
  assert.equal((await request('/auth/session', { site: 'http://ritmo.example', cookie: '' })).status, 403);
  assert.equal((await request('/sync', { method: 'POST', headerOrigin: 'https://outro.example' })).status, 403);
  assert.equal((await request('/status')).headers.get('Cache-Control'), 'private, no-store');
  assert.equal((await request('/auth/login', { method: 'POST', body: { proof, salt }, site, headerOrigin: 'https://outro.example', cookie: '' })).status, 403);
  const options = { site, method: 'POST', cookie: '', body: { proof, salt } };
  const login = await request('/auth/login', options);
  assert.equal(login.status, 200);
  const cookieHeader = login.headers.get('Set-Cookie');
  assert.match(cookieHeader, /^__Host-ritmo_session=/);
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /Secure/);
  assert.match(cookieHeader, /SameSite=Strict/);
  const cookie = cookieHeader.split(';')[0];
  assert.equal((await request('/status', { site, cookie })).status, 200);
  assert.equal((await request('/auth/logout', { site, method: 'POST', cookie })).status, 200);
  assert.equal((await request('/status', { site, cookie })).status, 401);
});

test('limita tentativas e não abre uma sessão com a senha errada', async () => {
  const wrong = await passwordProof('senha errada', salt);
  for (let attempt = 0; attempt < 9; attempt++) {
    const response = await request('/auth/login', { method: 'POST', body: { proof: wrong, salt }, cookie: '', ip: '192.0.2.4' });
    assert.equal(response.status, attempt < 8 ? 401 : 429);
    assert.equal(response.headers.get('Set-Cookie'), null);
  }
});

test('reconcilia CSV com a atividade Garmin, respeita pausa e retoma sem duplicar', async () => {
  const data = { id: 'csv:simulada', title: 'Resumo CSV', sport: 'run', date: today, start, seconds: 2700, distance: 8500, heartRate: 142, elevation: 45 };
  assert.equal((await json('/activities/import', { method: 'POST', body: [data, data] })).imported, 1);
  assert.equal((await json('/activities/import', { method: 'POST', body: [data] })).skipped, 1);
  assert.equal((await json('/sync', { method: 'POST' })).ran, true);
  assert.equal((await json('/activities/garmin:51')).id, 'csv:simulada');
  assert.equal((await json('/activities/garmin:51')).source, 'garmin');
  assert.equal((await json('/summary?range=90&sport=run')).totals.count, 1);

  garminResponse = 429;
  assert.match((await json('/sync', { method: 'POST' })).state, /Limite da Garmin/);
  const previousCalls = calls;
  assert.equal((await json('/sync', { method: 'POST' })).ran, false);
  assert.equal(calls, previousCalls);
  assert.equal((await json('/activities')).items.length, 1);
  garminResponse = 200;
  await db.prepare('UPDATE sync_state SET blocked_until=0').run();
  assert.equal((await json('/sync', { method: 'POST' })).ran, true);
  assert.equal((await json('/activities')).items.length, 1);
  assert.equal(tokenCalls, 1);
});

test('persiste composição e preparação no D1, com validação e vínculo de atividade', async () => {
  const measure = { id: 'medida', date: today, time: '07:10', source: 'Fitdays', values: { weight: 70.1, skeletal: 35.8 } };
  await json('/measurements', { method: 'PUT', body: measure });
  assert.equal((await json('/measurements'))[0].values.skeletal, 35.8);
  assert.equal((await request('/measurements', { method: 'PUT', body: { ...measure, id: 'duplicada' } })).status, 409);
  assert.equal((await request('/measurements', { method: 'PUT', body: { ...measure, values: {} } })).status, 400);

  const race = { id: 'meia-teste', name: 'Meia de teste', city: '', date: today, start: today, completed: false };
  await json('/races', { method: 'PUT', body: race });
  const workout = { id: 'sessao-teste', raceId: race.id, date: today, type: 'Corrida leve', label: '', distance: 8, target: '', notes: '', state: 'Concluído', activityId: 'csv:simulada' };
  await json('/workouts', { method: 'PUT', body: workout });
  assert.equal((await json('/workouts'))[0].activityId, workout.activityId);
  assert.equal((await json('/activities?ids=csv%3Asimulada')).items[0].distance, 8500);
  await json('/races/meia-teste', { method: 'DELETE' });
  assert.equal((await json('/workouts')).length, 0);
  assert.equal((await json('/activities')).items.length, 1);
});

test('abre a planilha binária do Fitdays, preserva o conteúdo original e reimporta sem sobrescrever', async () => {
  const book = utils.book_new();
  const values = [
    ['Data', 'Peso', 'IMC', 'Frequência cardíaca', 'Controle de peso', 'Right Arm-Análise de gordura segmentar', 'Right Arm-Impedância bioelétrica'],
    ['8:10 13/02/2025', '74.1(60.0-80.0)kg', '24.2', '- -', '-1.2kg', '0.3kg/110.6%/Padrão', '250.9/218.0'],
  ];
  utils.book_append_sheet(book, utils.aoa_to_sheet(values), 'Fitdays');
  const binary = write(book, { bookType: 'biff8', type: 'buffer' });
  const parsed = await parseFitdays(binary);
  assert.equal(parsed.format, 'Excel');
  assert.equal(parsed.invalid.length, 0);
  const item = parsed.rows[0];
  assert.equal(item.time, '08:10');
  assert.equal(item.values.weight, 74.1);
  assert.equal(item.values.heartRate, undefined);
  assert.equal(item.values.weightControl, -1.2);
  assert.equal(item.fitdays.segments.rightArm.fat.percent, 110.6);
  assert.deepEqual(item.fitdays.segments.rightArm.impedance, { low: 250.9, high: 218 });
  assert.deepEqual(item.fitdays.raw, values[0].map((header, i) => [header, values[1][i]]));

  const manual = { id: 'fitdays-manual', date: item.date, time: item.time, source: 'Fitdays', values: { weight: 74.3 } };
  await json('/measurements', { method: 'PUT', body: manual });
  const send = (body) => json('/measurements/import/fitdays', { method: 'POST', body });
  assert.deepEqual(await send([item]), { saved: 1, duplicates: 0, conflicts: 0 });
  assert.deepEqual(await send([item]), { saved: 0, duplicates: 1, conflicts: 0 });
  const changed = { ...item, fitdays: { ...item.fitdays, raw: [...item.fitdays.raw, ['Extra', 'diferente']] } };
  assert.deepEqual(await send([changed]), { saved: 0, duplicates: 0, conflicts: 1 });
  const saved = (await json('/measurements')).find((record) => record.id === manual.id);
  assert.equal(saved.values.weight, 74.3);
  assert.equal(saved.values.bmi, 24.2);
  assert.deepEqual(saved.fitdays.raw, item.fitdays.raw);
});

test('lê CSV textual com vírgula decimal, valida a data e mantém colunas extras', async () => {
  const content = 'Data;Peso;Gordura corporal;Campo extra\n12/02/2025 08:20;73,4 kg;21,6%;registro\n31/02/2025 08:20;73,4;21,6%;inválido\n';
  const result = await parseFitdays(Buffer.from(content));
  assert.equal(result.format, 'CSV');
  assert.deepEqual(result.invalid.map(({ line }) => line), [3]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].values.fat, 21.6);
  assert.deepEqual(result.rows[0].fitdays.raw.at(-1), ['Campo extra', 'registro']);
});
