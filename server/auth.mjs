import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { AppError } from './errors.mjs';
import * as validate from './validation.mjs';
import { transaction, writeAudit } from './database.mjs';

const N = 32768, R = 8, P = 3;
const MAX_HASHES = 2;
const MAX_QUEUE = 8;
let activeHashes = 0;
const pending = [];

async function derive(password, salt) {
  if (activeHashes >= MAX_HASHES) {
    if (pending.length >= MAX_QUEUE) throw new AppError(429, 'AUTH_BUSY', 'Huduma ya kuingia ina maombi mengi. Tafadhali jaribu tena.');
    await new Promise(resolve => pending.push(resolve));
  } else activeHashes += 1;
  try {
    return await new Promise((resolve, reject) => scrypt(password, salt, 64, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
  } finally {
    if (pending.length) pending.shift()();
    else activeHashes -= 1;
  }
}

export async function hashPassword(password) {
  validate.password(password);
  const salt = randomBytes(32);
  const key = await derive(password, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, hash) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const parts = typeof hash === 'string' ? hash.split('$') : [];
  const valid = parts.length === 6 && parts[0] === 'scrypt' && parts[1] === String(N) && parts[2] === String(R) && parts[3] === String(P) && /^[a-f0-9]{64}$/.test(parts[4]) && /^[a-f0-9]{128}$/.test(parts[5]);
  const salt = valid ? Buffer.from(parts[4], 'hex') : Buffer.alloc(32);
  const expected = valid ? Buffer.from(parts[5], 'hex') : Buffer.alloc(64);
  const actual = await derive(password, salt);
  return timingSafeEqual(actual, expected) && valid;
}

export async function createAdmin(db, values) {
  const email = validate.email(values.email);
  const name = validate.field(values.name || 'Super Admin', 'Jina', 2, 80);
  const passwordHash = await hashPassword(values.password);
  const id = randomUUID();
  const now = new Date().toISOString();
  transaction(db, () => {
    db.prepare('INSERT INTO admins (id,email,name,password_hash,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id, email, name, passwordHash, now, now);
    writeAudit(db, 'admin.created', 'Akaunti ya Super Admin imeundwa.', email);
  });
  return { id, email, name, role: 'super_admin' };
}

export function tokenHash(value) { return createHash('sha256').update(value).digest('hex'); }
export function randomToken() { return randomBytes(32).toString('base64url'); }
export function equalToken(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function userFromRow(row) { return { id: row.id, email: row.email, name: row.name, role: row.role }; }
