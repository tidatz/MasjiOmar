# Ukaguzi wa MasjiOmar v1.1.0

Tarehe: **7 Desemba 2026**, saa za Afrika/Dar es Salaam. Matokeo haya yanahusu source code na ukaguzi wa production baada ya redeploy ya saa **00:40 EAT**. DNS, TLS, redirects na API ya domain kuu zimehakikiwa kando na majaribio ya ndani; chanzo halisi cha audio bado hakijajaribiwa.

## Matokeo yaliyothibitishwa

| Ukaguzi | Matokeo |
|---|---|
| Syntax ya JavaScript na references za HTML | **PASS** — modules 23, IDs za HTML na external script references |
| Build ya Netlify Functions | **PASS** — bundle ya native Request/Response; haina imports za SQLite wala static exposure ya server files |
| HTTP integration tests | **PASS — 12/12** kwa Node.js 24.22.3 na SQLite halisi |
| Netlify/PostgreSQL integration tests | **PASS — 16/16** kwa PGlite 0.6.1, migration na SQL halisi; hakuna mock ya query results |
| Usanidi wa Netlify | **PASS** — TOML halali, `public` pekee inachapishwa, `/supadmin` rewrite na `/api/*` function route |
| First-admin UI | **PASS** — DOM references na majaribio ya state transitions; token/password hazihifadhiwi kwenye URL au localStorage |
| Netlify production deployment | **PASS** — `main@a66a09b`, deployment `6b15d648a193e3652c50b59d`, saa 00:40 EAT; build sekunde 15, deploy sekunde 14. Deployment ya kwanza ilikuwa imechapisha Function moja na kutumia migration moja kwenye production |
| Netlify Database connectivity | **PASS** — `https://masjidomar.online/api/health` ilirudisha `{ "ok": true }` baada ya query ya database |
| Tovuti ya production | **PASS** — ukurasa wenye logo halisi, cream/gold neumorphism na Arabic patterns unaonekana kwenye `https://masjidomar.online/` |
| First-admin production state | **EXPECTED** — `https://masjidomar.online/supadmin` inaonyesha maandalizi yaliyofungwa; `/api/setup/status` ilirudisha `{ "required": true, "enabled": false }`. Admin na setup token bado havijawekwa |
| DNS ya custom domain | **PASS** — rekodi za Namecheap zimehifadhiwa; Netlify imeripoti **DNS verification successful** |
| TLS ya custom domain | **PASS** — Netlify **HTTPS enabled**; Let's Encrypt inahusu `masjidomar.online` na `www.masjidomar.online`, cheti kiliundwa 7 Desemba 2026, 00:39 EAT |
| Redirects | **PASS** — HTTP ya domain kuu inaelekezwa HTTPS; `https://www.masjidomar.online/` inaelekezwa `https://masjidomar.online/` |
| Origin ya Function | **PASS** — `PUBLIC_ORIGIN=https://masjidomar.online`, scope **Functions**, context **Production**, imetumika kwenye redeploy iliyohakikiwa |
| Uthibitisho wa registrant contact email | **PENDING** — Namecheap inaonyesha **Needs to be verified**; mmiliki anahitaji kukamilisha uthibitisho wa barua pepe ya usajili wa domain |
| Logo ya mmiliki | **PASS** — SHA-256 ya asset ni sawa na faili lililotolewa; jina limepewa extension inayolingana na WEBP bytes zake |
| CLI ya kuunda admin, reset na backup | **PASS** kwenye database za muda |
| Ukurasa wa wasikilizaji kwenye browser | **PASS** — neumorphism, logo, Arabic patterns, player, mada, maoni na ratiba vinaonekana |
| Kutuma maoni kupitia browser ya local SQLite | **PASS** — rekodi moja iliingia database ya majaribio kama `pending` na haikuonekana kwenye maoni ya umma; hili si jaribio la kuandika data ya production |
| Player bila stream iliyowekwa | **PASS** — ilionyesha ujumbe wa kutokuwepo kwa matangazo; haikudai kwamba audio inacheza |
| Ukurasa `/supadmin` wa local SQLite | **PASS** — login page inaonekana, ikiwa na email na password; hakuna dashboard/data inayofunguliwa bila session. Hali ya production ipo kwenye mstari wa first-admin hapo juu |

### Rekodi za DNS zilizohifadhiwa

