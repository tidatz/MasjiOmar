import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { createNetlifyHandler } from '../server/netlify/handler.mjs';

// This suite executes the real PostgreSQL migration and queries in PGlite.
// The adapter below only translates the driver's result shape; no SQL is mocked.
const migration = await readFile(new URL('../netlify/database/migrations/202612060001_masjiomar.sql', import.meta.url), 'utf8');
const ORIGIN = 'https://masjiomar.test';
const TEST_IP = '203.0.113.10';
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'masjiomar-pg-test-'));
  const dataPath = join(directory, 'postgres');
  const state = {
    directory,
    dataPath,
    email: 'admin@example.test',
    password: `A-${randomBytes(32).toString('base64url')}`,
    setupToken: randomBytes(32).toString('hex'),
    afterQuery: null
  };

  function wrap(client) {
    return {
      async query(sql, parameters = []) {
        const result = await client.query(sql, parameters);
        const normalized = { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
        if (state.afterQuery) await state.afterQuery(sql, parameters, normalized);
        return normalized;
      },
      async transaction(operation) {
        return client.transaction(transaction => operation(wrap(transaction)));
      }
    };
  }

  async function open() {
    state.postgres = new PGlite(dataPath);
    await state.postgres.waitReady;
    await state.postgres.exec(migration);
    state.database = wrap(state.postgres);
    state.options = {
      database: state.database,
      allowedOrigins: [ORIGIN],
      setupToken: state.setupToken,
      secureCookies: true,
      ...overrides
    };
    delete state.options.provision;
    state.handler = createNetlifyHandler(state.options);
  }
  await open();
  t.after(async () => {
    await state.postgres.close();
    await rm(directory, { recursive: true, force: true });
  });

  state.request = async (path, { method = 'GET', body, auth, origin = ORIGIN, csrf = true, headers = {}, rawBody, handler = state.handler, ip = TEST_IP } = {}) => {
    const requestHeaders = new Headers(headers);
    if (origin !== null) requestHeaders.set('Origin', origin);
    if (auth?.cookie) requestHeaders.set('Cookie', auth.cookie);
    if (auth && csrf) requestHeaders.set('X-CSRF-Token', auth.csrfToken);
    if (body !== undefined && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json');
    const request = new Request(ORIGIN + path, {
      method,
      headers: requestHeaders,
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body))
    });
    const response = await handler(request, { ip });
    assert.ok(response instanceof Response, 'Function must return a native Response');
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    return { response, status: response.status, data, raw };
  };

  state.setup = async (extra = {}, requestOptions = {}) => state.request('/api/setup', {
    method: 'POST',
    body: { name: 'Msimamizi', email: state.email, password: state.password, token: state.setupToken, ...extra },
    ...requestOptions
  });
  state.login = async (password = state.password, options = {}) => {
    const result = await state.request('/api/auth/login', {
      method: 'POST', body: { email: state.email, password }, ...options
    });
    assert.equal(result.status, 200, 'Valid administrator credentials must work');
    assert.equal(result.data.authenticated, true);
    assert.equal(result.data.user.role, 'super_admin');
    assert.equal(result.data.user.email, state.email);
    assert.equal(typeof result.data.csrfToken, 'string');
    assert.ok(result.data.csrfToken.length >= 32);
    const rawCookie = result.response.headers.get('set-cookie');
    assert.ok(rawCookie);
    return { cookie: rawCookie.split(';', 1)[0], csrfToken: result.data.csrfToken, rawCookie };
  };
  state.restart = async () => {
    await state.postgres.close();
    await open();
  };
  state.anotherHandler = (options = {}) => createNetlifyHandler({ ...state.options, ...options, database: state.database });
  if (overrides.provision !== false) {
    const setup = await state.setup();
    assert.equal(setup.status, 201, 'Test installation must create its own administrator');
    assert.equal(setup.data.created, true);
  }
  return state;
}

function assertError(result, status) {
  assert.equal(result.status, status);
  assert.equal(typeof result.data?.error?.code, 'string');
  assert.equal(typeof result.data?.error?.message, 'string');
}

function daily(title, start, end, extra = {}) {
  return { title, speaker: 'Mwalimu', start, end, recurrence: 'daily', weekdays: [], date: '', enabled: true, ...extra };
}

