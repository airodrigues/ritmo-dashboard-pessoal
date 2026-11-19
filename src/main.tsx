import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowUpRight, Check, ChevronRight, CircleAlert, CloudSun, Flag, LayoutGrid, LogOut, Menu, RefreshCw, Scale, Settings2, Waves, X } from 'lucide-react';
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource-variable/geist';
import './style.css';
import { Empty, Loading } from './components';
import { AppDataProvider, useApp } from './data';
import { AuthGate } from './login';

const Dashboard = lazy(() => import('./dashboard').then((module) => ({ default: module.Dashboard })));
const Activities = lazy(() => import('./activities').then((module) => ({ default: module.Activities })));
const ActivityDetail = lazy(() => import('./activities').then((module) => ({ default: module.ActivityDetail })));
const Races = lazy(() => import('./races').then((module) => ({ default: module.Races })));
const RaceDetail = lazy(() => import('./races').then((module) => ({ default: module.RaceDetail })));
const Measurements = lazy(() => import('./measurements').then((module) => ({ default: module.Measurements })));
const WeatherPage = lazy(() => import('./weather').then((module) => ({ default: module.WeatherPage })));
const Settings = lazy(() => import('./settings').then((module) => ({ default: module.Settings })));

const sections = [
  { path: '/', label: 'Visão geral', icon: LayoutGrid },
  { path: '/atividades', label: 'Atividades', icon: Activity },
  { path: '/provas', label: 'Provas', icon: Flag },
  { path: '/composicao', label: 'Composição corporal', icon: Scale },
  { path: '/clima', label: 'Clima', icon: CloudSun },
] as const;

function Layout({ logout }: { logout: () => Promise<void> }) {
  const location = useLocation();
  const { status, error, recordsError, refresh, sync, syncing, toast, notify } = useApp();
  const [menu, setMenu] = useState(false);
  const current = sections.find((item) => item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path));
  const demo = status?.mode === 'demo';
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  return <div className="shell">
    <a className="skip" href="#conteudo">Ir para o conteúdo</a>
    <aside className={`sidebar ${menu ? 'sidebar-open' : ''}`} aria-label="Menu principal">
      <Link to="/" className="brand" onClick={() => setMenu(false)}><span className="brand-logo"><Waves size={24} strokeWidth={2.4} /></span><span><strong>ritmo<span className="brand-dot">.</span></strong><small>Dashboard pessoal</small></span></Link>
      <nav className="main-nav" aria-label="Desempenho">
        <span className="nav-heading">Desempenho</span>
        {sections.map(({ path, label, icon: Icon }) => <NavLink to={path} end={path === '/'} key={path} onClick={() => setMenu(false)}><Icon size={19} strokeWidth={1.8} /><span>{label}</span></NavLink>)}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/configuracoes" className="settings-link" onClick={() => setMenu(false)}><Settings2 size={18} /><span>Configurações</span></NavLink>
        <div className="sidebar-lock"><span className="sidebar-avatar">R</span><div><strong>Espaço pessoal</strong><small>{demo ? 'Ambiente de demonstração' : 'Acesso privado'}</small></div></div>
      </div>
    </aside>
    {menu && <button className="mobile-backdrop" onClick={() => setMenu(false)} aria-label="Fechar menu" />}
    <div className="workspace">
      <header className="topbar">
        <button className="icon-button menu-toggle" aria-expanded={menu} aria-label={menu ? 'Fechar menu' : 'Abrir menu'} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button>
        <div className="breadcrumb"><span>{location.pathname === '/configuracoes' ? 'Painel' : 'Desempenho'}</span><ChevronRight size={14} /><strong>{current?.label ?? 'Configurações'}</strong></div>
        <div className="header-controls">
          {status && <Link to="/configuracoes" className={`mode-badge ${demo || !status.lastSuccess ? 'demo-mode' : ''}`} title={status.state}><i /> {demo ? 'Demonstração' : status.garmin && status.lastSuccess ? 'Garmin conectado' : 'Garmin pendente'}</Link>}
          {demo ? <Link className="button header-sync" to="/configuracoes"><ArrowUpRight size={16} /><span>Integrações</span></Link> : <button className="button header-sync" title="Sincronizar Garmin" disabled={!status?.garmin || syncing} onClick={() => sync().then(notify).catch((err: Error) => notify(err.message, 'error'))}><RefreshCw size={15} className={syncing ? 'spin' : ''} /><span>{syncing ? 'Sincronizando…' : 'Sincronizar'}</span></button>}
          <button type="button" className="icon-button" aria-label="Sair" title="Sair" onClick={() => logout().catch((err: Error) => notify(err.message, 'error'))}><LogOut size={16} /></button>
        </div>
      </header>
      <main className="main" id="conteudo" tabIndex={-1}>
        {!status ? error ? <div className="panel"><Empty title="O painel não pôde ser aberto" text={error} action={<button className="button" onClick={refresh}>Tentar novamente</button>} /></div> : <Loading label="Abrindo painel…" /> : <>
          {recordsError && <div className="banner" role="status">Os registros pessoais estão temporariamente indisponíveis. <button className="text-link" onClick={refresh}>Tentar novamente</button></div>}
          <Suspense fallback={<Loading />}><Routes>
            <Route index element={<Dashboard />} /><Route path="atividades" element={<Activities />} /><Route path="atividades/:id" element={<ActivityDetail />} />
            <Route path="provas" element={<Races />} /><Route path="provas/:id" element={<RaceDetail key={location.pathname} />} /><Route path="composicao" element={<Measurements />} />
            <Route path="clima" element={<WeatherPage />} /><Route path="configuracoes" element={<Settings />} />
            <Route path="*" element={<div className="panel"><Empty title="Página não encontrada" action={<Link className="button" to="/">Voltar à visão geral</Link>} /></div>} />
          </Routes></Suspense>
        </>}
      </main>
    </div>
    {toast && <div className={`toast${toast.kind === 'error' ? ' toast-error' : ''}`} role={toast.kind === 'error' ? 'alert' : 'status'}>{toast.kind === 'error' ? <CircleAlert size={17} /> : <Check size={17} />}<span>{toast.message}</span><button className="icon-button bare" aria-label="Fechar notificação" onClick={() => notify('')}><X size={15} /></button></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><AuthGate>{(logout) => <AppDataProvider><Layout logout={logout} /></AppDataProvider>}</AuthGate></BrowserRouter></StrictMode>);
