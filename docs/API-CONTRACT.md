# MasjiOmar API contract

Runtime: Node.js 24 LTS, built-in node:sqlite, node:http, node:crypto; no npm runtime dependencies.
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
`server/app.mjs` exports `createApp(options={})` returning `{server,db,close}`. `server` is a node:http Server, not auto-listening. `close()` cleans timers/database and closes server; may be async.
Options: `{dbPath,publicOrigin,secureCookies,trustProxy,publicDir,sessionTtlMs,rateLimits}`.
Use ephemeral port server.listen(0,'127.0.0.1') in tests; publicOrigin may be set after listening via trusted options or derive host ONLY when publicOrigin empty in development. Production must enforce configured origin.
`server/database.mjs` exports `openDatabase(dbPath)` and schema migration.
`server/auth.mjs` exports `createAdmin(db,{email,name,password})` for setup/test; setup refuses an existing admin by default. Store password only as scrypt hash with random salt.
`server/index.mjs` handles .env loading, production configuration, startup and graceful shutdown.

## Deployment
Persistent SQLite data outside public directory; migrations automatic. No built-in default credentials. CLI `npm run setup` creates first admin with interactive hidden password. Docker + Caddy deployment files supplied by root. All real database files, environment secrets, logs and test artifacts excluded from distribution.