test('Netlify/Postgres: setup stays locked without a strong token and bad input never claims the installation', async t => {
  const app = await fixture(t, { provision: false, rateLimits: { setupMax: 20 } });
  assert.deepEqual((await app.request('/api/setup/status')).data, { required: true, enabled: true });
  const disabled = app.anotherHandler({ setupToken: '' });
  assertError(await app.setup({}, { handler: disabled }), 403);
  assert.deepEqual((await app.request('/api/setup/status', { handler: disabled })).data, { required: true, enabled: false });
  const weak = app.anotherHandler({ setupToken: 'a'.repeat(64) });
  assertError(await app.setup({ token: 'a'.repeat(64) }, { handler: weak }), 403);
  assertError(await app.setup({ token: randomBytes(32).toString('hex') }), 403);
  assertError(await app.setup({ password: 'short' }), 400);
  assert.equal((await app.request('/api/setup/status')).data.required, true);
  assert.equal((await app.setup()).status, 201);
  assert.deepEqual((await app.request('/api/setup/status')).data, { required: false, enabled: false });
  assert.equal((await app.setup()).status, 409);
  assert.equal(Number((await app.database.query('SELECT COUNT(*) AS count FROM admins')).rows[0].count), 1);
});

test('Netlify/Postgres: simultaneous setup requests create exactly one owner account', async t => {
  const app = await fixture(t, { provision: false });
  const competingHandler = app.anotherHandler();
  const results = await Promise.all([
    app.setup(),
    app.setup({ email: 'second-admin@example.test', name: 'Msimamizi wa pili' }, { handler: competingHandler })
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  const accounts = await app.database.query('SELECT email FROM admins');
  assert.equal(accounts.rows.length, 1);
  app.email = accounts.rows[0].email;
  assert.equal((await app.login()).cookie.startsWith('__Host-'), true);
});

test('Netlify/Postgres: public data is real and every administrator API rejects anonymous access', async t => {
  const app = await fixture(t);
  assert.deepEqual((await app.request('/api/health')).data, { ok: true });
  assert.equal((await app.request('/api/station')).data.station.streamEnabled, false);
  assert.equal((await app.request('/api/auth/session')).data.authenticated, false);
  const endpoints = [
    ['GET', '/api/admin/overview'], ['GET', '/api/admin/station'], ['PUT', '/api/admin/station'],
    ['GET', '/api/admin/schedule'], ['POST', '/api/admin/schedule'],
    ['PUT', '/api/admin/schedule/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/api/admin/schedule/00000000-0000-4000-8000-000000000000'],
    ['GET', '/api/admin/comments'], ['GET', '/api/admin/audit'],
    ['PATCH', '/api/admin/comments/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/api/admin/comments/00000000-0000-4000-8000-000000000000']
  ];
  for (const [method, path] of endpoints) {
    const result = await app.request(path, { method, body: ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined });
    assert.equal(result.status, 401, `${method} ${path} must require a session`);
  }
  const fake = await app.request('/api/auth/session', { headers: { Cookie: `__Host-masjiomar_session=${randomBytes(32).toString('base64url')}` } });
  assert.equal(fake.data.authenticated, false);
});

test('Netlify/Postgres: sessions use secure cookies and database digests, and logout revokes one session', async t => {
  const app = await fixture(t);
  const wrong = await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: 'AnIncorrectPassword123!' } });
  const nonexistent = await app.request('/api/auth/login', { method: 'POST', body: { email: 'nobody@example.test', password: 'AnIncorrectPassword123!' } });
  assertError(wrong, 401);
  assert.deepEqual(nonexistent.data, wrong.data);
  const first = await app.login();
  const second = await app.login();
  assert.notEqual(first.cookie, second.cookie);
  assert.match(first.rawCookie, /^__Host-masjiomar_session=/);
  assert.match(first.rawCookie, /HttpOnly/i);
  assert.match(first.rawCookie, /SameSite=Strict/i);
  assert.match(first.rawCookie, /;\s*Secure(?:;|$)/i);
  assert.match(first.rawCookie, /Path=\//i);
  assert.doesNotMatch(first.rawCookie, /Domain=/i);
  const persisted = JSON.stringify((await app.database.query('SELECT * FROM admins')).rows) + JSON.stringify((await app.database.query('SELECT * FROM sessions')).rows);
  assert.equal(persisted.includes(app.password), false, 'Never store plaintext credentials');
  assert.equal(persisted.includes(first.cookie.split('=')[1]), false, 'Never store raw session tokens');
  assert.equal((await app.request('/api/auth/logout', { method: 'POST', body: {}, auth: first })).status, 200);
  assert.equal((await app.request('/api/auth/session', { auth: first })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/session', { auth: second })).data.authenticated, true);
});

test('Netlify/Postgres: CSRF and exact allowed origins protect writes, including setup and login', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  const changed = { ...station, announcement: 'Tangazo la jaribio' };
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, csrf: false }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth: { ...auth, csrfToken: 'a'.repeat(auth.csrfToken.length - 1) + 'é' } }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, origin: null }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, origin: ORIGIN + '.attacker.example' }), 403);
  assertError(await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password }, origin: 'https://attacker.example' }), 403);
  assertError(await app.setup({}, { origin: 'https://attacker.example' }), 403);
  assert.equal((await app.request('/api/station')).data.station.announcement, station.announcement);
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: changed, auth })).status, 200);
  assert.equal((await app.request('/api/station')).data.station.announcement, changed.announcement);
});

