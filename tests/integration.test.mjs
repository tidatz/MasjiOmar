import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/app.mjs';
import { createAdmin } from '../server/auth.mjs';

const ORIGIN = 'https://masjiomar.test';
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'masjiomar-test-'));
  const publicDir = join(directory, 'public');
  const dbPath = join(directory, 'private', 'station.sqlite');
  await mkdir(join(publicDir, 'assets'), { recursive: true });
  await mkdir(join(directory, 'private'), { recursive: true });
  await writeFile(join(publicDir, 'index.html'), '<!doctype html><html lang="sw"><title>MasjiOmar</title><body>PUBLIC_PAGE</body></html>');
  await writeFile(join(publicDir, 'supadmin.html'), '<!doctype html><html lang="sw"><title>Super Admin</title><body>ADMIN_LOGIN_SHELL</body></html>');
  await writeFile(join(publicDir, 'app.js'), '/* static public fixture */');
  const sentinel = randomBytes(32).toString('hex');
  await writeFile(join(directory, '.env'), `PRIVATE_TEST_VALUE=${sentinel}`);
  await writeFile(join(publicDir, '.hidden'), sentinel);
  await symlink(join(directory, '.env'), join(publicDir, 'leaked.txt'));

  const options = { dbPath, publicDir, publicOrigin: ORIGIN, secureCookies: false, ...overrides };
  const state = { directory, publicDir, dbPath, sentinel, app: await createApp(options) };
  state.email = 'admin@example.test';
  state.password = `A-${randomBytes(32).toString('base64url')}`;
  await createAdmin(state.app.db, { email: state.email, name: 'Msimamizi', password: state.password });

  async function start() {
    await new Promise((resolve, reject) => {
      state.app.server.once('error', reject);
      state.app.server.listen(0, '127.0.0.1', () => {
        state.app.server.off('error', reject);
        resolve();
      });
    });
    state.base = `http://127.0.0.1:${state.app.server.address().port}`;
  }
  await start();
  t.after(async () => {
    await state.app.close();
    await rm(directory, { recursive: true, force: true });
  });
  state.restart = async () => {
    await state.app.close();
    state.app = await createApp(options);
    await start();
  };

  state.request = async (path, { method = 'GET', body, auth, origin = ORIGIN, csrf = true, headers = {}, rawBody } = {}) => {
    const requestHeaders = { ...headers };
    if (origin !== null) requestHeaders.Origin = origin;
    if (auth?.cookie) requestHeaders.Cookie = auth.cookie;
    if (auth && csrf) requestHeaders['X-CSRF-Token'] = auth.csrfToken;
    if (body !== undefined && !requestHeaders['Content-Type']) requestHeaders['Content-Type'] = 'application/json';
    const response = await fetch(state.base + path, { method, headers: requestHeaders, body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    return { response, status: response.status, data, raw };
  };
  state.login = async (password = state.password) => {
    const login = await state.request('/api/auth/login', { method: 'POST', body: { email: state.email, password } });
    assert.equal(login.status, 200, 'Valid administrator credentials must work');
    assert.equal(login.data.authenticated, true);
    assert.equal(login.data.user.role, 'super_admin');
    assert.equal(login.data.user.email, state.email);
    assert.equal(typeof login.data.csrfToken, 'string');
    assert.ok(login.data.csrfToken.length >= 32, 'CSRF token must have adequate entropy');
    const rawCookie = login.response.headers.get('set-cookie');
    assert.ok(rawCookie, 'Authentication must set a session cookie');
    return { cookie: rawCookie.split(';', 1)[0], csrfToken: login.data.csrfToken, rawCookie };
  };
  return state;
}

function assertError(result, expectedStatus) {
  assert.equal(result.status, expectedStatus);
  assert.equal(typeof result.data?.error?.code, 'string');
  assert.equal(typeof result.data?.error?.message, 'string');
}

function daily(title, start, end, extra = {}) {
  return { title, speaker: 'Mwalimu', start, end, recurrence: 'daily', weekdays: [], date: '', enabled: true, ...extra };
}

test('public data is available while every administrator operation requires authentication', async t => {
  const app = await fixture(t);
  assert.deepEqual((await app.request('/api/health')).data, { ok: true });
  const station = await app.request('/api/station');
  assert.equal(station.status, 200);
  assert.equal(station.data.station.name, 'MasjiOmar');
  assert.equal(station.data.station.streamEnabled, false);
  assert.equal(typeof station.data.serverTime, 'string');
  assert.deepEqual((await app.request('/api/auth/session')).data, { authenticated: false });
  const operations = [
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/station'],
    ['PUT', '/api/admin/station'],
    ['GET', '/api/admin/schedule'],
    ['POST', '/api/admin/schedule'],
    ['PUT', '/api/admin/schedule/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/api/admin/schedule/00000000-0000-4000-8000-000000000000'],
    ['GET', '/api/admin/comments'],
    ['PATCH', '/api/admin/comments/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/api/admin/comments/00000000-0000-4000-8000-000000000000'],
    ['GET', '/api/admin/audit']
  ];
  for (const [method, path] of operations) {
    const denied = await app.request(path, { method, body: ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined });
    assert.equal(denied.status, 401, `${method} ${path} must require login`);
  }
  const fake = await app.request('/api/auth/session', { headers: { Cookie: `masjiomar_session=${randomBytes(32).toString('hex')}` } });
  assert.deepEqual(fake.data, { authenticated: false });
});

test('login hides account existence, uses independent sessions, and logout revokes the server session', async t => {
  const app = await fixture(t);
  const wrong = await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: 'AnIncorrectPassword123!' } });
  const missing = await app.request('/api/auth/login', { method: 'POST', body: { email: 'nobody@example.test', password: 'AnIncorrectPassword123!' } });
  assertError(wrong, 401);
  assert.equal(missing.status, wrong.status);
  assert.deepEqual(missing.data, wrong.data, 'Do not reveal whether an email has an account');
  const first = await app.login();
  const second = await app.login();
  assert.notEqual(first.cookie, second.cookie, 'Each login must get an unpredictable fresh session');
  assert.match(first.rawCookie, /HttpOnly/i);
  assert.match(first.rawCookie, /SameSite=Strict/i);
  assert.match(first.rawCookie, /Path=\//i);
  assert.equal((await app.request('/api/auth/session', { auth: first })).data.authenticated, true);
  assert.equal((await app.request('/api/auth/logout', { method: 'POST', body: {}, auth: first })).status, 200);
  assert.equal((await app.request('/api/auth/session', { auth: first })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/session', { auth: second })).data.authenticated, true);
});

test('secure deployments issue host-scoped Secure cookies and data files never contain raw credentials', async t => {
  const app = await fixture(t, { secureCookies: true });
  const auth = await app.login();
  assert.match(auth.rawCookie, /^__Host-masjiomar_session=/);
  assert.match(auth.rawCookie, /;\s*Secure(?:;|$)/i);
  assert.doesNotMatch(auth.rawCookie, /;\s*Domain=/i);
  const token = auth.cookie.split('=').slice(1).join('=');
  const files = await readdir(join(app.directory, 'private'));
  for (const file of files) {
    const stored = (await readFile(join(app.directory, 'private', file))).toString('utf8');
    assert.equal(stored.includes(app.password), false, 'Never persist the plaintext password');
    assert.equal(stored.includes(token), false, 'Persist a digest of the session token, not the token itself');
  }
});

test('CSRF and exact Origin protect authenticated state changes and unauthenticated login', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  const changed = { ...station, announcement: 'Jaribio la usalama' };
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, csrf: false }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth: { ...auth, csrfToken: 'forged-token' } }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth: { ...auth, csrfToken: 'a'.repeat(auth.csrfToken.length - 1) + 'é' } }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, origin: 'https://attacker.example' }), 403);
  assertError(await app.request('/api/admin/station', { method: 'PUT', body: changed, auth, origin: null }), 403);
  assert.equal((await app.request('/api/admin/station', { auth })).data.station.announcement, station.announcement);
  assertError(await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password }, origin: 'https://attacker.example' }), 403);
  const update = await app.request('/api/admin/station', { method: 'PUT', body: changed, auth });
  assert.equal(update.status, 200);
  assert.equal((await app.request('/api/station')).data.station.announcement, changed.announcement);
});

