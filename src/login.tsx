import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Waves } from 'lucide-react';
import { passwordProof } from '../shared/auth';
import { api } from './data';
import { LoginScene } from './login-scene';
import './login.css';

type Session = { configured: boolean; authenticated: boolean; salt: string | null; expires: number | null };

export function AuthGate({ children }: { children: (logout: () => Promise<void>) => ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [serverError, setServerError] = useState('');
  const refresh = useCallback(async (signal?: AbortSignal) => {
    try { setSession(await api<Session>('/auth/session', { signal })); setServerError(''); }
    catch (error) {
      if (!signal?.aborted) { setSession(null); setServerError((error as Error).message); }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const sessionExpired = () => { setSession(null); void refresh(controller.signal); };
    void refresh(controller.signal);
    window.addEventListener('ritmo:session-expired', sessionExpired);
    return () => { controller.abort(); window.removeEventListener('ritmo:session-expired', sessionExpired); };
  }, [refresh]);

  useEffect(() => {
    if (!session?.authenticated || session.expires == null) return;
    const expires = session.expires * 1000;
    const deadline = window.setTimeout(() => { setSession(null); void refresh(); }, Math.max(0, expires - Date.now()));
    const check = () => { if (Date.now() >= expires) { setSession(null); void refresh(); } };
    window.addEventListener('focus', check);
    return () => { window.clearTimeout(deadline); window.removeEventListener('focus', check); };
  }, [refresh, session]);

  async function login(password: string) {
    if (!crypto.subtle) throw new Error('Abra o Ritmo pelo endereço HTTPS ou pelo localhost.');
    const current = await api<Session>('/auth/session');
    if (current.authenticated) { setSession(current); return; }
    if (!current.salt) throw new Error('O acesso do proprietário ainda não foi configurado.');
    const proof = await passwordProof(password, current.salt);
    const next = await api<Session>('/auth/login', { method: 'POST', body: JSON.stringify({ proof, salt: current.salt }) });
    setSession(next);
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setSession(null);
    await refresh();
  }

  if (session?.authenticated) return children(logout);
  return <Login busy={!session && !serverError} configured={session?.configured ?? false} serverError={serverError} login={login} retry={() => void refresh()} />;
}

function Login({ busy, configured, serverError, login, retry }: { busy: boolean; configured: boolean; serverError: string; login: (value: string) => Promise<void>; retry: () => void }) {
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || pending || !configured) return;
    setPending(true); setError('');
    try { await login(password); }
    catch (failure) { setError((failure as Error).message); }
    finally { setPending(false); }
  }

  return <main className="entry">
    <section className="entry-scene" aria-labelledby="entry-headline">
      <LoginScene />
      <div className="entry-brand"><span><Waves size={25} strokeWidth={2.3} /></span><strong>ritmo<b>.</b></strong></div>
      <div className="entry-copy"><h1 id="entry-headline">Tudo em<br />seu <em>ritmo.</em></h1>
        <p>Seus treinos, suas provas e sua evolução em um só lugar.</p></div>
    </section>
    <section className="entry-access" aria-labelledby="entry-form-title">
      <div className="entry-form-wrap">
        <div className="entry-lock" aria-hidden="true"><LockKeyhole size={22} strokeWidth={1.65} /></div>
        <h2 id="entry-form-title">Entrar no Ritmo</h2><p>Digite a senha do seu espaço pessoal.</p>
        <form onSubmit={submit} className="entry-form">
          <label htmlFor="entry-password">Senha</label>
          <div className="entry-password"><input autoComplete="current-password" id="entry-password" name="password" placeholder="Digite sua senha"
            type={shown ? 'text' : 'password'} value={password} maxLength={512} required onChange={(event) => { setPassword(event.target.value); if (error) setError(''); }} />
            <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Ocultar senha' : 'Mostrar senha'}>{shown ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
          {error && <div className="entry-error" role="alert">{error}</div>}
          {!busy && !configured && !serverError && <div className="entry-error" role="status">O acesso do proprietário ainda não foi configurado.</div>}
          {serverError && <div className="entry-error" role="alert">{serverError} <button type="button" onClick={retry}>Tentar novamente</button></div>}
          <button type="submit" className="entry-submit" disabled={pending || busy || !configured}>{(pending || busy) && <LoaderCircle size={17} className="spin" />}{pending ? 'Entrando…' : busy ? 'Verificando acesso…' : 'Entrar'}</button>
        </form>
      </div>
    </section>
  </main>;
}
