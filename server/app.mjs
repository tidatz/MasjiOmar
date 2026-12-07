import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { openDatabase, getStation, writeAudit, transaction, scheduleRow, commentRow, auditRows } from './database.mjs';
import { verifyPassword, hashPassword, randomToken, tokenHash, equalToken, userFromRow } from './auth.mjs';
import { AppError, badRequest, notFound } from './errors.mjs';
import * as validate from './validation.mjs';

const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const MAX_BODY_BYTES = 32768;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json'
};

function json(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' });
  res.end(body);
}

async function readJson(req) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] || '')) throw new AppError(415, 'JSON_REQUIRED', 'Tumia Content-Type ya application/json.');
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) { req.resume(); throw new AppError(413, 'BODY_TOO_LARGE', 'Taarifa ulizotuma zimezidi ukubwa unaoruhusiwa.'); }
  let size = 0;
  const chunks = [];
  return await new Promise((resolveBody, reject) => {
    let failed = false;
    req.on('data', chunk => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { failed = true; chunks.length = 0; reject(new AppError(413, 'BODY_TOO_LARGE', 'Taarifa ulizotuma zimezidi ukubwa unaoruhusiwa.')); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      try { resolveBody(validate.object(JSON.parse(Buffer.concat(chunks).toString('utf8')))); }
      catch (error) { reject(error instanceof AppError ? error : badRequest('JSON uliyotuma haijasomeka.')); }
    });
    req.on('aborted', () => reject(badRequest('Ombi limekatika kabla ya kukamilika.')));
    req.on('error', reject);
  });
}