test('Netlify/Postgres: real SQL survives malicious text and rejects invalid stream, JSON and schedule inputs', async t => {
  const app = await fixture(t, { rateLimits: { commentMax: 20 } });
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  for (const streamUrl of ['', 'javascript:alert(1)', 'data:audio/mp3;base64,AA', 'http://radio.example/live.mp3', 'https://user:secret@radio.example/live.mp3', 'https://localhost/live.mp3', 'https://127.0.0.1/live.mp3']) {
    assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, streamUrl, streamEnabled: true }, auth })).status, 400);
  }
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, timezone: 'Invalid/Timezone' }, auth })).status, 400);
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, commentsOpen: 'false' }, auth })).status, 400);
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, streamUrl: 'https://radio.example/live.mp3', streamEnabled: true }, auth })).status, 200);
  assert.equal((await app.request('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, rawBody: '{broken' })).status, 400);
  assert.equal((await app.request('/api/comments', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, rawBody: 'text' })).status, 415);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'x'.repeat(40000) } })).status, 413);
  const malicious = { name: "Omar'); DROP TABLE comments;--", text: '<img src=x onerror=alert(1)> Swali la jaribio.' };
  assert.equal((await app.request('/api/comments', { method: 'POST', body: malicious })).status, 201);
  const published = (await app.request('/api/admin/comments?status=approved', { auth })).data.comments;
  assert.equal(published[0].name, malicious.name);
  assert.equal(published[0].text, malicious.text);
  const invalid = [
    daily('Muda si sahihi', '25:00', '26:00'), daily('Muda uliogeuzwa', '18:00', '17:00'),
    daily('Tarehe si sahihi', '08:00', '09:00', { recurrence: 'date', date: '2026-02-30' }),
    daily('Siku hazipo', '08:00', '09:00', { recurrence: 'weekly', weekdays: [] })
  ];
  for (const entry of invalid) assert.equal((await app.request('/api/admin/schedule', { method: 'POST', body: entry, auth })).status, 400);
  assert.equal((await app.request('/api/schedule?date=2026-02-30')).status, 400);
  assert.equal((await app.request('/api/health')).status, 200);
});