| Host | Aina | Thamani | TTL |
|---|---|---|---|
| `@` / `masjidomar.online` | ALIAS | `apex-loadbalancer.netlify.com` | Dakika 1 |
| `www` | CNAME | `masjidomari.netlify.app` | Dakika 30 |

ALIAS ya `@` imechukua nafasi ya URL redirect ya awali kwenye Namecheap. Dashboard ya Netlify inaonyesha cheti cha TLS kujisasisha kiotomatiki kabla ya **6 Machi 2027**. Matokeo haya ni snapshot ya ukaguzi, si ufuatiliaji unaoendelea.

### Integration tests zinahusu nini?

1. Data ya umma inapatikana, na admin endpoints zinahitaji authentication.
2. Login errors hazifichui uwepo wa email; sessions tofauti na logout zinafanya kazi.
3. Secure-cookie configuration na kuhifadhi hashes badala ya session tokens/passwords za wazi.
4. CSRF token na exact Origin checks, pamoja na token isiyo halali yenye Unicode.
5. Validation ya field types, stream URL, timezone na request size.
6. Ratiba: create/update/delete, mpangilio wa muda, siku za wiki/tarehe na persistence baada ya restart.
7. Maoni: kupokea, kusubiri ukaguzi, kuidhinisha, kukataa, kufuta na kusasisha takwimu.
8. Kufunga mapokezi ya maoni na honeypot ya spam.
9. Kubadilisha password na kufuta sessions zote.
10. Session expiry.
11. Rate limits zinazohifadhiwa kwenye database.
12. Ulinzi wa static files dhidi ya traversal, dotfiles, private files na symlink inayotoka public directory.

## Mipaka ya ukaguzi

- Integration tests za Postgres zimetumia PGlite ndani ya mazingira ya ukaguzi. Production connectivity imehakikiwa tofauti kwa API health check kwenye Netlify baada ya migration kufanikiwa. Authenticated dashboard ya production bado inasubiri mmiliki kuunda akaunti yake.
- Netlify tests zinajumuisha setup ya admin mmoja chini ya requests zinazoshindana, secure cookies, CSRF/Origin, moderation, ratiba, persistence baada ya restart, persistent rate limits, session expiry na password rotation. Regression mbili zinazuia login iliyochelewa kutumia password ya zamani na mutation iliyokuwa njiani baada ya logout.

- Dashboard baada ya login imekaguliwa kupitia source/DOM references na API integration tests; mzunguko mzima wa authenticated dashboard haukuendeshwa kwa browser katika mazingira haya.
- Responsive CSS imejumuishwa na kukaguliwa kwenye source. Jaribio kwenye simu halisi/aina mbalimbali za browser halijafanywa.
- Hakuna stream halisi ya msikiti iliyotolewa. Audio ya moja kwa moja, codec compatibility na encoder havijajaribiwa na chanzo halisi cha sauti.
- Docker Engine haikupatikana kwenye mazingira ya ukaguzi. Docker images, Caddy certificate issuance na optional Icecast stack hazijaendeshwa hapa. Configuration na nyaraka zimekaguliwa; fanya deployment smoke test kwenye server lengwa.
- DNS, TLS, redirects, public page, `/supadmin` na `/api/health` zimehakikiwa kwenye domain kuu. Login na mabadiliko ya admin kwenye production bado vinahitaji akaunti kuundwa na mmiliki; Namecheap pia bado inahitaji uthibitisho wa registrant contact email.
- Hakuna load test, penetration test ya nje au security certification iliyofanywa. Toleo la Netlify linatumia Postgres inayoshirikishwa na function instances; toleo la Docker/Node hutumia SQLite kwenye persistent local disk ya instance moja.

## Kurudia ukaguzi kwenye kompyuta/server

```sh
npm ci
npm run build
npm run check
npm test
```

Kabla ya kipindi cha kwanza, ingia kwenye `/supadmin`, hifadhi mada, ongeza ratiba, tuma na uidhinishe maoni ya jaribio, kisha sikiliza stream halisi kutoka kifaa cha pili. Hakikisha HTTPS na backup vinafanya kazi kwenye server hiyo.

Akaunti na database zilizotumika kwenye ukaguzi hazimo kwenye repository. Kwenye Netlify, admin wa kwanza huundwa kupitia `/supadmin` baada ya kuweka setup token ya siri kama ilivyoelezwa kwenye `docs/NETLIFY.md`. `npm run setup` ni kwa toleo la Node/SQLite pekee.