function dateInZone(timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function createApp(options = {}) {
  const db = openDatabase(options.dbPath || resolve(PROJECT_ROOT, 'data/masjiomar.sqlite'));
  const publicDir = resolve(options.publicDir || resolve(PROJECT_ROOT, 'public'));
  const secureCookies = options.secureCookies ?? process.env.NODE_ENV === 'production';
  const cookieName = secureCookies ? '__Host-masjiomar_session' : 'masjiomar_session';
  const ttl = options.sessionTtlMs ?? 8 * 60 * 60 * 1000;
  const idleTtl = options.sessionIdleMs ?? Math.min(ttl, 30 * 60 * 1000);
  const limits = { loginMax: 8, loginWindowMs: 15 * 60 * 1000, commentMax: 5, commentWindowMs: 60 * 1000, ...options.rateLimits };
  let closed = false;

  function headers(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self' https:; connect-src 'self'; frame-src https://masjidomari.netlify.app/radio-player; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  function expectedOrigin(req) {
    if (options.publicOrigin) return options.publicOrigin;
    // Only the development entry point permits a host-derived origin.
    return `http://${req.headers.host || 'localhost'}`;
  }
  function requireOrigin(req) {
    if (req.headers.origin !== expectedOrigin(req)) throw new AppError(403, 'ORIGIN_DENIED', 'Ombi hili halijatoka kwenye tovuti inayoruhusiwa.');
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError(403, 'ORIGIN_DENIED', 'Ombi hili halijatoka kwenye tovuti inayoruhusiwa.');
  }
  function clientAddress(req) {
    if (options.trustProxy === true) {
      // Trust only a directly connected, controlled reverse proxy. Taking the
      // final hop prevents accepting a client-prepended X-Forwarded-For value.
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim();
      if (isIP(forwarded)) return forwarded;
    }
    return req.socket.remoteAddress || 'unknown';
  }
  function consumeRate(key, max, windowMs) {
    const now = Date.now();
    const hashedKey = tokenHash(key);
    const result = transaction(db, () => {
      const row = db.prepare('SELECT count,expires_at FROM rate_limits WHERE key=?').get(hashedKey);
      if (!row || row.expires_at <= now) {
        db.prepare('INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,expires_at=excluded.expires_at').run(hashedKey, now + windowMs);
        return { count: 1, expiresAt: now + windowMs };
      }
      db.prepare('UPDATE rate_limits SET count=count+1 WHERE key=?').run(hashedKey);
      return { count: row.count + 1, expiresAt: row.expires_at };
    });
    if (result.count > max) {
      const error = new AppError(429, 'RATE_LIMITED', 'Umetuma maombi mengi. Subiri kidogo kisha ujaribu tena.');
      error.retryAfter = Math.max(1, Math.ceil((result.expiresAt - now) / 1000));
      throw error;
    }
  }
  function setCookie(res, token, clear = false) {
    res.setHeader('Set-Cookie', `${cookieName}=${clear ? '' : token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? '0' : Math.max(1, Math.floor(ttl / 1000))}${secureCookies ? '; Secure' : ''}`);
  }
  function cookieToken(req) {
    const pairs = String(req.headers.cookie || '').split(';').map(item => item.trim());
    const matched = pairs.filter(item => item.startsWith(`${cookieName}=`));
    if (matched.length !== 1) return '';
    const value = matched[0].slice(cookieName.length + 1);
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
  }
  function session(req) {
    const token = cookieToken(req);
    if (!token) return null;
    const hash = tokenHash(token);
    const row = db.prepare('SELECT s.*,a.id,a.email,a.name,a.role FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=?').get(hash);
    if (!row) return null;
    if (row.expires_at <= Date.now() || row.last_seen_at + idleTtl <= Date.now()) { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash); return null; }
    if (Date.now() - row.last_seen_at > Math.min(60000, idleTtl / 4)) db.prepare('UPDATE sessions SET last_seen_at=? WHERE token_hash=?').run(Date.now(), hash);
    return { row, user: userFromRow(row), csrfToken: row.csrf_token, hash };
  }
  function requireSession(req, write = false) {
    const current = session(req);
    if (!current || current.user.role !== 'super_admin') throw new AppError(401, 'AUTH_REQUIRED', 'Tafadhali ingia kwenye akaunti ya Super Admin.');
    if (write && !equalToken(req.headers['x-csrf-token'], current.csrfToken)) throw new AppError(403, 'CSRF_DENIED', 'Uthibitisho wa ombi umeisha. Ingia tena kisha ujaribu.');
    return current;
  }
  function loginResponse(current) { return { authenticated: true, user: current.user, csrfToken: current.csrfToken }; }
  function allSchedule() { return db.prepare('SELECT * FROM schedule ORDER BY start ASC,created_at ASC').all().map(scheduleRow); }
  function commentById(id) { const row = db.prepare('SELECT * FROM comments WHERE id=?').get(id); if (!row) throw notFound(); return row; }

  function pinnedComment() {
    return db.prepare("SELECT c.* FROM comments c JOIN settings s ON c.id=json_extract(s.value, '$') WHERE s.key='pinned_comment' AND c.status='approved'").get();
  }
  function clearCommentPin(id) {
    db.prepare("DELETE FROM settings WHERE key='pinned_comment' AND json_extract(value, '$')=?").run(id);
  }

  async function route(req, res) {
    headers(res);
    let url;
    try { url = new URL(req.url, 'http://internal'); }
    catch { throw badRequest('Anwani ya ombi si sahihi.'); }
    const pathname = url.pathname;
    const method = req.method;
    const writes = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (pathname.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
      if (writes) requireOrigin(req);
      if (method === 'GET' && pathname === '/api/health') return json(res, 200, { ok: true });
      if (method === 'GET' && pathname === '/api/station') return json(res, 200, { station: getStation(db), serverTime: new Date().toISOString() });
      if (method === 'GET' && pathname === '/api/schedule') {
        const station = getStation(db);
        const date = url.searchParams.get('date') || dateInZone(station.timezone);
        if (!validate.realDate(date)) throw badRequest('Tarehe ya ratiba si halali.');
        const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();
        const entries = allSchedule().filter(item => item.enabled && (item.recurrence === 'daily' || (item.recurrence === 'date' && item.date === date) || (item.recurrence === 'weekly' && item.weekdays.includes(weekday))));
        return json(res, 200, { date, timezone: station.timezone, entries });
      }
      if (method === 'GET' && pathname === '/api/comments') {
        const limit = validate.boundedInteger(url.searchParams.get('limit'), 30, 1, 100);
        const cursor = validate.commentCursor(url.searchParams.get('before'));
        const pinned = pinnedComment();
        const rows = db.prepare(`SELECT * FROM comments WHERE status='approved' AND id<>?
          ${cursor ? 'AND (created_at,id)<(?,?)' : ''} ORDER BY created_at DESC,id DESC LIMIT ?`)
          .all(pinned?.id || '', ...(cursor ? [cursor.date, cursor.id] : []), limit + 1);
        const last = rows[limit - 1];
        const total = db.prepare("SELECT COUNT(*) AS count FROM comments WHERE status='approved'").get().count;
        return json(res, 200, {
          pinned: commentRow(pinned, true),
          comments: rows.slice(0, limit).map(row => commentRow(row, true)),
          total,
          next: rows.length > limit ? `${last.created_at}|${last.id}` : null
        });
      }
      if (method === 'POST' && pathname === '/api/comments') {
        consumeRate(`comment:ip:${clientAddress(req)}`, limits.commentMax, limits.commentWindowMs);
        const input = await readJson(req);
        if (!getStation(db).commentsOpen) throw new AppError(403, 'COMMENTS_CLOSED', 'Maoni yamefungwa kwa sasa.');
        if (input.website) throw badRequest('Ombi la maoni halijakubaliwa.');
        const name = validate.field(input.name, 'Jina lako', 2, 60);
        const text = validate.field(input.text, 'Maoni', 3, 600);
        const now = new Date().toISOString();
        db.prepare("INSERT INTO comments (id,name,text,status,created_at,updated_at) VALUES (?,?,?,'approved',?,?)").run(randomUUID(), name, text, now, now);
        return json(res, 201, { status: 'approved' });
      }
      if (method === 'GET' && pathname === '/api/auth/session') {
        const current = session(req);
        return json(res, 200, current ? loginResponse(current) : { authenticated: false });
      }
      if (method === 'POST' && pathname === '/api/auth/login') {
        consumeRate(`login:ip:${clientAddress(req)}`, limits.loginMax, limits.loginWindowMs);
        const input = await readJson(req);
        const email = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 255) : '';
        if (typeof input.password !== 'string' || input.password.length > 128 || !email || email.length > 254) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
        consumeRate(`login:account:${email}`, limits.loginMax, limits.loginWindowMs);
        const admin = db.prepare('SELECT * FROM admins WHERE email=?').get(email);
        const valid = await verifyPassword(input.password, admin?.password_hash);
        if (!valid || !admin) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
        const token = randomToken();
        const csrfToken = randomToken();
        const now = Date.now();
        transaction(db, () => {
          const latest = db.prepare('SELECT password_hash FROM admins WHERE id=?').get(admin.id);
          if (!latest || latest.password_hash !== admin.password_hash) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
          const old = cookieToken(req);
          if (old) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(old));
          db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);
          db.prepare('INSERT INTO sessions (token_hash,admin_id,csrf_token,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?,?)').run(tokenHash(token), admin.id, csrfToken, now, now, now + ttl);
          writeAudit(db, 'auth.login', 'Super Admin ameingia.', admin.email);
        });
        setCookie(res, token);
        return json(res, 200, { authenticated: true, user: userFromRow(admin), csrfToken });
      }
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const current = requireSession(req, true);
        transaction(db, () => { db.prepare('DELETE FROM sessions WHERE token_hash=?').run(current.hash); writeAudit(db, 'auth.logout', 'Super Admin ametoka.', current.user.email); });
        setCookie(res, '', true);
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && pathname === '/api/auth/password') {
        const current = requireSession(req, true);
        consumeRate(`password:${current.user.id}`, 5, 15 * 60 * 1000);
        const input = await readJson(req);
        validate.password(input.newPassword);
        const admin = db.prepare('SELECT * FROM admins WHERE id=?').get(current.user.id);
        if (!await verifyPassword(input.currentPassword, admin.password_hash)) throw new AppError(400, 'CURRENT_PASSWORD_INVALID', 'Nenosiri la sasa si sahihi.');
        const hash = await hashPassword(input.newPassword);
        transaction(db, () => {
          const liveSession = db.prepare('SELECT token_hash FROM sessions WHERE token_hash=?').get(current.hash);
          if (!liveSession) throw new AppError(401, 'AUTH_REQUIRED', 'Tafadhali ingia tena kwenye akaunti yako.');
          const changed = db.prepare('UPDATE admins SET password_hash=?,updated_at=? WHERE id=? AND password_hash=?').run(hash, new Date().toISOString(), admin.id, admin.password_hash);
          if (changed.changes !== 1) throw new AppError(409, 'ACCOUNT_CHANGED', 'Akaunti imebadilishwa. Ingia tena kisha ujaribu.');
          db.prepare('DELETE FROM sessions WHERE admin_id=?').run(admin.id);
          writeAudit(db, 'auth.password_changed', 'Nenosiri limebadilishwa na sessions zimefungwa.', admin.email);
        });
        setCookie(res, '', true);
        return json(res, 200, { ok: true });
      }

      if (pathname.startsWith('/api/admin/')) {
        const current = requireSession(req, writes);
        if (method === 'GET' && pathname === '/api/admin/overview') {
          const counts = db.prepare('SELECT status,COUNT(*) AS count FROM comments GROUP BY status').all();
          const tally = Object.fromEntries(counts.map(item => [item.status, item.count]));
          const stats = { approvedComments: tally.approved || 0, pendingComments: tally.pending || 0, rejectedComments: tally.rejected || 0, scheduleEntries: db.prepare('SELECT COUNT(*) AS count FROM schedule').get().count };
          const recentComments = db.prepare('SELECT * FROM comments ORDER BY created_at DESC,rowid DESC LIMIT 5').all().map(row => commentRow(row));
          return json(res, 200, { stats, station: getStation(db), recentComments, audit: auditRows(db, 8) });
        }
        if (method === 'GET' && pathname === '/api/admin/station') return json(res, 200, { station: getStation(db) });
        if (method === 'PUT' && pathname === '/api/admin/station') {
          const station = validate.station(await readJson(req));
          transaction(db, () => {
            db.prepare("UPDATE settings SET value=?,updated_at=? WHERE key='station'").run(JSON.stringify(station), new Date().toISOString());
            writeAudit(db, 'station.updated', 'Mipangilio ya redio na mada imesasishwa.', current.user.email);
          });
          return json(res, 200, { station });
        }
        if (method === 'GET' && pathname === '/api/admin/schedule') return json(res, 200, { entries: allSchedule() });
        if (method === 'POST' && pathname === '/api/admin/schedule') {
          const entry = validate.schedule(await readJson(req));
          const id = randomUUID(), now = new Date().toISOString();
          transaction(db, () => {
            db.prepare('INSERT INTO schedule (id,title,speaker,start,end,recurrence,weekdays,date,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, entry.title, entry.speaker, entry.start, entry.end, entry.recurrence, JSON.stringify(entry.weekdays), entry.date, Number(entry.enabled), now, now);
            writeAudit(db, 'schedule.created', entry.title, current.user.email);
          });
          return json(res, 201, { entry: scheduleRow(db.prepare('SELECT * FROM schedule WHERE id=?').get(id)) });
        }
        const scheduleMatch = /^\/api\/admin\/schedule\/([a-f0-9-]{36})$/.exec(pathname);
        if (scheduleMatch && ['PUT', 'DELETE'].includes(method)) {
          const id = scheduleMatch[1];
          const old = db.prepare('SELECT * FROM schedule WHERE id=?').get(id);
          if (!old) throw notFound();
          if (method === 'PUT') {
            const entry = validate.schedule(await readJson(req));
            transaction(db, () => {
              db.prepare('UPDATE schedule SET title=?,speaker=?,start=?,end=?,recurrence=?,weekdays=?,date=?,enabled=?,updated_at=? WHERE id=?').run(entry.title, entry.speaker, entry.start, entry.end, entry.recurrence, JSON.stringify(entry.weekdays), entry.date, Number(entry.enabled), new Date().toISOString(), id);
              writeAudit(db, 'schedule.updated', entry.title, current.user.email);
            });
            return json(res, 200, { entry: scheduleRow(db.prepare('SELECT * FROM schedule WHERE id=?').get(id)) });
          }
          transaction(db, () => { db.prepare('DELETE FROM schedule WHERE id=?').run(id); writeAudit(db, 'schedule.deleted', old.title, current.user.email); });
          return json(res, 200, { ok: true });
        }
        if (method === 'GET' && pathname === '/api/admin/comments') {
          const status = url.searchParams.get('status') || 'pending';
          if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw badRequest('Hali ya maoni haitambuliki.');
          const limit = validate.boundedInteger(url.searchParams.get('limit'), 20, 1, 100);
          const offset = validate.boundedInteger(url.searchParams.get('offset'), 0, 0, 1000000);
          const rawQuery = url.searchParams.get('q') || '';
          if (rawQuery.length > 100) throw badRequest('Utafutaji uwe na herufi zisizozidi 100.');
          const q = rawQuery.trim();
          const conditions = []; const values = [];
          if (status !== 'all') { conditions.push('status=?'); values.push(status); }
          if (q) { conditions.push("instr(lower(name || ' ' || text), lower(?)) > 0"); values.push(q); }
          const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
          const rows = db.prepare(`SELECT * FROM comments${where} ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?`).all(...values, limit, offset);
          const total = db.prepare(`SELECT COUNT(*) AS count FROM comments${where}`).get(...values).count;
          return json(res, 200, { comments: rows.map(row => commentRow(row)), pinnedId: pinnedComment()?.id || null, total, hasMore: offset + rows.length < total });
        }
        const commentMatch = /^\/api\/admin\/comments\/([a-f0-9-]{36})$/.exec(pathname);
        if (commentMatch && ['PATCH', 'DELETE'].includes(method)) {
          const id = commentMatch[1];
          commentById(id);
          if (method === 'PATCH') {
            const input = await readJson(req);
            if ('pinned' in input) {
              const pinned = validate.boolean(input.pinned, 'Bandika maoni');
              transaction(db, () => {
                if (pinned) {
                  if (commentById(id).status !== 'approved') throw badRequest('Bandika maoni yanayoonekana hadharani pekee.');
                  db.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('pinned_comment',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").run(JSON.stringify(id), new Date().toISOString());
                } else clearCommentPin(id);
                writeAudit(db, pinned ? 'comment.pinned' : 'comment.unpinned', 'Ujumbe uliobandikwa umesasishwa.', current.user.email);
              });
              return json(res, 200, { pinnedId: pinnedComment()?.id || null });
            }
            if (!['pending', 'approved', 'rejected'].includes(input.status)) throw badRequest('Chagua hali halali ya maoni.');
            transaction(db, () => { if (input.status !== 'approved') clearCommentPin(id); db.prepare('UPDATE comments SET status=?,updated_at=? WHERE id=?').run(input.status, new Date().toISOString(), id); writeAudit(db, `comment.${input.status}`, 'Hali ya maoni imesasishwa.', current.user.email); });
            return json(res, 200, { comment: commentRow(commentById(id)) });
          }
          transaction(db, () => { clearCommentPin(id); db.prepare('DELETE FROM comments WHERE id=?').run(id); writeAudit(db, 'comment.deleted', 'Maoni yameondolewa.', current.user.email); });
          return json(res, 200, { ok: true });
        }
        if (method === 'GET' && pathname === '/api/admin/audit') return json(res, 200, { entries: auditRows(db, validate.boundedInteger(url.searchParams.get('limit'), 30, 1, 100)) });
      }
      throw notFound();
    }

    if (!['GET', 'HEAD'].includes(method)) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Njia hii ya ombi hairuhusiwi.');
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { throw badRequest('Anwani si sahihi.'); }
    if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some(part => part.startsWith('.'))) throw notFound();
    const relative = decoded === '/' ? 'index.html' : (decoded === '/supadmin' || decoded === '/supadmin/') ? 'supadmin.html' : decoded.replace(/^\/+/, '');
    const candidate = resolve(publicDir, relative);
    if (!candidate.startsWith(publicDir + sep)) throw notFound();
    let actual, root, info;
    try { [actual, root] = await Promise.all([realpath(candidate), realpath(publicDir)]); info = await stat(actual); }
    catch { throw notFound(); }
    if (!actual.startsWith(root + sep) || !info.isFile()) throw notFound();
    const type = MIME[extname(actual).toLowerCase()];
    if (!type) throw notFound();
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Length', info.size);
    res.setHeader('Cache-Control', type.startsWith('text/html') ? 'no-store' : 'public, max-age=3600');
    if (decoded.startsWith('/supadmin') || relative.startsWith('admin.')) res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.statusCode = 200;
    if (method === 'HEAD') return res.end();
    const stream = createReadStream(actual);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }

  const server = http.createServer((req, res) => {
    if (closed) { headers(res); return json(res, 503, { error: { code: 'SHUTTING_DOWN', message: 'Huduma inawashwa upya. Tafadhali jaribu tena.' } }); }
    route(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return res.destroy();
      headers(res);
      const known = error instanceof AppError;
      if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      if (error.status === 413) res.setHeader('Connection', 'close');
      if (!known) console.error('[MasjiOmar] Request failed:', error.code || error.name || 'Error');
      json(res, known ? error.status : 500, { error: { code: known ? error.code : 'INTERNAL_ERROR', message: known ? error.message : 'Huduma imepata tatizo. Tafadhali jaribu tena.' } });
    });
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 100;
  server.on('clientError', (_error, socket) => { if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); });
  const housekeeping = setInterval(() => {
    if (closed) return;
    try {
      db.prepare('DELETE FROM sessions WHERE expires_at<=? OR last_seen_at<=?').run(Date.now(), Date.now() - idleTtl);
      db.prepare('DELETE FROM rate_limits WHERE expires_at<=?').run(Date.now());
    } catch { /* Never crash request handling during maintenance. */ }
  }, 60000);
  housekeeping.unref();

  async function close() {
    if (closed) return;
    closed = true;
    clearInterval(housekeeping);
    if (server.listening) {
      await new Promise(resolveClose => {
        const force = setTimeout(() => server.closeAllConnections(), 5000);
        force.unref();
        server.close(() => { clearTimeout(force); resolveClose(); });
        server.closeIdleConnections();
      });
    }
    db.close();
  }
  return { server, db, close };
}
