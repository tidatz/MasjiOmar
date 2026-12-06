# Ukaguzi wa MasjiOmar v1.0.0

Tarehe: **6 Desemba 2026**. Matokeo haya yanahusu source code iliyomo kwenye package hii; hayamaanishi kwamba domain ya production imechapishwa.

## Matokeo yaliyothibitishwa

| Ukaguzi | Matokeo |
|---|---|
| Syntax ya JavaScript na references za HTML | **PASS** — modules 17, IDs za HTML na external script references |
| HTTP integration tests | **PASS — 12/12** kwa Node.js 24.22.3 na SQLite halisi |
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

- Dashboard baada ya login imekaguliwa kupitia source/DOM references na API integration tests; mzunguko mzima wa authenticated dashboard haukuendeshwa kwa browser katika mazingira haya.
- Responsive CSS imejumuishwa na kukaguliwa kwenye source. Jaribio kwenye simu halisi/aina mbalimbali za browser halijafanywa.
- Hakuna stream halisi ya msikiti iliyotolewa. Audio ya moja kwa moja, codec compatibility na encoder havijajaribiwa na chanzo halisi cha sauti.
- Docker Engine haikupatikana kwenye mazingira ya ukaguzi. Docker images, Caddy certificate issuance na optional Icecast stack hazijaendeshwa hapa. Configuration na nyaraka zimekaguliwa; fanya deployment smoke test kwenye server lengwa.
- DNS, hosting na domain `masjidomar.online` hazijabadilishwa. Domain itaanza kuonyesha mfumo baada ya deployment na DNS sahihi.
- Hakuna load test, penetration test ya nje au security certification iliyofanywa. App hii imeundwa kwa instance moja yenye SQLite kwenye persistent local disk.

## Kurudia ukaguzi kwenye kompyuta/server

```sh
npm run check
npm test
```

Kabla ya kipindi cha kwanza, ingia kwenye `/supadmin`, hifadhi mada, ongeza ratiba, tuma na uidhinishe maoni ya jaribio, kisha sikiliza stream halisi kutoka kifaa cha pili. Hakikisha HTTPS na backup vinafanya kazi kwenye server hiyo.

Akaunti na database zilizotumika kwenye ukaguzi hazimo ndani ya ZIP ya source code. `npm run setup` huunda akaunti ya mmiliki wakati wa ufungaji.