test('Netlify/Postgres: schedule CRUD uses actual PostgreSQL rows and correct date/weekday filtering', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const monday = '2026-12-07';
  const entries = [
    daily('Kila siku', '15:00', '15:30'),
    daily('Jumatatu', '10:30', '11:15', { recurrence: 'weekly', weekdays: [1] }),
    daily('Tarehe maalumu', '09:00', '09:30', { recurrence: 'date', date: monday }),
    daily('Jumanne', '08:00', '08:45', { recurrence: 'weekly', weekdays: [2] }),
    daily('Imefichwa', '07:00', '07:30', { enabled: false })
  ];
  const created = [];
  for (const entry of entries) {
    const result = await app.request('/api/admin/schedule', { method: 'POST', body: entry, auth });
    assert.equal(result.status, 201);
    created.push(result.data.entry);
  }
  assert.deepEqual((await app.request(`/api/schedule?date=${monday}`)).data.entries.map(entry => entry.title), ['Tarehe maalumu', 'Jumatatu', 'Kila siku']);
  assert.deepEqual((await app.request('/api/schedule?date=2026-12-08')).data.entries.map(entry => entry.title), ['Jumanne', 'Kila siku']);
  assert.equal((await app.request('/api/admin/schedule', { auth })).data.entries.length, 5);
  const updated = { ...entries[0], title: 'Darsa lililorekebishwa', start: '16:00', end: '16:30' };
  assert.equal((await app.request(`/api/admin/schedule/${created[0].id}`, { method: 'PUT', body: updated, auth })).data.entry.title, updated.title);
  assert.equal((await app.request(`/api/admin/schedule/${created[4].id}`, { method: 'DELETE', auth })).status, 200);
  assert.equal((await app.request('/api/admin/schedule', { auth })).data.entries.length, 4);
  assert.equal((await app.request('/api/admin/overview', { auth })).data.stats.scheduleEntries, 4);
});

test('Netlify/Postgres: moderation controls shared visibility and counts across independent function handlers', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const other = app.anotherHandler();
  const submitted = await app.request('/api/comments', { method: 'POST', body: { name: 'Msikilizaji', text: 'Swali kuhusu darsa la leo.' } });
  assert.equal(submitted.status, 201);
  assert.equal(submitted.data.status, 'approved');
  assert.equal((await app.request('/api/comments', { handler: other })).data.comments[0].name, 'Msikilizaji');
  const published = await app.request('/api/admin/comments?status=approved', { auth, handler: other });
  assert.equal(published.data.total, 1);
  const id = published.data.comments[0].id;
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'pending' }, auth })).status, 200);
  assert.equal((await app.request('/api/comments', { handler: other })).data.comments.length, 0);
  assert.equal((await app.request('/api/admin/overview', { auth })).data.stats.pendingComments, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'approved' }, auth })).status, 200);
  const visible = (await app.request('/api/comments', { handler: other })).data.comments;
  assert.equal(visible.length, 1);
  assert.equal(visible[0].name, 'Msikilizaji');
  assert.equal('ip' in visible[0], false);
  assert.equal('status' in visible[0], false);
  assert.equal((await app.request('/api/admin/overview', { auth })).data.stats.approvedComments, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'rejected' }, auth, handler: other })).status, 200);
  assert.equal((await app.request('/api/comments')).data.comments.length, 0);
  assert.equal((await app.request('/api/admin/comments?status=rejected', { auth })).data.total, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'DELETE', auth })).status, 200);
  assert.equal((await app.request('/api/admin/comments?status=all', { auth })).data.total, 0);
  const audit = await app.request('/api/admin/audit', { auth });
  assert.ok(audit.data.entries.length >= 3);
  assert.equal(audit.raw.includes(app.password), false);
  assert.equal(audit.raw.includes(auth.csrfToken), false);
});

test('Netlify/Postgres: closed comments and honeypots cannot add messages', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  await app.request('/api/comments', { method: 'POST', body: { name: 'Robot', text: 'Ujumbe wa jaribio', website: 'https://spam.example' } });
  assert.equal((await app.request('/api/admin/comments?status=all', { auth })).data.total, 0);
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, commentsOpen: false }, auth })).status, 200);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Swali jingine' } })).status, 403);
  assert.equal((await app.request('/api/admin/comments?status=all', { auth })).data.total, 0);
});

test('Netlify/Postgres: settings, schedules, moderation and account survive a database restart', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  await app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, announcement: 'Taarifa iliyohifadhiwa.', program: { ...station.program, speakerIcon: 'person', topicIcon: 'book', showTopic: false } } });
  await app.request('/api/admin/schedule', { method: 'POST', auth, body: daily('Darsa la kudumu', '18:00', '19:00') });
  await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Ujumbe wa kudumu.' } });
  await app.restart();
  assert.equal((await app.request('/api/setup/status')).data.required, false);
  const storedStation = (await app.request('/api/station')).data.station;
  assert.equal(storedStation.announcement, 'Taarifa iliyohifadhiwa.');
  assert.equal(storedStation.program.speakerIcon, 'person');
  assert.equal(storedStation.program.topicIcon, 'book');
  assert.equal(storedStation.program.showTopic, false);
  assert.equal((await app.request('/api/schedule')).data.entries[0].title, 'Darsa la kudumu');
  const nextLogin = await app.login();
  assert.equal((await app.request('/api/admin/comments?status=approved', { auth: nextLogin })).data.total, 1);
});

