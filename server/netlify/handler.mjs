import { randomUUID } from 'node:crypto';
import { AppError, badRequest, notFound } from '../errors.mjs';
import * as validate from '../validation.mjs';
import { hashPassword, verifyPassword, randomToken, digest, csrfForToken, constantEqual, setupSecretValid } from './passwords.mjs';
import { first, station, user, scheduleRow, commentRow, audit, auditEntries, stationDate } from './repository.mjs';

const MAX_BODY = 32768;
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const SCHEDULE_PATH = new RegExp(`^/api/admin/schedule/(${UUID})$`);
const COMMENT_PATH = new RegExp(`^/api/admin/comments/(${UUID})$`);

async function readJson(request) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type') || '')) throw new AppError(415, 'JSON_REQUIRED', 'Tuma taarifa katika muundo wa application/json.');
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new AppError(413, 'BODY_TOO_LARGE', 'Taarifa ulizotuma zimezidi ukubwa unaoruhusiwa.');
  const reader = request.body?.getReader();
  if (!reader) throw badRequest('JSON uliyotuma haijasomeka.');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel().catch(() => {}); throw new AppError(413, 'BODY_TOO_LARGE', 'Taarifa ulizotuma zimezidi ukubwa unaoruhusiwa.'); }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw badRequest('Ombi limekatika kabla ya kukamilika.');
  }
  try { return validate.object(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
  catch (error) { throw error instanceof AppError ? error : badRequest('JSON uliyotuma haijasomeka.'); }
}

/**
 * Injectable serverless API. The database adapter supplies:
 *   query(sql, params) -> Promise<{rows,rowCount}>
 *   transaction(async tx => result), where tx.query uses one locked connection.
 * The wrapper owns connection pooling; this module creates no filesystem state.
 * getClientIp, when supplied, must use trusted platform context, never user XFF.
 */
export function createNetlifyHandler(options = {}) {
  const database = options.database;
  if (!database?.query || !database?.transaction) throw new TypeError('An asynchronous PostgreSQL query/transaction adapter is required.');
  const allowedOrigins = new Set((options.allowedOrigins || []).map(value => {
    const candidate = String(value).replace(/\/$/, '');
    const parsed = new URL(candidate);
    if (parsed.origin !== candidate || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new TypeError('allowedOrigins must contain exact http(s) origins.');
    return candidate;
  }));
  const setupToken = options.setupToken || '';
  const setupEnabled = setupSecretValid(setupToken);
  const secureCookies = options.secureCookies !== false;
  const cookieName = secureCookies ? '__Host-masjiomar_session' : 'masjiomar_session';
  const ttl = options.sessionTtlMs ?? 8 * 60 * 60 * 1000;
  const idleTtl = options.sessionIdleMs ?? Math.min(ttl, 30 * 60 * 1000);
  if (!Number.isFinite(ttl) || ttl < 1 || !Number.isFinite(idleTtl) || idleTtl < 1) throw new TypeError('Session timeouts must be positive milliseconds.');
  const limits = { loginMax: 8, loginWindowMs: 900000, commentMax: 5, commentWindowMs: 60000, setupMax: 5, setupWindowMs: 900000, ...options.rateLimits };
  let lastCleanup = 0;

  function respond(status, value, extra = {}) {
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      ...extra
    });
    if (secureCookies) headers.set('Strict-Transport-Security', 'max-age=31536000');
    return new Response(JSON.stringify(value), { status, headers });
  }
  function requireOrigin(request) {
    if (!allowedOrigins.size) throw new AppError(503, 'ORIGIN_NOT_CONFIGURED', 'Huduma inaandaliwa. Tafadhali jaribu tena baadaye.');
    if (!allowedOrigins.has(request.headers.get('origin')) || request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError(403, 'ORIGIN_DENIED', 'Ombi hili halijatoka kwenye tovuti inayoruhusiwa.');
  }
  function address(request, context) {
    const trusted = options.getClientIp ? options.getClientIp(request, context) : context.ip;
    return typeof trusted === 'string' && trusted ? trusted.slice(0, 200) : 'unknown';
  }
  function cookie(value, clear = false) {
    return `${cookieName}=${clear ? '' : value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : Math.max(1, Math.floor(ttl / 1000))}${secureCookies ? '; Secure' : ''}`;
  }
  function requestToken(request) {
    const matches = (request.headers.get('cookie') || '').split(';').map(item => item.trim()).filter(item => item.startsWith(`${cookieName}=`));
    if (matches.length !== 1) return '';
    const value = matches[0].slice(cookieName.length + 1);
    return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '';
  }

  async function consumeRate(key, maximum, windowMs) {
    const now = Date.now();
    const row = await first(database, `
      INSERT INTO rate_limits (key,count,expires_at) VALUES ($1,1,$2)
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.expires_at <= $3 THEN 1 ELSE LEAST(rate_limits.count + 1,$4) END,
        expires_at = CASE WHEN rate_limits.expires_at <= $3 THEN EXCLUDED.expires_at ELSE rate_limits.expires_at END
      RETURNING count,expires_at`, [digest(key), now + windowMs, now, maximum + 1]);
    if (Number(row.count) > maximum) {
      const error = new AppError(429, 'RATE_LIMITED', 'Umetuma maombi mengi. Subiri kidogo kisha ujaribu tena.');
      error.retryAfter = Math.max(1, Math.ceil((Number(row.expires_at) - now) / 1000));
      throw error;
    }
  }

  async function currentSession(request, db = database, touch = true) {
    const raw = requestToken(request);
    if (!raw) return null;
    const hash = digest(raw);
    const row = await first(db, 'SELECT s.token_hash,s.created_at,s.last_seen_at,s.expires_at,a.id,a.email,a.name,a.role FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=$1', [hash]);
    if (!row) return null;
    const now = Date.now();
    if (Number(row.expires_at) <= now || Number(row.last_seen_at) + idleTtl <= now) {
      await db.query('DELETE FROM sessions WHERE token_hash=$1', [hash]);
      return null;
    }
    if (touch && now - Number(row.last_seen_at) > Math.min(60000, idleTtl / 4)) await db.query('UPDATE sessions SET last_seen_at=$1 WHERE token_hash=$2 AND expires_at>$1', [now, hash]);
    return { user: user(row), hash, csrfToken: csrfForToken(raw) };
  }
  async function authenticated(request, write = false, db = database, touch = true) {
    const current = await currentSession(request, db, touch);
    if (!current || current.user.role !== 'super_admin') throw new AppError(401, 'AUTH_REQUIRED', 'Tafadhali ingia kwenye akaunti ya Super Admin.');
    if (write && !constantEqual(request.headers.get('x-csrf-token'), current.csrfToken)) throw new AppError(403, 'CSRF_DENIED', 'Uthibitisho wa ombi umeisha. Ingia tena kisha ujaribu.');
    return current;
  }
  async function mutate(request, current, operation) {
    return await database.transaction(async tx => {
      // Serializes this admin's mutations with logout/password changes/logins.
      const locked = await first(tx, 'SELECT id FROM admins WHERE id=$1 FOR UPDATE', [current.user.id]);
      if (!locked) throw new AppError(401, 'AUTH_REQUIRED', 'Tafadhali ingia tena kwenye akaunti yako.');
      const fresh = await authenticated(request, true, tx, false);
      return await operation(tx, fresh);
    });
  }
  async function hasAdmin(db = database) { return Boolean(await first(db, 'SELECT id FROM admins LIMIT 1')); }
  function pinnedComment(db) {
    return first(db, "SELECT c.* FROM comments c JOIN settings s ON c.id=(s.value #>> '{}') WHERE s.key='pinned_comment' AND c.status='approved'");
  }
  function clearCommentPin(db, id) {
    return db.query("DELETE FROM settings WHERE key='pinned_comment' AND (value #>> '{}')=$1", [id]);
  }
  async function commentById(db, id, lock = false) {
    const row = await first(db, `SELECT * FROM comments WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [id]);
    if (!row) throw notFound();
    return row;
  }
  function authPayload(current) { return { authenticated: true, user: current.user, csrfToken: current.csrfToken }; }
  async function cleanup() {
    const now = Date.now();
    if (now - lastCleanup < 60000) return;
    lastCleanup = now;
    // Await cleanup within the invocation; no serverless background timers.
    await Promise.all([
      database.query('DELETE FROM rate_limits WHERE expires_at <= $1', [now]),
      database.query('DELETE FROM sessions WHERE expires_at <= $1 OR last_seen_at <= $2', [now, now - idleTtl])
    ]).catch(() => {});
  }

  async function route(request, context) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (!path.startsWith('/api/')) throw notFound();
    if (write) requireOrigin(request);
    await cleanup();

    if (method === 'GET' && path === '/api/health') {
      try {
        if (!await first(database, 'SELECT key FROM settings WHERE key=$1', ['station'])) throw new Error();
      } catch { throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Huduma ya data haipatikani kwa sasa.'); }
      return respond(200, { ok: true });
    }
    if (method === 'GET' && path === '/api/setup/status') {
      const required = !await hasAdmin();
      return respond(200, { required, enabled: required && setupEnabled });
    }
    if (method === 'POST' && path === '/api/setup') {
      await consumeRate(`setup:ip:${address(request, context)}`, limits.setupMax, limits.setupWindowMs);
      if (await hasAdmin()) throw new AppError(409, 'SETUP_COMPLETE', 'Akaunti ya Super Admin tayari imeundwa. Tumia sehemu ya kuingia.');
      if (!setupEnabled) throw new AppError(403, 'SETUP_DISABLED', 'Kuandaa akaunti hakujaruhusiwa. Wasiliana na mmiliki wa mfumo.');
      const input = await readJson(request);
      // Compare fixed-length digests, never echo the submitted/configured token.
      if (typeof input.token !== 'string' || input.token.length > 512 || !constantEqual(digest(input.token), digest(setupToken))) throw new AppError(403, 'SETUP_DENIED', 'Ufunguo wa kuandaa akaunti si sahihi.');
      const email = validate.email(input.email);
      const name = validate.field(input.name, 'Jina', 2, 80);
      const hash = await hashPassword(input.password);
      await database.transaction(async tx => {
        const guard = await first(tx, 'SELECT id FROM app_locks WHERE id=1 FOR UPDATE');
        if (!guard) throw new AppError(503, 'DATABASE_NOT_READY', 'Huduma inaandaliwa. Tafadhali jaribu tena baadaye.');
        if (await hasAdmin(tx)) throw new AppError(409, 'SETUP_COMPLETE', 'Akaunti ya Super Admin tayari imeundwa. Tumia sehemu ya kuingia.');
        const now = new Date().toISOString();
        await tx.query('INSERT INTO admins (id,email,name,password_hash,role,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$6)', [randomUUID(), email, name, hash, 'super_admin', now]);
        await audit(tx, 'admin.created', 'Akaunti ya kwanza ya Super Admin imeundwa kwa ufunguo binafsi.', email);
      });
      return respond(201, { created: true });
    }

    if (method === 'GET' && path === '/api/station') return respond(200, { station: await station(database), serverTime: new Date().toISOString() });
    if (method === 'GET' && path === '/api/schedule') {
      const currentStation = await station(database);
      const date = url.searchParams.get('date') || stationDate(currentStation.timezone);
      if (!validate.realDate(date)) throw badRequest('Tarehe ya ratiba si halali.');
      const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();
      const result = await database.query(`SELECT * FROM schedule WHERE enabled=TRUE AND
        (recurrence='daily' OR (recurrence='date' AND date=$1) OR (recurrence='weekly' AND weekdays @> $2::jsonb))
        ORDER BY start ASC,seq ASC`, [date, JSON.stringify([weekday])]);
      return respond(200, { date, timezone: currentStation.timezone, entries: result.rows.map(scheduleRow) });
    }
    if (method === 'GET' && path === '/api/comments') {
      const limit = validate.boundedInteger(url.searchParams.get('limit'), 30, 1, 100);
      const cursor = validate.commentCursor(url.searchParams.get('before'));
      const pinned = await pinnedComment(database);
      const params = [limit + 1, pinned?.id || '', ...(cursor ? [cursor.date, cursor.id] : [])];
      const [result, total] = await Promise.all([
        database.query(`SELECT * FROM comments WHERE status='approved' AND id<>$2
          ${cursor ? 'AND (created_at,id)<($3,$4)' : ''} ORDER BY created_at DESC,id DESC LIMIT $1`, params),
        first(database, "SELECT COUNT(*) AS count FROM comments WHERE status='approved'")
      ]);
      const last = result.rows[limit - 1];
      return respond(200, {
        pinned: pinned ? commentRow(pinned, true) : null,
        comments: result.rows.slice(0, limit).map(row => commentRow(row, true)),
        total: Number(total.count),
        next: result.rows.length > limit ? `${last.created_at}|${last.id}` : null
      });
    }
    if (method === 'POST' && path === '/api/comments') {
      await consumeRate(`comment:ip:${address(request, context)}`, limits.commentMax, limits.commentWindowMs);
      const input = await readJson(request);
      if (!(await station(database)).commentsOpen) throw new AppError(403, 'COMMENTS_CLOSED', 'Maoni yamefungwa kwa sasa.');
      if (input.website) throw badRequest('Ombi la maoni halijakubaliwa.');
      const name = validate.field(input.name, 'Jina lako', 2, 60);
      const text = validate.field(input.text, 'Maoni', 3, 600);
      const now = new Date().toISOString();
      await database.query("INSERT INTO comments (id,name,text,status,created_at,updated_at) VALUES ($1,$2,$3,'approved',$4,$4)", [randomUUID(), name, text, now]);
      return respond(201, { status: 'approved' });
    }

    if (method === 'GET' && path === '/api/auth/session') {
      const current = await currentSession(request);
      return respond(200, current ? authPayload(current) : { authenticated: false });
    }
    if (method === 'POST' && path === '/api/auth/login') {
      await consumeRate(`login:ip:${address(request, context)}`, limits.loginMax, limits.loginWindowMs);
      const input = await readJson(request);
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase().slice(0, 255) : '';
      if (!email || email.length > 254 || typeof input.password !== 'string' || input.password.length > 128) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
      await consumeRate(`login:account:${email}`, limits.loginMax, limits.loginWindowMs);
      const admin = await first(database, 'SELECT * FROM admins WHERE email=$1', [email]);
      if (!await verifyPassword(input.password, admin?.password_hash) || !admin) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
      const raw = randomToken(), now = Date.now();
      await database.transaction(async tx => {
        const fresh = await first(tx, 'SELECT id,password_hash FROM admins WHERE id=$1 FOR UPDATE', [admin.id]);
        if (!fresh || fresh.password_hash !== admin.password_hash) throw new AppError(401, 'INVALID_CREDENTIALS', 'Barua pepe au nenosiri si sahihi.');
        const old = requestToken(request);
        if (old) await tx.query('DELETE FROM sessions WHERE token_hash=$1', [digest(old)]);
        await tx.query('INSERT INTO sessions (token_hash,admin_id,created_at,last_seen_at,expires_at) VALUES ($1,$2,$3,$3,$4)', [digest(raw), admin.id, now, now + ttl]);
        await audit(tx, 'auth.login', 'Super Admin ameingia.', admin.email);
      });
      return respond(200, { authenticated: true, user: user(admin), csrfToken: csrfForToken(raw) }, { 'Set-Cookie': cookie(raw) });
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      const current = await authenticated(request, true);
      await mutate(request, current, async (tx, fresh) => {
        await tx.query('DELETE FROM sessions WHERE token_hash=$1', [fresh.hash]);
        await audit(tx, 'auth.logout', 'Super Admin ametoka.', fresh.user.email);
      });
      return respond(200, { ok: true }, { 'Set-Cookie': cookie('', true) });
    }
    if (method === 'POST' && path === '/api/auth/password') {
      const current = await authenticated(request, true);
      await consumeRate(`password:${current.user.id}`, 5, 900000);
      const input = await readJson(request);
      validate.password(input.newPassword);
      const admin = await first(database, 'SELECT * FROM admins WHERE id=$1', [current.user.id]);
      if (!admin || !await verifyPassword(input.currentPassword, admin.password_hash)) throw new AppError(400, 'CURRENT_PASSWORD_INVALID', 'Nenosiri la sasa si sahihi.');
      const hash = await hashPassword(input.newPassword);
      await mutate(request, current, async tx => {
        const result = await tx.query('UPDATE admins SET password_hash=$1,updated_at=$2 WHERE id=$3 AND password_hash=$4 RETURNING id', [hash, new Date().toISOString(), admin.id, admin.password_hash]);
        if (result.rows.length !== 1) throw new AppError(409, 'ACCOUNT_CHANGED', 'Akaunti imebadilishwa. Ingia tena kisha ujaribu.');
        await tx.query('DELETE FROM sessions WHERE admin_id=$1', [admin.id]);
        await audit(tx, 'auth.password_changed', 'Nenosiri limebadilishwa na sessions zimefungwa.', admin.email);
      });
      return respond(200, { ok: true }, { 'Set-Cookie': cookie('', true) });
    }

    if (path.startsWith('/api/admin/')) {
      const current = await authenticated(request, write);
      if (method === 'GET' && path === '/api/admin/overview') {
        const [counts, countSchedule, currentStation, recent, history] = await Promise.all([
          database.query('SELECT status,COUNT(*) AS count FROM comments GROUP BY status'),
          first(database, 'SELECT COUNT(*) AS count FROM schedule'),
          station(database),
          database.query('SELECT * FROM comments ORDER BY created_at DESC,seq DESC LIMIT 5'),
          auditEntries(database, 8)
        ]);
        const tally = Object.fromEntries(counts.rows.map(row => [row.status, Number(row.count)]));
        return respond(200, {
          stats: { approvedComments: tally.approved || 0, pendingComments: tally.pending || 0, rejectedComments: tally.rejected || 0, scheduleEntries: Number(countSchedule.count) },
          station: currentStation, recentComments: recent.rows.map(row => commentRow(row)), audit: history
        });
      }
      if (method === 'GET' && path === '/api/admin/station') return respond(200, { station: await station(database) });
      if (method === 'PUT' && path === '/api/admin/station') {
        const value = validate.station(await readJson(request));
        await mutate(request, current, async tx => {
          await tx.query('UPDATE settings SET value=$1::jsonb,updated_at=$2 WHERE key=$3', [JSON.stringify(value), new Date().toISOString(), 'station']);
          await audit(tx, 'station.updated', 'Mipangilio ya redio na mada imesasishwa.', current.user.email);
        });
        return respond(200, { station: value });
      }
      if (method === 'GET' && path === '/api/admin/schedule') return respond(200, { entries: (await database.query('SELECT * FROM schedule ORDER BY start ASC,seq ASC')).rows.map(scheduleRow) });
      if (method === 'POST' && path === '/api/admin/schedule') {
        const entry = validate.schedule(await readJson(request));
        const id = randomUUID(), now = new Date().toISOString();
        const row = await mutate(request, current, async tx => {
          const saved = await first(tx, 'INSERT INTO schedule (id,title,speaker,start,"end",recurrence,weekdays,date,enabled,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$10) RETURNING *', [id, entry.title, entry.speaker, entry.start, entry.end, entry.recurrence, JSON.stringify(entry.weekdays), entry.date, entry.enabled, now]);
          await audit(tx, 'schedule.created', entry.title, current.user.email);
          return saved;
        });
        return respond(201, { entry: scheduleRow(row) });
      }
      const scheduleMatch = SCHEDULE_PATH.exec(path);
      if (scheduleMatch && ['PUT', 'DELETE'].includes(method)) {
        const id = scheduleMatch[1];
        const entry = method === 'PUT' ? validate.schedule(await readJson(request)) : null;
        const result = await mutate(request, current, async tx => {
          const old = await first(tx, 'SELECT * FROM schedule WHERE id=$1 FOR UPDATE', [id]);
          if (!old) throw notFound();
          if (entry) {
            const saved = await first(tx, 'UPDATE schedule SET title=$1,speaker=$2,start=$3,"end"=$4,recurrence=$5,weekdays=$6::jsonb,date=$7,enabled=$8,updated_at=$9 WHERE id=$10 RETURNING *', [entry.title, entry.speaker, entry.start, entry.end, entry.recurrence, JSON.stringify(entry.weekdays), entry.date, entry.enabled, new Date().toISOString(), id]);
            await audit(tx, 'schedule.updated', entry.title, current.user.email);
            return saved;
          }
          await tx.query('DELETE FROM schedule WHERE id=$1', [id]);
          await audit(tx, 'schedule.deleted', old.title, current.user.email);
          return null;
        });
        return respond(200, result ? { entry: scheduleRow(result) } : { ok: true });
      }
      if (method === 'GET' && path === '/api/admin/comments') {
        const status = url.searchParams.get('status') || 'pending';
        if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw badRequest('Hali ya maoni haitambuliki.');
        const limit = validate.boundedInteger(url.searchParams.get('limit'), 20, 1, 100);
        const offset = validate.boundedInteger(url.searchParams.get('offset'), 0, 0, 1000000);
        const rawQuery = url.searchParams.get('q') || '';
        if (rawQuery.length > 100) throw badRequest('Utafutaji uwe na herufi zisizozidi 100.');
        const q = rawQuery.trim();
        const whereParts = []; const values = [];
        if (status !== 'all') { values.push(status); whereParts.push(`status=$${values.length}`); }
        if (q) { values.push(q); whereParts.push(`POSITION(LOWER($${values.length}) IN LOWER(name || ' ' || text)) > 0`); }
        const where = whereParts.length ? ` WHERE ${whereParts.join(' AND ')}` : '';
        const [result, count, pinned] = await Promise.all([
          database.query(`SELECT * FROM comments${where} ORDER BY created_at DESC,seq DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, limit, offset]),
          first(database, `SELECT COUNT(*) AS count FROM comments${where}`, values),
          pinnedComment(database)
        ]);
        const total = Number(count.count);
        return respond(200, { comments: result.rows.map(row => commentRow(row)), pinnedId: pinned?.id || null, total, hasMore: offset + result.rows.length < total });
      }
      const commentMatch = COMMENT_PATH.exec(path);
      if (commentMatch && ['PATCH', 'DELETE'].includes(method)) {
        const id = commentMatch[1];
        const input = method === 'PATCH' ? await readJson(request) : null;
        if (input && 'pinned' in input) {
          const pinned = validate.boolean(input.pinned, 'Bandika maoni');
          await mutate(request, current, async tx => {
            const comment = await commentById(tx, id, true);
            if (pinned) {
              if (comment.status !== 'approved') throw badRequest('Bandika maoni yanayoonekana hadharani pekee.');
              await tx.query("INSERT INTO settings (key,value,updated_at) VALUES ('pinned_comment',$1::jsonb,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at", [JSON.stringify(id), new Date().toISOString()]);
            } else await clearCommentPin(tx, id);
            await audit(tx, pinned ? 'comment.pinned' : 'comment.unpinned', 'Ujumbe uliobandikwa umesasishwa.', current.user.email);
          });
          return respond(200, { pinnedId: (await pinnedComment(database))?.id || null });
        }
        if (input && !['pending', 'approved', 'rejected'].includes(input.status)) throw badRequest('Chagua hali halali ya maoni.');
        const result = await mutate(request, current, async tx => {
          await commentById(tx, id, true);
          if (input) {
            if (input.status !== 'approved') await clearCommentPin(tx, id);
            const saved = await first(tx, 'UPDATE comments SET status=$1,updated_at=$2 WHERE id=$3 RETURNING *', [input.status, new Date().toISOString(), id]);
            await audit(tx, `comment.${input.status}`, 'Hali ya maoni imesasishwa.', current.user.email);
            return saved;
          }
          await clearCommentPin(tx, id);
          await tx.query('DELETE FROM comments WHERE id=$1', [id]);
          await audit(tx, 'comment.deleted', 'Maoni yameondolewa.', current.user.email);
          return null;
        });
        return respond(200, result ? { comment: commentRow(result) } : { ok: true });
      }
      if (method === 'GET' && path === '/api/admin/audit') return respond(200, { entries: await auditEntries(database, validate.boundedInteger(url.searchParams.get('limit'), 30, 1, 100)) });
    }
    throw notFound();
  }

  return async function handler(request, context = {}) {
    try { return await route(request, context); }
    catch (error) {
      const known = error instanceof AppError;
      if (!known) console.error('[MasjiOmar API] Request failed:', error.code || error.name || 'Error');
      return respond(known ? error.status : 500, {
        error: { code: known ? error.code : 'INTERNAL_ERROR', message: known ? error.message : 'Huduma imepata tatizo. Tafadhali jaribu tena.' }
      }, error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {});
    }
  };
}
