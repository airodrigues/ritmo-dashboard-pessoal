import { useState } from 'react';
import { Database, Download, Radio, RefreshCw, ShieldCheck } from 'lucide-react';
import { displayDay } from '../shared/dates';
import type { Activity } from '../shared/model';
import { formattedInstant, PageTitle, PanelHead } from './components';
import { api, useApp } from './data';

function download(data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `ritmo-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Settings() {
  const { status, sync, syncing, notify, measurements, races, workouts, settings } = useApp();
  const [exporting, setExporting] = useState(false);
  const demo = status?.mode === 'demo';
  const date = (value: string | null | undefined) => value ? displayDay(value, { dateStyle: 'medium' }) : '—';
  async function exportData() {
    setExporting(true);
    try {
      const activities: Activity[] = [];
      const wellness: unknown[] = [];
      let offset: number | null = 0;
      do {
        const result: { items: Activity[]; next: number | null } = await api(`/activities?limit=50&offset=${offset}`);
        activities.push(...result.items); offset = result.next;
      } while (offset != null);
      let to: string | null | undefined;
      if (!demo) do {
        const result: { items: unknown[]; next: string | null } = await api(`/export/wellness${to ? `?to=${to}` : ''}`);
        wellness.push(...result.items); to = result.next;
      } while (to);
      download({ format: 'ritmo-v1', mode: status?.mode, snapshot: new Date().toISOString(), activities, wellness, measurements, races, workouts, settings });
      notify('Exportação pronta.');
    } catch (error) { notify((error as Error).message); } finally { setExporting(false); }
  }
  return <>
    <PageTitle title="Configurações" subtitle="Integrações, cobertura do histórico e exportação de dados." />
    <section className="panel padded settings-panel">
      <PanelHead title="Garmin Connect" subtitle={status?.state} action={<button className="button" disabled={!status?.garmin || syncing} onClick={() => sync().then(notify).catch((error: Error) => notify(error.message, 'error'))}><RefreshCw size={16} className={syncing ? 'spin' : ''} /> Sincronizar agora</button>} />
      <dl className="setting-list"><div><dt><Radio size={16} /> Modo</dt><dd>{demo ? 'Demonstração' : 'Dados reais'}</dd></div><div><dt>Última tentativa</dt><dd>{formattedInstant(status?.lastAttempt ?? null)}</dd></div>
        <div><dt>Último lote salvo</dt><dd>{formattedInstant(status?.lastSuccess ?? null)}</dd></div><div><dt>Atividades disponíveis</dt><dd>{status?.activities ?? '—'}</dd></div>
        <div><dt>Cobertura das atividades</dt><dd>{date(status?.oldest)} a {date(status?.latest)}</dd></div><div><dt>Histórico consultado até</dt><dd>{date(status?.historyThrough)}</dd></div><div><dt>Escritas estimadas da sincronização hoje</dt><dd>{status?.rowsToday ?? 0}</dd></div></dl>
      <p className="muted-note">{demo ? 'Os registros de demonstração ficam neste navegador. A configuração do modo real é feita no Worker.' : 'A sincronização automática avança um lote por execução e preserva os dados já salvos.'}</p>
    </section>
    <section className="panel padded settings-panel">
      <PanelHead title="Histórico e backup" subtitle="Atividades, saúde, medições e ciclos de preparação" action={<button className="button primary" disabled={exporting} onClick={exportData}><Download size={17} />{exporting ? 'Preparando…' : 'Exportar JSON'}</button>} />
      <div className="setting-callout"><span className="icon-tile violet"><Database size={18} /></span><p>O arquivo exportado é uma cópia portátil. Para restaurar toda a base, use o backup SQL descrito no README do projeto.</p></div>
    </section>
    <section className="panel padded settings-panel"><PanelHead title="Privacidade" /><div className="setting-callout"><span className="icon-tile green"><ShieldCheck size={18} /></span><p>O Ritmo exige a senha do proprietário para abrir o painel. A chave Garmin permanece no servidor.</p></div></section>
  </>;
}
