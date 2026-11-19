import { useState } from 'react';
import { Check, FileSpreadsheet, Upload } from 'lucide-react';
import { displayDay } from '../shared/dates';
import { fitdaysBatches, fitdaysFileLimit, parseFitdays, type FitdaysImportResult, type FitdaysPreview } from '../shared/fitdays';
import { Dialog } from './components';
import { api, useApp } from './data';

export function FitdaysImport({ onClose }: { onClose: () => void }) {
  const { refresh } = useApp();
  const [preview, setPreview] = useState<FitdaysPreview | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<FitdaysImportResult | null>(null);
  const [name, setName] = useState('');
  const working = progress !== null;
  const days = preview?.rows.map((record) => record.date).sort();
  async function pick(file: File | undefined) {
    setPreview(null); setError(''); setReport(null); setName(file?.name ?? '');
    if (!file) return;
    if (file.size > fitdaysFileLimit) { setError('Escolha um arquivo de até 5 MB.'); return; }
    setReading(true);
    try { setPreview(await parseFitdays(new Uint8Array(await file.arrayBuffer()))); }
    catch (err) { setError(err instanceof Error ? err.message : 'O arquivo não pôde ser lido.'); }
    finally { setReading(false); }
  }

  async function commit() {
    if (!preview?.rows.length) return;
    const result: FitdaysImportResult = { saved: 0, duplicates: 0, conflicts: 0 };
    setProgress(0); setError(''); setReport(null);
    try {
      for (const batch of fitdaysBatches(preview.rows)) {
        const page = await api<FitdaysImportResult>('/measurements/import/fitdays', { method: 'POST', body: JSON.stringify(batch) });
        result.saved += page.saved;
        result.duplicates += page.duplicates;
        result.conflicts += page.conflicts;
        setProgress(result.saved + result.duplicates + result.conflicts);
      }
      setReport(result);
    } catch (err) {
      setError(`${(err as Error).message} ${result.saved ? `${result.saved} medições deste envio já foram salvas. ` : ''}Você pode repetir a importação.`);
    } finally { refresh(); setProgress(null); }
  }

  return <Dialog title="Importar do Fitdays" subtitle="Selecione o arquivo exportado diretamente pelo aplicativo." onClose={working ? () => {} : onClose}>
    {!report && <label className="fitdays-file"><span className="icon-tile green"><FileSpreadsheet size={20} /></span><strong>{name || 'Escolher arquivo'}</strong><small>CSV, XLS ou XLSX · até 5 MB</small>
      <input type="file" aria-label="Arquivo do Fitdays" accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={working || reading} onChange={(event) => void pick(event.target.files?.[0])} /></label>}
    {reading && <p className="fitdays-status" role="status">Lendo arquivo…</p>}
    {preview && !report && <div className="fitdays-preview">
      <div><strong>{preview.rows.length}</strong><span>Medições prontas</span></div><div><strong>{preview.columns}</strong><span>Colunas preservadas</span></div>
      {days?.length ? <p>{displayDay(days[0], { dateStyle: 'medium' })} a {displayDay(days.at(-1)!, { dateStyle: 'medium' })} · {preview.format}</p> : null}
      {preview.invalid.length > 0 && <details><summary>{preview.invalid.length} linhas com erro não serão importadas</summary><ul>{preview.invalid.slice(0, 10).map(({ line, reason }) => <li key={line}>Linha {line} · {reason}</li>)}</ul></details>}
    </div>}
    {working && preview && <p className="fitdays-status" role="status">Processando {progress} de {preview.rows.length} medições…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {report && <section className="fitdays-result" role="status"><span className="icon-tile green"><Check size={19} /></span><div><h3>Importação concluída</h3>
      <p>{report.saved} salvas · {report.duplicates} já estavam no histórico{preview?.invalid.length ? ` · ${preview.invalid.length} linhas inválidas` : ''}</p>
      {report.conflicts > 0 && <small>{report.conflicts} medições divergentes no mesmo horário. Os registros do histórico foram mantidos.</small>}</div></section>}
    <footer className="dialog-actions">{report ? <button className="button primary" onClick={onClose}>Concluir</button> : <><button className="button" onClick={onClose} disabled={working}>Cancelar</button>
      <button className="button primary" onClick={commit} disabled={working || reading || !preview?.rows.length}><Upload size={16} />{working ? 'Importando…' : 'Importar medições'}</button></>}</footer>
  </Dialog>;
}
