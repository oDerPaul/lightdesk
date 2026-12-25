import crypto from 'node:crypto';
import { promisify } from 'node:util';

export const DEFAULT_SECRET = '1234';
// Asynchronous on purpose: the synchronous variant blocks ~50 ms, i.e. two DMX frames.
const scrypt = promisify(crypto.scrypt);

export async function hashSecret(type, secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { type, salt, hash: (await scrypt(secret, salt, 32)).toString('hex') };
}

export const defaultAuth = () => {
  const salt = crypto.randomBytes(16).toString('hex');
  return { type: 'pin', salt, hash: crypto.scryptSync(DEFAULT_SECRET, salt, 32).toString('hex'), isDefault: true };
};

export function parseAuth(v) {
  if (!['pin', 'pattern'].includes(v?.type) || !/^[0-9a-f]{32}$/.test(v.salt) || !/^[0-9a-f]{64}$/.test(v.hash)) {
    throw new Error('unbekanntes Format');
  }
  return { type: v.type, salt: v.salt, hash: v.hash, isDefault: v.isDefault === true };
}

/** Lets a device stay signed in. Becomes invalid as soon as the key is changed. */
export const accessToken = (key) => crypto.createHmac('sha256', key.hash).update('lightdesk-device').digest('hex');

export function sameText(a, b) {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** A pattern is the visited dots of a 3x3 grid (1-9, each once), a PIN is 4-8 digits. */
export function assertSecret(type, secret) {
  if (type === 'pin' && /^\d{4,8}$/.test(secret)) return;
  if (type === 'pattern' && /^[1-9]{4,9}$/.test(secret) && new Set(secret).size === secret.length) return;
  throw new Error(type === 'pin' ? 'PIN: 4 bis 8 Ziffern' : 'Muster: mindestens 4 verschiedene Punkte');
}

/**
 * Checks secrets and throttles guessing per address: a guest who tries PINs must
 * not be able to lock out the technician.
 */
export class Gatekeeper {
  constructor(auth, now = Date.now) {
    this.auth = auth;
    this.now = now;
    this.addresses = new Map();
  }

  async check(secret, address = '') {
    if (this.addresses.size > 1000) this.addresses.clear();
    const a = this.addresses.get(address) ?? { fails: 0, lockedUntil: 0 };
    this.addresses.set(address, a);
    const wait = a.lockedUntil - this.now();
    if (wait > 0) return { ok: false, wait };
    // Count before computing, otherwise parallel requests would get free guesses.
    if (++a.fails > 5) {
      a.fails = 0;
      a.lockedUntil = this.now() + 30_000;
      return { ok: false, wait: 30_000 };
    }
    if (typeof secret !== 'string' || secret.length > 16) return { ok: false, wait: 0 };
    const ok = crypto.timingSafeEqual(await scrypt(secret, this.auth.salt, 32), Buffer.from(this.auth.hash, 'hex'));
    if (ok) a.fails = 0;
    return { ok, wait: 0 };
  }
}
