# MasjiOmar — Radio + Backend + Super Admin

Project kamili ya ukurasa wa wasikilizaji, API, database na usimamizi wa redio ya **Masjid Omar Bin Khatwaab**. Inatumia logo halisi iliyotolewa na mmiliki, rangi za krimu/dhahabu na UI ya neumorphism.

## Njia za kuingia

| Sehemu | URL baada ya deployment ya domain |
|---|---|
| Wasikilizaji | `https://masjidomar.online/` |
| Super Admin | `https://masjidomar.online/supadmin` |

Msimamizi anaandika URL kwenye address bar ya browser. Ukurasa wa wasikilizaji hauna link ya admin. `/supadmin` ina login; kujua URL hakutoi ruhusa za kusoma au kubadilisha data.

**Source code hii haijachapisha au kuunganisha domain yenyewe.** Domain itaonyesha project baada ya hosting na DNS kusanidiwa.

## Kilichopo

- Radio player ya sauti, mawimbi yanayofuata hali ya kucheza, Play/Pause, sauti/mute, retry na player ndogo wakati wa kusogeza ukurasa.
- Taarifa za mada, kitabu/mzungumzaji, aina ya maudhui na tangazo fupi, zinazobadilishwa na Super Admin.
- Ratiba ya kila siku, siku za wiki au tarehe maalumu.
- Maoni ya pamoja yanayohifadhiwa SQLite; mapya yanasubiri idhini kabla ya kuonekana hadharani.
- Dashboard ya takwimu halisi za maoni na ratiba pamoja na historia ya shughuli.
- Login, logout, password preview, kubadilisha password na kufuta sessions zote baada ya password change/reset.
- Password hashing, server-side sessions, CSRF, Origin checks, rate limits na validation ya API.
- CLI ya kuunda admin wa kwanza, kurejesha nenosiri na kutengeneza backup.
- Docker + Caddy kwa deployment ya HTTPS; Icecast ya hiari kwa seva ya sauti.

## Teknolojia na mahitaji

| Eneo | Teknolojia |
|---|---|
| Frontend | HTML, CSS, JavaScript; hakuna framework/CDN |
| Backend | Node.js **24 LTS** (`>=24 <25`) |
| Database | SQLite kupitia `node:sqlite`, migration inaanza kiotomatiki |
| Passwords | scrypt yenye random salt |
| Hosting | Node process/container yenye disk ya kudumu |
| HTTPS | Caddy katika Docker stack |
| Sauti ya moja kwa moja | Stream iliyopo, au Icecast iliyojumuishwa kwa hiari |

Hakuna npm runtime dependency na hakuna `npm install` inayohitajika. SQLite itumike kwenye **instance moja** ya app yenye volume ya kudumu. Faili la database lisiwe kwenye public directory, na lisitumike kama volume ya pamoja kwa replicas nyingi.

## Kuanza kwenye kompyuta

1. Sakinisha Node.js 24 LTS.
2. Fungua terminal ndani ya folder la project.
3. Nakili `.env.example` kwenda `.env`.
4. Unda akaunti yako ya kwanza:

```sh
npm run setup
```

Utaulizwa jina, email, nenosiri na kurudia nenosiri. Nenosiri halionekani unapoliandika; tumia herufi 12–128. **Hakuna default email au password.** Hakuna public signup endpoint ya Super Admin.

5. Anzisha app:

```sh
npm start
```

6. Fungua `http://localhost:3000` na `http://localhost:3000/supadmin`.

Kwa development yenye restart baada ya code kubadilika:

```sh
npm run dev
```

`npm run dev -- --host 127.0.0.1 --port 4173 --strictPort` pia inakubalika. Production hutumia `npm start` na env variables zake.

## Jinsi ya kutumia Super Admin

### 1. Ingia

Andika `masjidomar.online/supadmin` kwenye address bar, kisha tumia email na password ulizounda wakati wa setup. Login page haifanyi password reset kwa email; mmiliki mwenye server access anaweza kutumia CLI iliyo chini.

### 2. Matangazo na mada

