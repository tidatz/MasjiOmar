# MasjiOmar API contract

Runtime: Node.js 24 LTS. The primary Netlify deployment uses Netlify Functions and PostgreSQL through `@netlify/database`; the local/VPS alternative uses built-in `node:sqlite`, `node:http`, and `node:crypto`. Both implement the same public, authentication, and administrator API below. The first-admin HTTP setup endpoints are Netlify-only.
All routes on the same origin. Production target: https://masjidomar.online.
Public page `/`; admin shell/login `/supadmin` (and `/supadmin/`). No public admin navigation link.

## Conventions
- JSON requests/responses; `Content-Type: application/json` for JSON writes.
- Errors `{error: {code: "...", message: "Swahili explanation"}}`, meaningful HTTP status.
- Authentication: opaque HttpOnly SameSite=Strict cookie, Secure in production, server-side session expiry.
- Authenticated writes require header `X-CSRF-Token` obtained from login or session.
- State-changing requests require an exact allowed Origin. Tests supply their origin explicitly.
- All UI content must be inserted with textContent, never interpolated into HTML.
- Dates YYYY-MM-DD; times HH:mm; weekdays 0=Sunday ... 6=Saturday; timezone Africa/Dar_es_Salaam by default.

## Station shape (same shape public and admin; only public-safe values)
```
{
 name: "MasjiOmar",
 mosqueName: "Masjid Omar Bin Khatwaab",
 tagline: "Redio ya mtandaoni",
 timezone: "Africa/Dar_es_Salaam",
 streamUrl: "",
 streamEnabled: false,
 commentsOpen: true,
 announcement: "",
 program: { category: "Darsa na mawaidha", title: "Karibu MasjiOmar", subtitle: "Masjid Omar Bin Khatwaab" }
}
```
Logo is the exact owner-supplied image at `/assets/logo.webp` (root handles asset extraction).
Stream URL must be a public HTTPS listener URL without credentials, or empty. Server never proxies/fetches arbitrary URLs.
Enabling the stream with empty/invalid URL must fail validation. This app is a station website/control plane; an actual live source comes from the configured radio streaming server.

## Public
- GET `/api/health` -> `{ok:true}`
- GET `/api/station` -> `{station,serverTime:ISO}`
- GET `/api/schedule?date=YYYY-MM-DD` -> `{date,timezone,entries:[scheduleEntry]}`. Enabled matches only, sorted by start. Default date=station today.
- GET `/api/comments?limit=30` -> `{comments:[{id,name,text,createdAt}],total}`. Approved only, newest first.
- POST `/api/comments` body `{name,text,website?:""}` -> 201 `{status:"pending"}`; persistent shared DB, moderation required. Reject if comments closed. Names 2..60, messages 3..600. Server rate-limit and honeypot.

## Authentication
- GET `/api/auth/session` -> `{authenticated:false}` OR `{authenticated:true,user:{id,email,name,role:"super_admin"},csrfToken}`.
- POST `/api/auth/login` `{email,password}` -> same authenticated response; generic login errors, rate limited.
- POST `/api/auth/logout` -> `{ok:true}`; revoke server session, clear cookie.
- POST `/api/auth/password` `{currentPassword,newPassword}` -> `{ok:true}`; old password verified, revoke ALL account sessions, clear cookie. New password 12..128 chars.

## First administrator setup (Netlify only)

These endpoints support the first-use form at `/supadmin`; they are not general account registration. There are no default credentials.

- GET `/api/setup/status` -> `{required:boolean,enabled:boolean}`. `required` is true only when no administrator exists. `enabled` is true only when setup is required and the server has a valid `MASJIOMAR_SETUP_TOKEN`.
- `{required:true,enabled:true}` shows the first-account form; `{required:true,enabled:false}` shows owner configuration instructions; `{required:false,enabled:false}` shows normal login.
- POST `/api/setup` body `{name,email,password,token}` -> 201 `{created:true}`. Name 2..80 chars, valid email up to 254 chars, password 12..128 chars. `confirmPassword` is checked in the UI and is not sent. The token is a server-configured secret of 32..512 characters, with no whitespace and at least eight distinct characters; prefer 64 random hexadecimal characters. Set it as `MASJIOMAR_SETUP_TOKEN` in Netlify Functions/all scopes and redeploy.
- Setup is rate limited and requires an exact allowed Origin; it does not require an authenticated session or a CSRF header. Invalid/disabled tokens return 403; an existing administrator returns 409. A database transaction and row lock prevent concurrent requests from creating multiple first administrators.
- Success creates the account without logging in. Clear submitted password/token fields and return to normal login. Send the token only in the JSON body; never include it in URLs, browser storage, logs, or responses. Once any administrator exists, setup remains closed even if the environment token is retained.
- The native SQLite backend returns 404 for these endpoints; the UI silently uses normal login and the owner creates the SQLite account with `npm run setup`. Other status-request errors must show a retry state, not assume setup is complete.

