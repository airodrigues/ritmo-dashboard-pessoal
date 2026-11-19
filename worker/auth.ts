import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { authMessage, decodeBytes, encodeBytes, passwordConfig, tokenPattern } from '../shared/auth';

export interface AuthEnv { DB: D1Database; RITMO_AUTH?: string }
const lifetime = 12 * 60 * 60;
const attemptWindow = 15 * 60;
const publicPaths = new Set(['/api/auth/session', '/api/auth/login', '/api/auth/logout']);
export const isAuthPath = (path: string) => publicPaths.has(path);
const epoch = () => Math.floor(Date.now() / 1000);
const local = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
const cookieOptions = (url: URL) => ({ path: '/', httpOnly: true, secure: url.protocol === 'https:', sameSite: 'Strict' as const });
const cookieName = (url: URL) => url.protocol === 'https:' ? '__Host-ritmo_session' : 'ritmo_session_local';
const digest = async (value: string) => encodeBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

export function allowsAuth(url: URL) { return url.protocol === 'https:' || local(url); }

export async function checkSession(env: AuthEnv, url: URL, value: string | undefined) {
  const config = passwordConfig(env.RITMO_AUTH);
  if (!config || !allowsAuth(url) || !value || !tokenPattern.test(value)) return null;
  return env.DB.prepare('SELECT expires_at FROM auth_sessions WHERE digest=? AND password_version=? AND expires_at>?')
    .bind(await digest(value), config.salt, epoch()).first<number>('expires_at');
}

export const sessionCookie = (url: URL) => cookieName(url);

const auth = new Hono<{ Bindings: AuthEnv }>();
auth.get('/session', async (c) => {
  const url = new URL(c.req.url);
  const config = passwordConfig(c.env.RITMO_AUTH);
  if (!allowsAuth(url)) return c.json({ error: 'Abra o Ritmo por HTTPS.' }, 403);
  const expires = await checkSession(c.env, url, getCookie(c, cookieName(url)));
  return c.json({ configured: Boolean(config), authenticated: Boolean(expires), salt: expires ? null : config?.salt ?? null, expires });
});

function countAttempt(db: D1Database, scope: string, now: number, limit: number) {
  return db.prepare(`INSERT INTO auth_attempts (scope,attempts,expires_at) VALUES (?,1,?)
    ON CONFLICT(scope) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END,
    expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at<=? OR attempts<? RETURNING attempts`)
    .bind(scope, now + attemptWindow, now, now, now, limit).first<number>('attempts');
}

auth.post('/login', async (c) => {
  const url = new URL(c.req.url);
  const config = passwordConfig(c.env.RITMO_AUTH);
  if (!allowsAuth(url)) return c.json({ error: 'Abra o Ritmo por HTTPS.' }, 403);
  if (!config) return c.json({ error: 'O acesso do proprietário ainda não foi configurado.' }, 503);

  // Only a proof and the public password version are accepted, with a bounded request size.
  const reader = c.req.raw.body?.getReader();
  if (!reader) return c.json({ error: 'Solicitação inválida.' }, 400);
  let requestBody = '';
  const decoder = new TextDecoder();
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > 512) { await reader.cancel(); return c.json({ error: 'Solicitação inválida.' }, 400); }
    requestBody += decoder.decode(part.value, { stream: true });
  }
  const payload = JSON.parse(requestBody + decoder.decode()) as { proof?: unknown; salt?: unknown } | null;
  if (typeof payload?.proof !== 'string' || !tokenPattern.test(payload.proof)) return c.json({ error: 'Solicitação inválida.' }, 400);
  if (payload.salt !== config.salt) return c.json({ error: 'A senha foi alterada. Tente entrar novamente.' }, 409);

  const now = epoch();
  const db = c.env.DB;
  const client = await digest(`ritmo-login:${config.salt}:${c.req.header('CF-Connecting-IP') ?? 'local'}`);
  const clientScope = `ip:${client}`;
  if (!await countAttempt(db, clientScope, now, 8) || !await countAttempt(db, 'all', now, 60)) {
    return c.json({ error: 'Muitas tentativas. Aguarde alguns minutos antes de tentar de novo.' }, 429, { 'Retry-After': String(attemptWindow) });
  }
  const key = await crypto.subtle.importKey('raw', decodeBytes(payload.proof), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('HMAC', key, decodeBytes(config.verifier), authMessage)) return c.json({ error: 'Senha incorreta.' }, 401);

  const old = getCookie(c, cookieName(url));
  const session = encodeBytes(crypto.getRandomValues(new Uint8Array(32)));
  const expires = now + lifetime;
  const statements = [
    db.prepare('DELETE FROM auth_sessions WHERE expires_at<=?').bind(now),
    db.prepare('DELETE FROM auth_attempts WHERE scope=? OR expires_at<=?').bind(clientScope, now),
    db.prepare('INSERT INTO auth_sessions (digest,password_version,expires_at) VALUES (?,?,?)').bind(await digest(session), config.salt, expires),
  ];
  if (old && tokenPattern.test(old)) statements.push(db.prepare('DELETE FROM auth_sessions WHERE digest=?').bind(await digest(old)));
  await db.batch(statements);
  setCookie(c, cookieName(url), session, { ...cookieOptions(url), maxAge: lifetime });
  return c.json({ configured: true, authenticated: true, salt: null, expires });
});

auth.post('/logout', async (c) => {
  const url = new URL(c.req.url);
  const cookie = getCookie(c, cookieName(url));
  if (cookie && tokenPattern.test(cookie)) await c.env.DB.prepare('DELETE FROM auth_sessions WHERE digest=?').bind(await digest(cookie)).run();
  setCookie(c, cookieName(url), '', { ...cookieOptions(url), maxAge: 0 });
  return c.json({ ok: true });
});

export { auth };
