import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPasswordConfig, passwordConfig } from '../shared/auth.ts';

const base = new URL('../.dev.vars', import.meta.url);
const variable = /^\s*RITMO_AUTH\s*=/;
const setup = process.argv[2];

async function readLocalConfig() {
  try { return await readFile(base, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

async function hidePassword(label) {
  if (!process.stdin.isTTY) throw new Error('Use um terminal interativo para alterar a senha.');
  const hidden = new Writable({ write(_chunk, _encoding, done) { done(); } });
  hidden.columns = process.stdout.columns ?? 80;
  const input = createInterface({ input: process.stdin, output: hidden, terminal: true });
  process.stdout.write(label);
  try { return await input.question(''); }
  finally { input.close(); process.stdout.write('\n'); }
}

async function main() {
  const raw = await readLocalConfig();
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  const configLine = lines.find((line) => variable.test(line));
  const localConfig = configLine?.split('=')[1]?.trim().replace(/^["']|["']$/g, '');
  if (setup === '--cloudflare') {
    if (!passwordConfig(localConfig)) throw new Error('Defina a senha local com npm run senha primeiro.');
    const cli = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
    const worker = spawn(process.execPath, [cli, 'secret', 'put', 'RITMO_AUTH'], { stdio: ['pipe', 'inherit', 'inherit'] });
    worker.stdin.end(`${localConfig}\n`);
    const [exitCode] = await once(worker, 'exit');
    if (exitCode !== 0) throw new Error('O Wrangler não conseguiu atualizar o secret.');
    return;
  }
  if (setup && setup !== '--inicial') throw new Error('Opção desconhecida.');
  if (setup === '--inicial' && passwordConfig(localConfig)) throw new Error('Já existe uma senha configurada. Use npm run senha para alterá-la.');
  const password = setup === '--inicial' ? `Ritmo-${randomBytes(9).toString('base64url')}` : await hidePassword('Nova senha do Ritmo: ');
  if (!password.trim() || new TextEncoder().encode(password).length > 512) throw new Error('Informe uma senha não vazia, de até 512 bytes.');
  if (setup !== '--inicial' && await hidePassword('Confirme a senha: ') !== password) throw new Error('As senhas digitadas não são iguais.');
  const verifier = await createPasswordConfig(password);
  const fresh = lines.filter((line) => !variable.test(line)).join('\n').replace(/\n+$/, '');
  const temporary = new URL(`../.dev.vars.${randomBytes(6).toString('hex')}.tmp`, import.meta.url);
  try {
    await writeFile(temporary, `${fresh ? `${fresh}\n` : ''}RITMO_AUTH=${verifier}\n`, { mode: 0o600, flag: 'wx' });
    await rename(temporary, base);
  } finally { await rm(temporary, { force: true }); }
  if (setup === '--inicial') console.log(`Senha inicial: ${password}`);
  else console.log('Senha local atualizada. As sessões anteriores deixam de funcionar.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