test('Netlify/Postgres: concurrent comment rate limits are atomic and ignore forged forwarded addresses', async t => {
  const app = await fixture(t, { rateLimits: { commentMax: 2, commentWindowMs: 60000 } });
  const other = app.anotherHandler();
  const requests = Array.from({ length: 6 }, (_, index) => app.request('/api/comments', {
    method: 'POST', body: { name: 'Mgeni', text: `Ujumbe namba ${index}` },
    handler: index % 2 ? other : app.handler,
    headers: { 'X-Forwarded-For': `198.51.100.${index + 1}` }
  }));
  const statuses = (await Promise.all(requests)).map(result => result.status);
  assert.equal(statuses.filter(status => status === 201).length, 2);
  assert.equal(statuses.filter(status => status === 429).length, 4);
  assert.equal(Number((await app.database.query('SELECT COUNT(*) AS count FROM comments')).rows[0].count), 2);
  const freshHandler = app.anotherHandler();
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Jaribio la ziada' }, handler: freshHandler })).status, 429);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni mwingine', text: 'Ombi kutoka mtandao mwingine' }, ip: '203.0.113.11' })).status, 201);
});

test('Netlify/Postgres: login throttles persist across function instances and database restarts', async t => {
  const app = await fixture(t, { rateLimits: { loginMax: 2, loginWindowMs: 60000 } });
  for (let index = 0; index < 2; index++) assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: 'IncorrectPassword123' } })).status, 401);
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password }, handler: app.anotherHandler() })).status, 429);
  await app.restart();
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password } })).status, 429);
});

test('Netlify/Postgres: password rotation requires the current password and revokes every prior session', async t => {
  const app = await fixture(t);
  const first = await app.login();
  const second = await app.login();
  const newPassword = `B-${randomBytes(32).toString('base64url')}`;
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: 'WrongPassword12345', newPassword } })).status, 400);
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: app.password, newPassword: 'short' } })).status, 400);
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: app.password, newPassword } })).status, 200);
  assert.equal((await app.request('/api/auth/session', { auth: first })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/session', { auth: second })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password } })).status, 401);
  assert.ok((await app.login(newPassword)).cookie);
});

test('Netlify/Postgres: an in-flight old-password login cannot recreate a session after password rotation', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const readCompleted = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let intercepted = false;
  // Delay delivery of one real query result to reproduce a stale password
  // snapshot. Queries and transactions still run unchanged in PostgreSQL.
  app.afterQuery = async (sql, parameters) => {
    if (!intercepted && /SELECT \* FROM admins WHERE email=\$1/.test(sql) && parameters[0] === app.email) {
      intercepted = true;
      readCompleted.resolve();
      await resume.promise;
    }
  };
  const oldLogin = app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password } });
  const timeout = setTimeout(() => readCompleted.reject(new Error('Login query barrier was not reached')), 5000);
  try {
    await readCompleted.promise;
    const newPassword = `C-${randomBytes(32).toString('base64url')}`;
    const changed = await app.request('/api/auth/password', { method: 'POST', auth, body: { currentPassword: app.password, newPassword } });
    assert.equal(changed.status, 200);
    resume.resolve();
    assertError(await oldLogin, 401);
    app.afterQuery = null;
    assert.ok((await app.login(newPassword)).cookie);
  } finally {
    clearTimeout(timeout);
    app.afterQuery = null;
    resume.resolve();
    await oldLogin;
  }
});

