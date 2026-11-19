import Papa from 'papaparse';
import { daySchema, fitdaysBatchSize, measurementSchema, type BodyPart, type Measurement, type Metric } from './model.ts';

const maxRows = 5000;
export const fitdaysFileLimit = 5 * 1024 * 1024;
export interface FitdaysPreview { rows: Measurement[]; invalid: { line: number; reason: string }[]; columns: number; format: 'CSV' | 'Excel'; }
export interface FitdaysImportResult { saved: number; duplicates: number; conflicts: number; }

export function* fitdaysBatches(rows: Measurement[]) {
  let batch: Measurement[] = [];
  let size = 2;
  for (const row of rows) {
    const length = JSON.stringify(row).length + 1;
    if (batch.length && (batch.length === fitdaysBatchSize || size + length > 44_000)) {
      yield batch;
      batch = [];
      size = 2;
    }
    batch.push(row);
    size += length;
  }
  if (batch.length) yield batch;
}

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const dateHeaders = new Set(['data', 'date', 'date/time', 'data/hora', 'time']);
const scalarHeaders: Partial<Record<string, Metric>> = {
  peso: 'weight', weight: 'weight', imc: 'bmi', bmi: 'bmi',
  'gordura corporal': 'fat', 'body fat': 'fat', 'gordura subcutanea': 'subcutaneous', 'subcutaneous fat': 'subcutaneous',
  'frequencia cardiaca': 'heartRate', 'heart rate': 'heartRate', 'indice de coracao': 'heartIndex', 'heart index': 'heartIndex',
  'gordura visceral': 'visceral', 'visceral fat': 'visceral', 'agua corporal': 'water', 'body water': 'water',
  'massa musc. esqueletica': 'skeletalPct', 'skeletal muscle rate': 'skeletalPct', 'skeletal muscle (%)': 'skeletalPct',
  'massa muscular': 'muscle', 'muscle mass': 'muscle', 'massa ossea': 'bone', 'bone mass': 'bone',
  proteina: 'protein', protein: 'protein', tmb: 'bmr', bmr: 'bmr', 'idade metabolica': 'bodyAge', 'body age': 'bodyAge', 'metabolic age': 'bodyAge',
  'massa gorda': 'fatKg', 'fat mass': 'fatKg', 'teor de umidade': 'waterKg', 'water weight': 'waterKg',
  'musculo esqueletico': 'skeletal', 'skeletal muscle': 'skeletal', 'taxa muscular': 'musclePct', 'muscle rate': 'musclePct',
  'massa proteica': 'proteinKg', 'protein mass': 'proteinKg', obesidade: 'obesity', obesity: 'obesity',
  'massa livre de gordura': 'lean', 'fat-free body weight': 'lean', 'fat-free mass': 'lean',
  asmi: 'asmi', 'pontuacao corporal': 'bodyScore', 'body score': 'bodyScore',
  'peso-alvo recomendado': 'recommendedWeight', 'recommended weight': 'recommendedWeight',
  'controle de peso': 'weightControl', 'weight control': 'weightControl', 'controle de gordura': 'fatControl', 'fat control': 'fatControl',
  'controle muscular': 'muscleControl', 'muscle control': 'muscleControl',
  whr: 'whr',
};

const parts: Partial<Record<string, BodyPart>> = {
  'right arm': 'rightArm', 'left arm': 'leftArm', trunk: 'trunk', 'right leg': 'rightLeg', 'left leg': 'leftLeg',
  'braco direito': 'rightArm', 'braco esquerdo': 'leftArm', tronco: 'trunk', 'perna direita': 'rightLeg', 'perna esquerda': 'leftLeg',
};
type Segments = NonNullable<Measurement['fitdays']>['segments'];

function missing(value: string) {
  return /^(?:[-–—\s]*|n\/?a)$/i.test(value);
}

function numeric(value: string) {
  const match = /^[+\-−]?\d+(?:[.,]\d+)?/.exec(value.trim());
  return match ? Number(match[0].replace('−', '-').replace(',', '.')) : undefined;
}

function timestamp(raw: string) {
  const value = raw.trim();
  const fitdays = /^(?:(\d{1,2}:\d{2}(?::\d{2})?)\s+)?(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}:\d{2}(?::\d{2})?))?$/.exec(value);
  const iso = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?)$/.exec(value);
  const clock = fitdays?.[1] ?? fitdays?.[5] ?? iso?.[2];
  if (!clock) return null;
  const date = fitdays ? `${fitdays[4]}-${fitdays[3].padStart(2, '0')}-${fitdays[2].padStart(2, '0')}` : iso![1];
  const time = clock.replace(/^(\d):/, '0$1:').replace(/^(\d{2}:\d{2}):00$/, '$1');
  return daySchema.safeParse(date).success ? { date, time } : null;
}