test('server validates stream URLs, types, timezone and request boundaries without crashing', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  for (const streamUrl of ['', 'javascript:alert(1)', 'data:audio/mp3;base64,AAAA', 'http://radio.example/live.mp3', 'https://user:secret@radio.example/live.mp3', 'https://localhost/live.mp3', 'https://127.0.0.1/live.mp3', 'https://10.0.0.1/live.mp3']) {
    assert.equal((await app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, streamUrl, streamEnabled: true } })).status, 400, 'Unsafe or absent listener stream must be rejected');
  }
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, timezone: 'Not/A_Timezone' } })).status, 400);
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, commentsOpen: 'false' } })).status, 400);
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', auth, body: { ...station, streamUrl: 'https://radio.example/live.mp3', streamEnabled: true } })).status, 200);
  assert.equal((await app.request('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, rawBody: '{broken' })).status, 400);
  assert.equal((await app.request('/api/comments', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, rawBody: 'plain text' })).status, 415);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'x'.repeat(40000) } })).status, 413);
  assert.equal((await app.request('/api/health')).status, 200);
});

test('schedule CRUD persists, sorts chronologically and filters real dates, weekdays and disabled entries', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const monday = '2026-12-07';
  const tuesday = '2026-12-08';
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
    assert.equal(typeof result.data.entry.id, 'string');
    created.push(result.data.entry);
  }
  const selectedMonday = await app.request(`/api/schedule?date=${monday}`);
  assert.deepEqual(selectedMonday.data.entries.map(entry => entry.title), ['Tarehe maalumu', 'Jumatatu', 'Kila siku']);
  assert.deepEqual((await app.request(`/api/schedule?date=${tuesday}`)).data.entries.map(entry => entry.title), ['Jumanne', 'Kila siku']);
  assert.equal((await app.request('/api/admin/schedule', { auth })).data.entries.length, 5);
  const modified = { ...entries[0], title: 'Darsa lililorekebishwa', start: '16:00', end: '16:30' };
  assert.equal((await app.request(`/api/admin/schedule/${created[0].id}`, { method: 'PUT', body: modified, auth })).data.entry.title, modified.title);
  assert.equal((await app.request(`/api/admin/schedule/${created[4].id}`, { method: 'DELETE', auth })).status, 200);
  assert.equal((await app.request('/api/admin/schedule', { auth })).data.entries.length, 4);
  const invalid = [
    daily('Muda si sahihi', '25:00', '26:00'),
    daily('Muda uliogeuzwa', '18:00', '17:00'),
    daily('Tarehe si sahihi', '08:00', '09:00', { recurrence: 'date', date: '2026-02-30' }),
    daily('Siku hazipo', '08:00', '09:00', { recurrence: 'weekly', weekdays: [] })
  ];
  for (const entry of invalid) assert.equal((await app.request('/api/admin/schedule', { method: 'POST', body: entry, auth })).status, 400);
  assert.equal((await app.request('/api/schedule?date=2026-02-30')).status, 400);
  await app.restart();
  assert.equal((await app.request(`/api/schedule?date=${monday}`)).data.entries.some(entry => entry.title === modified.title), true);
});

