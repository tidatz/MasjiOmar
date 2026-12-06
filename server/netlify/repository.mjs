import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.mjs';

export async function first(db, sql, params = []) { return (await db.query(sql, params)).rows[0] || null; }
export async function station(db) {
  const row = await first(db, 'SELECT value FROM settings WHERE key=$1', ['station']);
  if (!row) throw new AppError(503, 'DATABASE_NOT_READY', 'Huduma inaandaliwa. Tafadhali jaribu tena baadaye.');
  return typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
}
export function user(row) { return { id: row.id, email: row.email, name: row.name, role: row.role }; }
export function scheduleRow(row) {
  return { id: row.id, title: row.title, speaker: row.speaker, start: row.start, end: row.end, recurrence: row.recurrence, weekdays: typeof row.weekdays === 'string' ? JSON.parse(row.weekdays) : row.weekdays, date: row.date, enabled: Boolean(row.enabled), createdAt: row.created_at, updatedAt: row.updated_at };
}
export function commentRow(row, publicOnly = false) {
  const result = { id: row.id, name: row.name, text: row.text, createdAt: row.created_at };
  if (!publicOnly) Object.assign(result, { status: row.status, updatedAt: row.updated_at });
  return result;
}
export async function audit(db, action, detail, actor) {
  await db.query('INSERT INTO audit (id,action,detail,actor,created_at) VALUES ($1,$2,$3,$4,$5)', [randomUUID(), action, detail, actor, new Date().toISOString()]);
}
export async function auditEntries(db, limit = 30) {
  return (await db.query('SELECT id,action,detail,actor,created_at FROM audit ORDER BY created_at DESC,seq DESC LIMIT $1', [limit])).rows.map(row => ({ id: row.id, action: row.action, detail: row.detail, actor: row.actor, createdAt: row.created_at }));
}
export function stationDate(timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const result = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${result.year}-${result.month}-${result.day}`;
}