function segment(header: string) {
  const [name, metric] = header.split(/\s*[-–]\s*/, 2);
  const part = parts[name];
  if (!part) return undefined;
  const kind = ['analise de gordura segmentar', 'segmental fat analysis'].includes(metric) ? 'fat' :
    ['equilibrio muscular', 'muscle balance'].includes(metric) ? 'muscle' :
    ['impedancia bioeletrica', 'bioelectrical impedance'].includes(metric) ? 'impedance' : undefined;
  return kind ? { part, kind } as const : undefined;
}

function applySegment(out: Segments, target: NonNullable<ReturnType<typeof segment>>, raw: string) {
  const [a = '', b = '', rating] = raw.split('/');
  const first = numeric(a);
  const second = numeric(b);
  if (first === undefined && second === undefined && !rating) return;
  const data = out[target.part] ??= {};
  if (target.kind === 'impedance') data.impedance = { low: first, high: second };
  else data[target.kind] = { kg: first, percent: second, rating: rating?.trim() };
}

async function fileRows(bytes: Uint8Array) {
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((v, i) => bytes[i] === v);
  const excel = ole || bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
  if (excel) {
    const { read, utils } = await import('xlsx');
    const book = read(bytes, { type: 'array', cellDates: true, sheetRows: maxRows + 2, sheets: 0 });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet?.['!ref']) throw new Error('A planilha está vazia.');
    const range = utils.decode_range(sheet['!fullref'] ?? sheet['!ref']);
    if (range.e.r - range.s.r > maxRows || range.e.c - range.s.c >= 80) throw new Error('O arquivo excede 5.000 medições ou 80 colunas.');
    return { format: 'Excel' as const, rows: utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '', blankrows: true }), offset: range.s.r };
  }
  let text: string;
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('windows-1252').decode(bytes); }
  const result = Papa.parse<string[]>(text);
  if (result.errors.some((error) => error.type === 'Quotes')) throw new Error('O arquivo tem células com aspas incompletas.');
  return { format: 'CSV' as const, rows: result.data, offset: 0 };
}

function cellText(cell: unknown) {
  return cell instanceof Date && Number.isFinite(cell.getTime()) ? cell.toISOString().slice(0, 19).replace('T', ' ') : String(cell ?? '');
}

export async function parseFitdays(bytes: Uint8Array): Promise<FitdaysPreview> {
  if (bytes.byteLength > fitdaysFileLimit) throw new Error('Escolha um arquivo de até 5 MB.');
  const { rows, format, offset } = await fileRows(bytes);
  const headerIndex = rows.findIndex((row) => row.some((cell) => cellText(cell).trim()));
  if (headerIndex < 0) throw new Error('O arquivo está vazio.');
  const headers = rows[headerIndex].map((cell) => cellText(cell).trim());
  const normalized = headers.map(normalize);
  const dateIndex = normalized.findIndex((name) => dateHeaders.has(name));
  const metricColumns = normalized.map((name) => scalarHeaders[name] ?? scalarHeaders[name.replace(/\s*\((?:kg|%|bpm|kcal|anos)\)$/, '')]);
  const segmentColumns = normalized.map(segment);
  if (dateIndex < 0 || !metricColumns.includes('weight')) throw new Error('Não encontrei as colunas Data e Peso do Fitdays.');
  if (headers.length > 80 || rows.length - headerIndex - 1 > maxRows + 1) throw new Error('O arquivo excede 5.000 medições ou 80 colunas.');
  const parsed: FitdaysPreview = { rows: [], invalid: [], columns: headers.filter(Boolean).length, format };
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const cells = rows[index].map(cellText);
    if (!cells.some((cell) => cell.trim())) continue;
    const line = offset + index + 1;
    const when = timestamp(cells[dateIndex] ?? '');
    if (!when || cells.some((cell, column) => cell.trim() && !headers[column])) {
      parsed.invalid.push({ line, reason: !when ? 'Data ou hora inválida.' : 'Há valores em colunas sem cabeçalho.' });
      continue;
    }
    const values: Measurement['values'] = {};
    const segments: Segments = {};
    const raw: [string, string][] = [];
    for (const [column, label] of headers.entries()) {
      if (!label) continue;
      const cell = cells[column] ?? '';
      raw.push([label, cell]);
      if (missing(cell)) continue;
      const metric = metricColumns[column];
      const targetSegment = segmentColumns[column];
      if (metric) {
        let value = numeric(cell);
        if (value !== undefined && /\blbs?\b/i.test(cell) && /weight|^peso$|massa|^musculo|^teor/.test(normalized[column])) value *= 0.45359237;
        if (value !== undefined) values[metric] = value;
      } else if (targetSegment) applySegment(segments, targetSegment, cell);
    }
    const entry = measurementSchema.safeParse({ id: `fitdays:${when.date}:${when.time}`, ...when, source: 'Fitdays', values, fitdays: { raw, segments } });
    if (entry.success) parsed.rows.push(entry.data);
    else parsed.invalid.push({ line, reason: 'Valores ou formato fora do esperado.' });
  }
  return parsed;
}
