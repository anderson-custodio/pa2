const PBKDF2_ITERATIONS = 600_000;
const FORMAT = 'v1';

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/**
 * Derives the couple's AES-GCM key from the shared passphrase. The salt is the shared account id, so both devices
 * get the same key without storing any salt in the cloud. The key is non-extractable: it can be kept in IndexedDB
 * without the passphrase ever being persisted.
 */
export async function deriveKey(passphrase: string, accountId: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: new TextEncoder().encode(`pa2:${accountId}`), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(value));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data));
  return `${FORMAT}.${toB64(iv)}.${toB64(ct)}`;
}

export class WrongPassphraseError extends Error {
  constructor() {
    super('Senha de cifra incorreta: não foi possível ler os dados da nuvem.');
  }
}

export async function decryptJson<T>(key: CryptoKey, payload: string): Promise<T> {
  const [format, iv, ct] = payload.split('.');
  if (format !== FORMAT || !iv || !ct) throw new Error('Formato de dado sincronizado desconhecido.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct));
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    throw new WrongPassphraseError();
  }
}

/** Stable content hash used to detect local changes since the last sync (key order does not matter). */
export async function contentHash(value: unknown): Promise<string> {
  const canonical = JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v
  );
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)));
  return toB64(digest);
}
