export const passwordIterations = 600_000;
export const authMessage = new TextEncoder().encode('ritmo-owner-password-v1');
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const saltPattern = /^[A-Za-z0-9_-]{22}$/;

export function encodeBytes(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBytes(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
}

export function passwordConfig(value: string | undefined) {
  const [version, salt, verifier, extra] = value?.split('.') ?? [];
  return version === 'v1' && saltPattern.test(salt ?? '') && tokenPattern.test(verifier ?? '') && extra === undefined ? { salt, verifier } : null;
}

export async function passwordProof(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const proof = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: decodeBytes(salt), iterations: passwordIterations, hash: 'SHA-256' }, key, 256);
  return encodeBytes(new Uint8Array(proof));
}

export async function createPasswordConfig(password: string, salt = encodeBytes(crypto.getRandomValues(new Uint8Array(16)))) {
  const proof = await passwordProof(password, salt);
  const key = await crypto.subtle.importKey('raw', decodeBytes(proof), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const verifier = await crypto.subtle.sign('HMAC', key, authMessage);
  return `v1.${salt}.${encodeBytes(new Uint8Array(verifier))}`;
}