Weka kichwa cha mada, subtitle, aina ya maudhui na stream URL. Subtitle inaweza kuwa mwandishi, mzungumzaji, jina la kitabu au maelezo yanayofaa.

**Ruhusu kusikiliza** huwezesha player kutumia stream URL hiyo. Switch hii haichukui sauti ya microphone na haiwashi encoder. Chanzo cha sauti kinapaswa tayari kupeleka audio kwenye seva ya radio.

Usiweke source password au Icecast admin password kwenye stream URL. Hii ni listener URL ya umma ya HTTPS; authentication ya broadcaster inabaki kwenye encoder na server.

Wasikilizaji hupokea mabadiliko ya mada/mipangilio kwa polling kila takribani sekunde 15. Kubadilisha maandishi hakusimamishi audio. Stream ikizimwa kwenye dashboard, player husimamishwa baada ya kupokea hali mpya. Kubadilisha URL wakati mtu anasikiliza huunganisha source mpya.

### 3. Ratiba

Tumia muda wa saa 24. Chagua kurudia kila siku, siku maalumu za wiki, au tarehe moja. Mwisho lazima uwe baada ya mwanzo siku hiyo hiyo. Gawa kipindi kinachovuka usiku wa manane katika vipengele viwili.

Ratiba inaelezea vipindi. **Haianzishi au kubadilisha sauti kiotomatiki**; encoder/source ndiyo inarusha audio. Kichwa kinachoonekana kwenye player kinasimamiwa kwenye sehemu ya matangazo na mada.

### 4. Maoni

Msikilizaji anatuma jina na maoni. Maoni huhifadhiwa kama `pending`; admin anaweza kuidhinisha, kukataa, kurudisha kusubiri au kufuta. Maoni yaliyoidhinishwa tu ndiyo hutolewa na API ya umma. Maoni mapya/maamuzi huonekana kwa wasikilizaji baada ya kusasishwa kwa ukurasa au polling ya takribani sekunde 30.

Unaweza kufunga kupokea maoni bila kuondoa maoni yaliyoidhinishwa.

### 5. Mipangilio na akaunti

Badilisha jina la redio/msikiti, maelezo mafupi, timezone na tangazo. Logo ni asset halisi ya mmiliki kwenye `public/assets/logo.webp`; haijabadilishwa wala kubuniwa upya.

Kubadilisha password kunahitaji password ya sasa na kunafuta sessions zote za akaunti. Utahitaji kuingia tena.

## Deployment kwenye masjidomar.online kwa Docker

Unahitaji server yenye Docker Engine + Docker Compose, disk ya kudumu, na uwezo wa kusimamia DNS ya domain.

1. Pakia project kwenye server.
2. Weka DNS `A` ya `masjidomar.online` kuelekea public IPv4 ya server. Ikiwa una `AAAA`, ihakikishe inaelekea IPv6 inayofanya kazi; usiache rekodi ya zamani isiyofanya kazi.
3. Ruhusu ports 80 na 443 kufikiwa kwa HTTP/HTTPS. App port 3000 na Icecast port 8000 hazifunguliwi hadharani katika compose hii.
4. Nakili `.env.example` kuwa `.env`; hakikisha `DOMAIN=masjidomar.online`.
5. Build na unda admin kwenye database volume:

```sh
docker compose build app
docker compose run --rm -it app npm run setup
docker compose up -d
```

Compose inaweka production env, `PUBLIC_ORIGIN=https://masjidomar.online`, secure cookies, private proxy na persistent SQLite volume. Caddy inashughulikia HTTPS baada ya domain kuelekea server na ports kufikiwa.

Fungua `/supadmin`, ingia, kisha weka mada, ratiba na stream yako.

Amri za kuangalia huduma:

```sh
docker compose ps
docker compose logs --tail=80 app
docker compose logs --tail=80 caddy
```

Usitumie `docker compose down -v` isipokuwa unakusudia kufuta volumes zenye data. Mabadiliko ya code yanaweza kuwekwa kwa `docker compose up -d --build`; database inaendelea kwenye volume yake.