test('Netlify/Postgres: an already-started admin write cannot commit after its session is revoked', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  const readCompleted = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let intercepted = false;
  app.afterQuery = async sql => {
    if (!intercepted && /SELECT s\.token_hash.*FROM sessions s JOIN admins a/.test(sql)) {
      intercepted = true;
      readCompleted.resolve();
      await resume.promise;
    }
  };
  const staleWrite = app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, announcement: 'This stale update must not commit.' } });
  const timeout = setTimeout(() => readCompleted.reject(new Error('Session query barrier was not reached')), 5000);
  try {
    await readCompleted.promise;
    assert.equal((await app.request('/api/auth/logout', { method: 'POST', body: {}, auth })).status, 200);
    resume.resolve();
    assertError(await staleWrite, 401);
    app.afterQuery = null;
    assert.equal((await app.request('/api/station')).data.station.announcement, station.announcement);
  } finally {
    clearTimeout(timeout);
    app.afterQuery = null;
    resume.resolve();
    await staleWrite;
  }
});

test('Netlify/Postgres: expired sessions cannot authorize requests in a fresh function instance', async t => {
  const app = await fixture(t, { sessionTtlMs: 120, sessionIdleMs: 120 });
  const auth = await app.login();
  await pause(180);
  const fresh = app.anotherHandler();
  assert.equal((await app.request('/api/auth/session', { auth, handler: fresh })).data.authenticated, false);
  assert.equal((await app.request('/api/admin/overview', { auth, handler: fresh })).status, 401);
});


test('Netlify/Postgres: admin searches all comments safely across pages and status filters', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  for (const [name, text] of [
    ['Aisha', 'Maswali ya tajwid leo'],
    ['Hassan', 'Ratiba ya Ijumaa'],
    ['Zainab', 'Maendeleo ni 100% mazuri']
  ]) {
    assert.equal((await app.request('/api/comments', { method: 'POST', body: { name, text } })).status, 201);
  }
  const byName = await app.request('/api/admin/comments?status=all&q=AISHA', { auth });
  assert.equal(byName.status, 200);
  assert.equal(byName.data.total, 1);
  assert.equal(byName.data.comments[0].name, 'Aisha');
  const byBody = await app.request('/api/admin/comments?status=approved&q=ijumaa', { auth });
  assert.equal(byBody.data.total, 1);
  assert.equal(byBody.data.comments[0].name, 'Hassan');
  const literal = await app.request('/api/admin/comments?status=all&q=100%25', { auth });
  assert.equal(literal.data.total, 1);
  const paginated = await app.request('/api/admin/comments?status=all&q=a&limit=1&offset=1', { auth });
  assert.equal(paginated.status, 200);
  assert.equal(paginated.data.total, 3);
  assert.equal(paginated.data.comments.length, 1);
  assert.equal((await app.request('/api/admin/comments?status=all&q=' + 'x'.repeat(101), { auth })).status, 400);
});

test('a single pinned comment is public and older pages do not duplicate it', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  for (const name of ['Amina', 'Hassan', 'Zainab']) {
    const res = await app.request('/api/comments', { method: 'POST', body: { name, text: 'Ujumbe wa jaribio.' } });
    assert.equal(res.status, 201);
  }
  const list = (await app.request('/api/admin/comments?status=all', { auth })).data.comments;
  const [first, second, third] = list;
  const patch = (id, body) => app.request('/api/admin/comments/' + id, { method: 'PATCH', body, auth });
  assert.equal((await patch(first.id, { pinned: true })).data.pinnedId, first.id);
  assert.equal((await patch(second.id, { pinned: true })).data.pinnedId, second.id);
  const page = (await app.request('/api/comments?limit=1')).data;
  assert.equal(page.pinned.id, second.id);
  assert.equal(page.total, 3);
  assert.ok(page.next);
  const older = (await app.request('/api/comments?limit=1&before=' + encodeURIComponent(page.next))).data;
  assert.deepEqual(new Set([page.comments[0].id, older.comments[0].id]), new Set([first.id, third.id]));
  assert.equal(older.next, null);
  assert.equal((await app.request('/api/comments?before=invalid')).status, 400);
  assert.equal((await patch(first.id, { pinned: false })).data.pinnedId, second.id);
  assert.equal((await patch(second.id, { status: 'rejected' })).status, 200);
  assert.equal((await app.request('/api/comments')).data.pinned, null);
  assert.equal((await patch(second.id, { pinned: true })).status, 400);
  await patch(first.id, { pinned: true });
  assert.equal((await app.request('/api/admin/comments/' + first.id, { method: 'DELETE', auth })).status, 200);
  assert.equal((await app.request('/api/comments')).data.pinned, null);
});