test('comments publish immediately and remain durable and removable by an admin', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  const name = 'Msikilizaji';
  const text = 'Tafadhali eleza mada hii <img src=x onerror=alert(1)>.';
  const submitted = await app.request('/api/comments', { method: 'POST', body: { name, text, website: '' } });
  assert.equal(submitted.status, 201);
  assert.equal(submitted.data.status, 'approved');
  assert.equal((await app.request('/api/comments')).data.comments[0].text, text);
  const published = await app.request('/api/admin/comments?status=approved&limit=20&offset=0', { auth });
  assert.equal(published.data.total, 1);
  assert.equal(published.data.comments[0].text, text);
  const id = published.data.comments[0].id;
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'pending' }, auth })).status, 200);
  assert.equal((await app.request('/api/comments')).data.comments.length, 0);
  assert.equal((await app.request('/api/admin/overview', { auth })).data.stats.pendingComments, 1);
  await app.restart();
  const returnedAuth = await app.login();
  assert.equal((await app.request('/api/admin/comments?status=pending', { auth: returnedAuth })).data.total, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'approved' }, auth: returnedAuth })).status, 200);
  const publicComments = await app.request('/api/comments');
  assert.equal(publicComments.data.comments.length, 1);
  assert.equal(publicComments.data.comments[0].name, name);
  assert.equal(publicComments.data.comments[0].text, text);
  assert.equal('ip' in publicComments.data.comments[0], false);
  assert.equal((await app.request('/api/admin/overview', { auth: returnedAuth })).data.stats.approvedComments, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'PATCH', body: { status: 'rejected' }, auth: returnedAuth })).status, 200);
  assert.equal((await app.request('/api/comments')).data.comments.length, 0);
  assert.equal((await app.request('/api/admin/comments?status=rejected', { auth: returnedAuth })).data.total, 1);
  assert.equal((await app.request(`/api/admin/comments/${id}`, { method: 'DELETE', auth: returnedAuth })).status, 200);
  assert.equal((await app.request('/api/admin/comments?status=all', { auth: returnedAuth })).data.total, 0);
  const audit = await app.request('/api/admin/audit', { auth: returnedAuth });
  assert.ok(audit.data.entries.length >= 3, 'Moderation changes must be auditable');
  assert.equal(audit.raw.includes(app.password), false);
  assert.equal(audit.raw.includes(returnedAuth.csrfToken), false);
});