### Hosting nyingine

Tumia host inayoweza kuendesha Node 24 process na kuipa persistent disk. Weka `NODE_ENV=production`, `PUBLIC_ORIGIN=https://masjidomar.online` na `DATABASE_PATH` kwenye disk hiyo. Weka `TRUST_PROXY=true` tu nyuma ya reverse proxy unayoidhibiti ambayo ndiyo njia pekee ya kufikia app.

Hii si package ya static HTML ya Netlify Drop. Inahitaji backend inayoendelea kuendeshwa na database ya kudumu. Frontend, API na `/supadmin` zimeandaliwa kutumika kwenye origin moja.

## Chaguo A: tumia stream URL uliyonayo

Weka direct HTTPS audio URL katika Super Admin → Matangazo na mada. Tumia format/codec inayoungwa mkono na vivinjari vya wasikilizaji. Player hii hutumia native `<audio>`; haina JavaScript HLS engine.

URL ya video ya YouTube, homepage au playlist inayohitaji programu nyingine si direct audio stream. URL isijumuishe login/password. Audio huanza baada ya msikilizaji kubonyeza Play.

## Chaguo B: tumia Icecast iliyojumuishwa

Kutoka project root, tengeneza credentials binafsi:

```sh
node scripts/generate-stream-secrets.mjs
```

Hii huunda `.env.radio` kwa permissions za faragha; haiandiki passwords kwenye terminal na haibadilishi faili lililopo. Faili hili lisipakiwe GitHub au kushirikiwa hadharani.

Anzisha stack yenye audio server:

```sh
docker compose -f compose.yaml -f compose.streaming.yaml up -d --build
```

Icecast huwekwa nyuma ya Caddy. Listener mount ni:

```text
https://masjidomar.online/radio/live.mp3
```

Weka URL hiyo kwenye Super Admin baada ya encoder kuanza kutuma sauti.

**Njia ya broadcaster:** image hii hutumia package ya Icecast ya Debian Bookworm.
Source uploads zake zitumie muunganisho wa moja kwa moja kwenda Icecast kupitia
SSH tunnel, badala ya HTTP reverse proxy. Hii huepusha tofauti za `SOURCE`,
HTTP PUT na chunked uploads katika Icecast 2.4.x.

Kwenye kompyuta yenye encoder, fungua SSH tunnel kwenda server yako:

```sh
ssh -N -L 127.0.0.1:18000:127.0.0.1:8000 USER@SERVER_IP
```

Badilisha `USER` na `SERVER_IP` kwa taarifa zako za SSH. Iache terminal hiyo
ikiwa wazi wakati wa matangazo. Port 8000 ya server imefungwa kwenye loopback
pekee na haiwezi kufikiwa moja kwa moja kutoka intaneti. Encoder inaweza
kutumia muunganisho wa kawaida wa Icecast kupitia tunnel hiyo:

| Setting | Thamani |
|---|---|
| Server | `127.0.0.1` |
| Port | `18000` |
| TLS/SSL kwenye encoder | Imezimwa kwa localhost hii; SSH tunnel inasimba muunganisho kwenda server |
| Mount | `/live.mp3` |
| Username | `source` |
| Password | `ICECAST_SOURCE_PASSWORD` kutoka `.env.radio` |
| Audio | MP3 kwa mount hii |

Chanzo kinachoendeshwa kwenye private Docker network hiyo hiyo kinaweza
kuunganisha moja kwa moja na `icecast:8000`, mount `/live.mp3`, bila SSH tunnel.
Route ya umma `/radio/live.mp3` ni ya kusikiliza tu (GET/HEAD), si ya kutuma
sauti. Fanya majaribio ya encoder, tunnel na listener kabla ya kipindi halisi.
Docker build, Icecast runtime na matangazo ya encoder havikuweza kujaribiwa
katika mazingira yaliyotumika kuandaa project hii.

Microphone/mixer/kompyuta au kifaa kingine ndicho chanzo cha audio. Icecast husambaza audio hiyo kwa wasikilizaji. Bila source iliyounganishwa, mount inaweza kurudisha 404 na player itaonyesha hitilafu yenye retry; haitengenezi sauti ya bandia.