## Administrator
All `/api/admin/*` require authenticated super_admin.
- GET `/api/admin/overview` -> `{stats:{approvedComments,pendingComments,rejectedComments,scheduleEntries},station,recentComments:[comment],audit:[auditEntry]}`
- GET `/api/admin/station` -> `{station}`
- PUT `/api/admin/station` full station body -> `{station}`. Owner settings stored transactionally, audit action.
- GET `/api/admin/schedule` -> `{entries:[scheduleEntry]}` all records including disabled.
- POST `/api/admin/schedule` entry without id -> 201 `{entry}`
- PUT `/api/admin/schedule/:id` entry without id -> `{entry}`
- DELETE `/api/admin/schedule/:id` -> `{ok:true}`
- GET `/api/admin/comments?status=pending|approved|rejected|all&limit=20&offset=0` -> `{comments:[comment],total,hasMore}`
- PATCH `/api/admin/comments/:id` `{status:"approved"|"rejected"|"pending"}` -> `{comment}`
- DELETE `/api/admin/comments/:id` -> `{ok:true}`
- GET `/api/admin/audit?limit=30` -> `{entries:[auditEntry]}`

Schedule entry: `{id,title,speaker,start,end,recurrence:"daily"|"weekly"|"date",weekdays:[],date:"",enabled:true,createdAt,updatedAt}`.
End must be later than start (split overnight slots into two entries). Weekly requires nonempty distinct weekdays. Date recurrence requires a real date. Description/speaker may be blank.
Admin comment: `{id,name,text,status,createdAt,updatedAt}`.
Audit entry: `{id,action,detail,actor,createdAt}`; no tokens, passwords or session IDs.

## Backend exports / test entry

### Native Node / SQLite

`server/app.mjs` exports `createApp(options={})` returning `{server,db,close}`. `server` is a node:http Server, not auto-listening. `close()` cleans timers/database and closes server; may be async.
Options: `{dbPath,publicOrigin,secureCookies,trustProxy,publicDir,sessionTtlMs,rateLimits}`.
Use ephemeral port server.listen(0,'127.0.0.1') in tests; publicOrigin may be set after listening via trusted options or derive host ONLY when publicOrigin empty in development. Production must enforce configured origin.
`server/database.mjs` exports `openDatabase(dbPath)` and schema migration.
`server/auth.mjs` exports `createAdmin(db,{email,name,password})` for setup/test; setup refuses an existing admin by default. Store password only as scrypt hash with random salt.
`server/index.mjs` handles .env loading, production configuration, startup and graceful shutdown.

### Netlify / PostgreSQL

`server/netlify/handler.mjs` exports `createNetlifyHandler(options)` with an injected asynchronous PostgreSQL adapter exposing `query` and `transaction`, plus `allowedOrigins`, `setupToken`, and optional session/rate-limit settings. `netlify/functions/api.mjs` supplies the platform database, trusted deployment origins, and `MASJIOMAR_SETUP_TOKEN`; it handles `/api/*`. Migrations live in `netlify/database/migrations/`. No SQLite file or in-memory fallback is used for production data.

## Deployment

Netlify: deploy through the Git build with `npm ci`, `npm run build`, publish directory `public`, and functions directory `netlify/functions`. PostgreSQL migrations run through Netlify Database. Create the first administrator at `/supadmin` using the one-time setup flow above; `npm run setup` does not create a PostgreSQL administrator. See [NETLIFY.md](NETLIFY.md).

Local/VPS: persistent SQLite data stays outside `public`; migrations are automatic. CLI `npm run setup` creates the first SQLite administrator with an interactive hidden password. Docker + Caddy deployment files are supplied. Both deployments require a separate HTTPS radio audio source; Netlify Functions do not host Icecast or the encoder. Real database files, environment secrets, logs and test artifacts are excluded from distribution.
