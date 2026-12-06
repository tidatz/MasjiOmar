// Pure Node crypto: this module deliberately imports no SQLite or filesystem code.
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { AppError } from '../errors.mjs';
import { password as validatePassword } from '../validation.mjs';

const N = 32768, R = 8, P = 3;
let activeHashes = 0;
const waiting = [];

async function derive(value, salt) {
  if (activeHashes >= 2) {
    if (waiting.length >= 8) throw new AppError(429, 'AUTH_BUSY', 'Huduma ya kuingia ina maombi mengi. Jaribu tena kidogo baadaye.');
    await new Promise(resolve => waiting.push(resolve));
  } else activeHashes += 1;
  try {
    return await new Promise((resolve, reject) => scrypt(value, salt, 64, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
  } finally {
    if (waiting.length) waiting.shift()();
    else activeHashes -= 1;
  }
}

export async function hashPassword(value) {
  validatePassword(value);
  const salt = randomBytes(32);
  const key = await derive(value, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(value, hash) {
  if (typeof value !== 'string' || value.length > 128) return false;
  const pieces = typeof hash === 'string' ? hash.split('$') : [];
  const valid = pieces.length === 6 && pieces[0] === 'scrypt' && pieces[1] === String(N) && pieces[2] === String(R) && pieces[3] === String(P) && /^[a-f0-9]{64}$/.test(pieces[4]) && /^[a-f0-9]{128}$/.test(pieces[5]);
  const salt = valid ? Buffer.from(pieces[4], 'hex') : Buffer.alloc(32);
  const expected = valid ? Buffer.from(pieces[5], 'hex') : Buffer.alloc(64);
  const actual = await derive(value, salt);
  return timingSafeEqual(actual, expected) && valid;
}

export function randomToken() { return randomBytes(32).toString('base64url'); }
export function digest(value) { return createHash('sha256').update(value).digest('hex'); }
export function csrfForToken(value) { return createHash('sha256').update(`MasjiOmar:csrf:v1:${value}`).digest('base64url'); }
export function constantEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function setupSecretValid(value) {
  return typeof value === 'string' && value.length >= 32 && value.length <= 512 && !/[\u0000-\u0020\u007f]/.test(value) && new Set(value).size >= 8;
}