Icecast admin routes hazijawekwa hadharani kupitia Caddy. Login ya Super Admin ya website ni tofauti na source/admin credentials za Icecast. Audio server ina kikomo cha configuration cha listeners 200; uwezo halisi hutegemea server na bandwidth, hivyo kipimo cha load kinahitajika kwa idadi kubwa.

## Backup na recovery

Kwenye Node ya moja kwa moja:

```sh
npm run backup -- ./backups/masjiomar-backup.sqlite
```

Kwenye Docker:

```sh
docker compose exec app npm run backup -- /app/backups/masjiomar-backup.sqlite
docker compose cp app:/app/backups/masjiomar-backup.sqlite ./masjiomar-backup.sqlite
```

Backup inatumia SQLite online backup; tumia jina jipya kila mara kwa sababu script inakataa overwrite. Backup ina data ya mfumo na taarifa nyeti za uthibitishaji zilizohashiwa: ihifadhi sehemu binafsi. Weka nakala nje ya server hiyo hiyo.

Kwa restore: simamisha app, hifadhi database ya sasa na sidecar zake kama nakala ya kurejea, kisha tumia snapshot kwenye path ya `DATABASE_PATH` bila kuchanganya WAL/SHM za database ya zamani. Hakikisha owner/permissions, kisha anzisha app tena. Mtu anayesimamia server afanye hatua hii; backup ya zamani inaweza kurudisha sessions ambazo zilifutwa baadaye, hivyo reset password/revoke sessions baada ya recovery ya tukio la usalama.

Umesahau password?

```sh
npm run reset-admin
```

Au Docker:

```sh
docker compose exec -it app npm run reset-admin
```

Utaulizwa email na password mpya kwa faragha. Sessions zote za akaunti hufutwa. Hii haihitaji kuweka password ndani ya HTML.

## Ukaguzi

```sh
npm run check
npm test
```

Majaribio ya integration hutumia HTTP server na SQLite halisi katika temporary directories. Yanakagua authentication, cookies, CSRF/Origin, validation, ratiba, moderation, persistence baada ya restart, session expiry/password rotation, rate limits na static file protection.

Angalia `docs/VERIFICATION.md` kwa matokeo na mipaka ya ukaguzi wa toleo hili. Hakuna akaunti, database ya majaribio, `.env` yenye secrets au credentials zilizosambazwa kwenye ZIP.

## Muundo wa project

| Path | Kazi |
|---|---|
| `public/index.html`, `style.css`, `app.js` | Ukurasa wa wasikilizaji |
| `public/supadmin.html`, `admin.css`, `admin.js` | Login na Super Admin |
| `public/assets/` | Logo halisi, fonti na leseni zake |
| `server/` | API, database, authentication, validation na static hosting |
| `scripts/` | Setup, password reset, backup na ukaguzi |
| `tests/` | HTTP integration tests |
| `deploy/` | HTTPS proxy na optional audio server |
| `docs/API-CONTRACT.md` | API contract |
| `data/` | Database ya runtime; haitumwi ndani ya ZIP |

## Vyanzo vya kiufundi

- [Node.js 24 SQLite na backup](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html)
- [OWASP: session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP: CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [Icecast: basic setup](https://icecast.org/docs/icecast-latest/basic_setup/)
- [Icecast: configuration](https://icecast.org/docs/icecast-latest/config_file/)
- [Debian Bookworm: package ya Icecast](https://packages.debian.org/bookworm/icecast2)
- [Icecast 2.4: kikomo cha HTTP PUT chunked uploads](https://www.icecast.org/news/icecast-release-2_4_2/)
- [Caddy: reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Program code imeandaliwa kwa project hii. Picha ya utambulisho ni ya mmiliki aliyeitoa. Fonti zilizopachikwa zinabaki chini ya leseni zao za OFL; notices kamili zipo kwenye `docs/FONT-LICENSES.txt` na `public/assets/FONT-LICENSES.txt`.
