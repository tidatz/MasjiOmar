# Ukaguzi wa MasjiOmar v1.1.0

Tarehe: **7 Desemba 2026**, saa za Afrika/Dar es Salaam. Matokeo haya yanahusu source code hii. Hali ya deployment ya Netlify inaonekana kwenye dashboard ya project; kupita majaribio ya ndani peke yake hakuthibitishi DNS, database ya production au audio ya moja kwa moja.

## Matokeo yaliyothibitishwa

| Ukaguzi | Matokeo |
|---|---|
| Syntax ya JavaScript na references za HTML | **PASS** — modules 23, IDs za HTML na external script references |
| Build ya Netlify Functions | **PASS** — bundle ya native Request/Response; haina imports za SQLite wala static exposure ya server files |
| HTTP integration tests | **PASS — 12/12** kwa Node.js 24.22.3 na SQLite halisi |
| Netlify/PostgreSQL integration tests | **PASS — 16/16** kwa PGlite 0.6.1, migration na SQL halisi; hakuna mock ya query results |
| Usanidi wa Netlify | **PASS** — TOML halali, `public` pekee inachapishwa, `/supadmin` rewrite na `/api/*` function route |
| First-admin UI | **PASS** — DOM references na majaribio ya state transitions; token/password hazihifadhiwi kwenye URL au localStorage |
| Netlify production deployment | **PASS** — commit `cfe1e27`, deployment `6b15d029e8b148616ae41570`; published, Function moja, migration moja kwenye production |
| Netlify Database connectivity | **PASS** — `https://masjidomari.netlify.app/api/health` ilirudisha `{ "ok": true }` baada ya query ya database |
| Tovuti ya production | **PASS** — ukurasa wenye logo halisi, cream/gold neumorphism na Arabic patterns unaonekana kwenye `https://masjidomari.netlify.app/` |
| First-admin production state | **EXPECTED** — `/supadmin` inaonyesha maandalizi; `/api/setup/status` ilirudisha `{ "required": true, "enabled": false }` kabla ya mmiliki kuweka secret |
| Custom domain | **PENDING** — `masjidomar.online` na `www.masjidomar.online` zimeongezwa; DNS verification na custom-domain TLS bado zinahitaji kukamilika |
| Logo ya mmiliki | **PASS** — SHA-256 ya asset ni sawa na faili lililotolewa; jina limepewa extension inayolingana na WEBP bytes zake |
| CLI ya kuunda admin, reset na backup | **PASS** kwenye database za muda |
| Ukurasa wa wasikilizaji kwenye browser | **PASS** — neumorphism, logo, Arabic patterns, player, mada, maoni na ratiba vinaonekana |
| Kutuma maoni kupitia browser | **PASS** — rekodi moja iliingia database kama `pending` na haikuonekana kwenye maoni ya umma |
| Player bila stream iliyowekwa | **PASS** — ilionyesha ujumbe wa kutokuwepo kwa matangazo; haikudai kwamba audio inacheza |
| Ukurasa `/supadmin` | **PASS** — login page inaonekana, ikiwa na email na password; hakuna dashboard/data inayofunguliwa bila session |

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
- Custom domain `masjidomar.online` inahitaji DNS na TLS zilizo halali. Usichukulie default URL ya Netlify kuwa uthibitisho kwamba custom domain imeunganishwa.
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
