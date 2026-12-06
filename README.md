# MasjiOmar — Radio + Backend + Super Admin

Project kamili ya ukurasa wa wasikilizaji, API, database na usimamizi wa redio ya **Masjid Omar Bin Khatwaab**. Inatumia logo halisi iliyotolewa na mmiliki, rangi za krimu/dhahabu na UI ya neumorphism.

**Njia kuu ya deployment ni Netlify kupitia GitHub, Netlify Functions na Netlify Database (PostgreSQL).** Toleo la Node + SQLite bado lipo kwa kompyuta ya development au VPS/Docker. Njia hizi mbili zinatumia frontend na API paths zilezile, lakini database na namna ya kuunda admin wa kwanza vinatofautiana.

## Njia za kuingia

| Sehemu | URL ya production |
|---|---|
| Wasikilizaji | `https://masjidomar.online/` |
| Super Admin | `https://masjidomar.online/supadmin` |

Msimamizi anaandika URL kwenye address bar ya browser. Ukurasa wa wasikilizaji hauna link ya admin. `/supadmin` ina login; kujua URL hakutoi ruhusa za kusoma au kubadilisha data.

## Hali ya deployment iliyohakikiwa

Tarehe **7 Desemba 2026**, [masjidomar.online](https://masjidomar.online/) ilifungua ukurasa wenye branding sahihi, na [API health](https://masjidomar.online/api/health) ilirudisha `{ "ok": true }`. HTTP inaelekezwa moja kwa moja HTTPS; `https://www.masjidomar.online/` inaelekezwa kwenye `https://masjidomar.online/`. Netlify imethibitisha DNS na kuwasha HTTPS yenye cheti cha Let's Encrypt kwa domain kuu na `www`.

Deployment iliyohakikiwa ni `6b15d648a193e3652c50b59d`, kutoka `main@a66a09b`, saa **00:40 EAT**. Imetumia `PUBLIC_ORIGIN=https://masjidomar.online` kwa Netlify Functions katika Production. Deployment ya kwanza, commit [`cfe1e27`](https://github.com/tidatz/MasjiOmar/commit/cfe1e27b1ac4e31292431499fbe96a1cb8c2c579), ilikuwa imechapisha Function moja na kutumia migration moja kwenye PostgreSQL ya production. Rekodi halisi za DNS na matokeo ya ukaguzi zipo kwenye [docs/NETLIFY.md](docs/NETLIFY.md) na [docs/VERIFICATION.md](docs/VERIFICATION.md).

**Mmiliki bado anahitaji kuanzisha Super Admin, kuweka stream halisi na kuthibitisha barua pepe ya usajili wa domain kwenye Namecheap.** `/supadmin` inaonyesha maandalizi ya mmiliki; akaunti na `MASJIOMAR_SETUP_TOKEN` bado havijawekwa, hivyo `/api/setup/status` inarudisha `{ "required": true, "enabled": false }`. Namecheap bado inaonyesha **Needs to be verified** kwa registrant contact email; mmiliki akamilishe uthibitisho huo. Hali hii ni snapshot ya ukaguzi, si ufuatiliaji unaoendelea.

## Kilichopo

- Radio player ya sauti, mawimbi yanayofuata hali ya kucheza, Play/Pause, sauti/mute, retry na player ndogo wakati wa kusogeza ukurasa.
- Taarifa za mada, kitabu/mzungumzaji, aina ya maudhui na tangazo fupi, zinazobadilishwa na Super Admin.
- Ratiba ya kila siku, siku za wiki au tarehe maalumu.
- Maoni ya pamoja yanayohifadhiwa PostgreSQL kwenye Netlify au SQLite kwenye Node/VPS; mapya yanasubiri idhini kabla ya kuonekana hadharani.
- Dashboard ya takwimu halisi za maoni na ratiba pamoja na historia ya shughuli.
- Login, logout, password preview, kubadilisha password na kufuta sessions zote baada ya password change/reset.
- Password hashing, server-side sessions, CSRF, Origin checks, rate limits na validation ya API.
- Setup ya admin wa kwanza kupitia `/supadmin` kwenye Netlify, yenye ufunguo wa siri wa mmiliki.
- CLI ya kuunda admin, kurejesha nenosiri na kutengeneza backup kwa toleo la SQLite.
- Deployment ya Netlify yenye Functions na PostgreSQL; Docker + Caddy kama chaguo la VPS.
- Icecast ya hiari kwa seva tofauti ya sauti kwenye VPS.

## Teknolojia na mahitaji

| Eneo | Teknolojia |
|---|---|
| Frontend | HTML, CSS, JavaScript; hakuna framework/CDN |
| Backend | Node.js **24 LTS** (`>=24 <25`) |
| Database ya Netlify | PostgreSQL kupitia `@netlify/database` **2.0.4**, pamoja na SQL migrations |
| Database ya Node/VPS | SQLite kupitia `node:sqlite`, migration inaanza kiotomatiki |
| Passwords | scrypt yenye random salt |
| Hosting kuu | Netlify: static frontend + serverless Functions + Netlify Database |
| Hosting mbadala | Node process/container yenye disk ya kudumu kwa SQLite |
| HTTPS | Netlify kwenye njia kuu; Caddy katika Docker stack |
| Sauti ya moja kwa moja | External HTTPS stream; Icecast iliyojumuishwa inaweza kuendeshwa kwenye VPS |

Tumia `npm ci` kusakinisha dependencies zilizoainishwa kwenye lockfile. Build ya Netlify inahitaji SDK ya database na vifaa vya build vilivyo kwenye project. SQLite itumike kwenye **instance moja** ya Node/VPS app yenye volume ya kudumu. Faili la SQLite lisiwe kwenye public directory au kutegemewa kama database ya Netlify Functions.

## Deployment kuu: Netlify

Project inayolengwa ni **`masjidomari`**, site ID `3ddf2ba8-8888-48b5-b8b8-1ca9ac39de3f`, ikiwa imeunganishwa na repository **`tidatz/MasjiOmar`**, branch **`main`**.

`netlify.toml` ndiyo inaelekeza build na routes:

| Setting | Thamani |
|---|---|
| Build command | `npm run build` |
| Publish directory | `public` |
| Functions directory | `netlify/functions` |
| Node | 24 |
| API | `/api/*`, kupitia Netlify Function ya project |
| Super Admin | `/supadmin` |
| Database | Netlify Database / PostgreSQL |
| Migrations | `netlify/database/migrations/` |

Hii inahitaji **Git-based build yenye Functions na database**. Kupakia folder la HTML kwenye Netlify Drop pekee hakujengi backend hii. Tumia repository iliyounganishwa ili Netlify ifanye build, iandae Function na itumie database/migrations za project.

### Kuandaa Super Admin wa kwanza kwenye Netlify

1. Katika Environment variables za project ya Netlify, weka **`MASJIOMAR_SETUP_TOKEN`**. Tumia thamani ya siri ya nasibu yenye angalau herufi 32; hex ya nasibu yenye herufi 64 ni chaguo linalofaa.
2. Hakikisha variable hiyo inapatikana kwenye scope ya **Functions** au **all scopes**, katika deployment context unayotumia. Usiweke token hii kwenye GitHub, HTML, URL au `.env.example`.
3. Anzisha deployment mpya baada ya kuweka au kubadilisha environment variable.
4. Fungua `/supadmin` kwenye URL ya deployment inayofanya kazi. Kama hakuna admin na setup imeruhusiwa, utaona fomu ya kuandaa akaunti.
5. Weka jina, email, nenosiri jipya, uthibitisho wa nenosiri na setup token. Kisha ingia kwa email na nenosiri ulilochagua.

**Hakuna default email/password.** Setup token si nenosiri la account. Bila token inayokubalika, setup inabaki imefungwa. Baada ya admin kuundwa, endpoint haikubali kuunda admin mwingine kwa njia hii. `npm run setup` inaandaa **SQLite ya kompyuta/VPS**, si PostgreSQL ya Netlify.

Wrapper hutumia URL/origin ya project inayotolewa na Netlify. Kwa production hii, `PUBLIC_ORIGIN=https://masjidomar.online` imewekwa kwa scope ya **Functions** na context ya **Production**, na imetumika kwenye deployment iliyohakikiwa ya saa 00:40 EAT, 7 Desemba 2026. Kwa installation nyingine, override hii ni ya hiari na lazima ilingane na domain halisi inayofanya kazi; mabadiliko ya environment yanahitaji deployment mpya.

Netlify Database inapatikana kwenye mipango inayotumia credits, na matumizi yake yanaweza kutumia credits za compute/bandwidth. Hili si ahadi ya hosting isiyo na kikomo bila gharama. Angalia matumizi na eligibility ya akaunti yako. [Maelezo ya Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/).

**Mwongozo wa hatua zote:** [docs/NETLIFY.md](docs/NETLIFY.md).

## Kuanza kwenye kompyuta: Node + SQLite

1. Sakinisha Node.js 24 LTS.
2. Fungua terminal ndani ya folder la project.
3. Sakinisha dependencies kwa `npm ci`.
4. Nakili `.env.example` kwenda `.env`.
5. Unda akaunti ya database yako ya SQLite:

```sh
npm run setup
```

Utaulizwa jina, email, nenosiri na kurudia nenosiri. Nenosiri halionekani unapoliandika; tumia herufi 12–128. **Hakuna default email au password.** CLI hii haiundi akaunti kwenye Netlify Database. Kwenye njia ya Netlify, tumia setup inayolindwa na token iliyoelezwa hapo juu.

6. Anzisha app:

```sh
npm start
```

7. Fungua `http://localhost:3000` na `http://localhost:3000/supadmin`.

Kwa development yenye restart baada ya code kubadilika:

```sh
npm run dev
```

`npm run dev -- --host 127.0.0.1 --port 4173 --strictPort` pia inakubalika. Production hutumia `npm start` na env variables zake.

## Jinsi ya kutumia Super Admin

### 1. Ingia

Andika `masjidomar.online/supadmin` kwenye address bar, kisha tumia email na password ulizounda wakati wa setup. Login page haifanyi password reset kwa email. Password change ya kawaida ipo kwenye Akaunti yangu. Kwa recovery, CLI iliyo chini ni ya SQLite pekee; akaunti ya Netlify inahitaji recovery inayofanywa na mmiliki mwenye access ya PostgreSQL/hosting.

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

## Deployment mbadala: Node + SQLite kwenye VPS/Docker

Sehemu hii ni ya kuchagua **VPS badala ya Netlify kwa website na API**. Usihamishe DNS ya `masjidomar.online` kwenda VPS ikiwa website yako inapaswa kubaki Netlify. Unahitaji server yenye Docker Engine + Docker Compose, disk ya kudumu, na uwezo wa kusimamia DNS ya domain utakayotumia kwa stack hii.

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

### Hosting nyingine ya Node + SQLite

Tumia host inayoweza kuendesha Node 24 process na kuipa persistent disk. Weka `NODE_ENV=production`, `PUBLIC_ORIGIN=https://masjidomar.online` na `DATABASE_PATH` kwenye disk hiyo. Weka `TRUST_PROXY=true` tu nyuma ya reverse proxy unayoidhibiti ambayo ndiyo njia pekee ya kufikia app.

Mahitaji haya ya Node process na persistent disk yanahusu toleo la **SQLite/VPS**. Kwenye Netlify, tumia Functions na PostgreSQL zilizoandaliwa kwenye project; hazitumii faili la SQLite la runtime. Frontend, API na `/supadmin` zinabaki kwenye origin moja katika njia zote mbili.

## Chaguo A: tumia stream URL uliyonayo

Weka direct HTTPS audio URL katika Super Admin → Matangazo na mada. Tumia format/codec inayoungwa mkono na vivinjari vya wasikilizaji. Player hii hutumia native `<audio>`; haina JavaScript HLS engine.

URL ya video ya YouTube, homepage au playlist inayohitaji programu nyingine si direct audio stream. URL isijumuishe login/password. Audio huanza baada ya msikilizaji kubonyeza Play.

## Chaguo B la sauti: Icecast kwenye VPS

**Icecast haiendeshwi ndani ya Netlify Functions.** Maelekezo ya compose hapa chini ni ya stack ya VPS. Website inayobaki Netlify inaweza kutumia listener URL ya audio server tofauti, kwa mfano host tofauti kama `radio.masjidomar.online` baada ya DNS/HTTPS yake kusanidiwa. Usidhani path ya `/radio/live.mp3` kwenye Netlify inarusha sauti bila audio server hiyo.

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

## Backup na recovery: SQLite / VPS

Amri katika sehemu hii ni za database ya SQLite. **Hazifanyi backup au reset ya Netlify PostgreSQL.** Kwa Netlify Database, tumia utaratibu wa PostgreSQL export/backup na account recovery wa mmiliki wa hosting; [docs/NETLIFY.md](docs/NETLIFY.md) inaelezea tofauti hiyo.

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
npm ci
npm run build
npm run check
npm test
npm run test:sqlite
npm run test:netlify
```

Majaribio ya SQLite hutumia HTTP server na database halisi katika temporary directories. Njia ya Netlify ina suite yake ya handler/PostgreSQL-compatible integration. Majaribio yanakagua API contracts, authentication, cookies, CSRF/Origin, validation, ratiba, moderation na session handling kulingana na suite husika. Kupita kwa local tests peke yake hakuthibitishi production deployment, DNS au sauti ya stream.

Angalia `docs/VERIFICATION.md` kwa matokeo na mipaka ya ukaguzi wa toleo hili. Hakuna akaunti, database ya majaribio, `.env` yenye secrets au credentials zilizosambazwa kwenye ZIP.

## Muundo wa project

| Path | Kazi |
|---|---|
| `public/index.html`, `style.css`, `app.js` | Ukurasa wa wasikilizaji |
| `public/supadmin.html`, `admin.css`, `admin.js` | Login na Super Admin |
| `public/assets/` | Logo halisi, fonti na leseni zake |
| `server/` | API, database, authentication, validation na static hosting |
| `server/netlify/` | API handler na PostgreSQL repository ya serverless |
| `netlify/functions/` | Netlify Function wrapper |
| `netlify/database/migrations/` | Schema na SQL migrations za PostgreSQL |
| `netlify.toml` | Build, publish, Functions na routes za Netlify |
| `scripts/` | Build/ukaguzi pamoja na SQLite setup, reset na backup |
| `tests/` | SQLite na Netlify integration tests |
| `deploy/` | HTTPS proxy na optional audio server |
| `docs/API-CONTRACT.md` | API contract |
| `docs/NETLIFY.md` | Git deployment, Netlify Database na first-admin setup |
| `data/` | SQLite ya runtime; haitumwi ndani ya ZIP wala kutumika kwenye Netlify |

## Vyanzo vya kiufundi

- [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/)
- [Netlify Database: getting started](https://docs.netlify.com/build/data-and-storage/netlify-database/getting-started/)
- [Netlify Database: migrations](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/)
- [Netlify Functions: API](https://docs.netlify.com/build/functions/api/)
- [Netlify Functions: environment variables](https://docs.netlify.com/build/functions/environment-variables/)
- [Node.js 24 SQLite na backup](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html)
- [OWASP: session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP: CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- [Icecast: basic setup](https://icecast.org/docs/icecast-latest/basic_setup/)
- [Icecast: configuration](https://icecast.org/docs/icecast-latest/config_file/)
- [Debian Bookworm: package ya Icecast](https://packages.debian.org/bookworm/icecast2)
- [Icecast 2.4: kikomo cha HTTP PUT chunked uploads](https://www.icecast.org/news/icecast-release-2_4_2/)
- [Caddy: reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

Program code imeandaliwa kwa project hii. Picha ya utambulisho ni ya mmiliki aliyeitoa. Fonti zilizopachikwa zinabaki chini ya leseni zao za OFL; notices kamili zipo kwenye `docs/FONT-LICENSES.txt` na `public/assets/FONT-LICENSES.txt`.