test('closed comments and spam honeypots cannot create public or pending messages', async t => {
  const app = await fixture(t);
  const auth = await app.login();
  await app.request('/api/comments', { method: 'POST', body: { name: 'Robot', text: 'Ujumbe wa jaribio', website: 'https://spam.example' } });
  assert.equal((await app.request('/api/admin/comments?status=all', { auth })).data.total, 0);
  const station = (await app.request('/api/admin/station', { auth })).data.station;
  assert.equal((await app.request('/api/admin/station', { method: 'PUT', body: { ...station, commentsOpen: false }, auth })).status, 200);
  const closed = await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Ujumbe mwingine' } });
  assert.ok([403, 409].includes(closed.status));
  assert.equal((await app.request('/api/admin/comments?status=all', { auth })).data.total, 0);
});

test('password rotation verifies the old password and invalidates all prior sessions', async t => {
  const app = await fixture(t);
  const first = await app.login();
  const second = await app.login();
  const newPassword = `B-${randomBytes(32).toString('base64url')}`;
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: 'IncorrectOldPassword123', newPassword } })).status, 400);
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: app.password, newPassword: 'short' } })).status, 400);
  assert.equal((await app.request('/api/auth/password', { method: 'POST', auth: first, body: { currentPassword: app.password, newPassword } })).status, 200);
  assert.equal((await app.request('/api/auth/session', { auth: first })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/session', { auth: second })).data.authenticated, false);
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password } })).status, 401);
  assert.equal((await app.login(newPassword)).cookie.includes('='), true);
});

test('expired sessions stop authorizing requests on the server', async t => {
  const app = await fixture(t, { sessionTtlMs: 100 });
  const auth = await app.login();
  await pause(160);
  assert.equal((await app.request('/api/auth/session', { auth })).data.authenticated, false);
  assert.equal((await app.request('/api/admin/overview', { auth })).status, 401);
});

test('login and public comment rate limits persist across application restarts', async t => {
  const app = await fixture(t, { rateLimits: { loginMax: 2, loginWindowMs: 60000, commentMax: 2, commentWindowMs: 60000 } });
  for (let index = 0; index < 2; index++) {
    const wrong = await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: 'IncorrectPassword12345' } });
    assert.equal(wrong.status, 401);
  }
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: 'IncorrectPassword12345' } })).status, 429);
  for (let index = 0; index < 2; index++) assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: `Ujumbe namba ${index}` } })).status, 201);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Ujumbe wa ziada' } })).status, 429);
  await app.restart();
  assert.equal((await app.request('/api/auth/login', { method: 'POST', body: { email: app.email, password: app.password } })).status, 429);
  assert.equal((await app.request('/api/comments', { method: 'POST', body: { name: 'Mgeni', text: 'Jaribio baada ya restart' } })).status, 429);
});

test('public static serving never exposes dotfiles, private files, traversal paths or escaping symlinks', async t => {
  const app = await fixture(t);
  const home = await app.request('/');
  assert.equal(home.status, 200);
  assert.match(home.raw, /PUBLIC_PAGE/);
  for (const path of ['/supadmin', '/supadmin/']) {
    const admin = await app.request(path);
    assert.ok([200, 301, 308].includes(admin.status));
    if (admin.status === 200) assert.match(admin.raw, /ADMIN_LOGIN_SHELL/);
  }
  assert.equal((await app.request('/app.js')).status, 200);
  assert.equal(home.response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(home.response.headers.get('content-security-policy') || '', /script-src\s+'self'/);
  const paths = ['/.env', '/.hidden', '/server/app.mjs', '/data/masjiomar.sqlite', '/private/station.sqlite', '/leaked.txt', '/..%2f.env', '/%2e%2e/.env', '/assets/%2e%2e/%2e%2e/.env', '/%2e%2e%5c.env'];
  for (const path of paths) {
    const result = await new Promise((resolve, reject) => {
      const url = new URL(app.base);
      const request = httpRequest({ hostname: url.hostname, port: url.port, path, method: 'GET', headers: { Origin: ORIGIN } }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode, raw: Buffer.concat(chunks).toString('utf8') }));
      });
      request.on('error', reject);
      request.end();
    });
    assert.ok([400, 403, 404].includes(result.status), `Private path must not be served: ${path}`);
    assert.equal(result.raw.includes(app.sentinel), false);
    assert.equal(result.raw.includes(app.password), false);
  }
});


test('SQLite: admin searches comments by name and text with status and pagination', async t => {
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
  assert.equal((await app.request('/api/admin/comments?status=all&q=100%25', { auth })).data.total, 1);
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
