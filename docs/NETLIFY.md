# MasjiOmar kwenye Netlify

Mwongozo huu unaelezea deployment ya **frontend, API, PostgreSQL na Super Admin** kupitia Netlify. Unatumia code iliyopo kwenye repository; hauhitaji kuweka akaunti ya admin au secret ndani ya HTML.

Full stack imehakikiwa **7 Desemba 2026** kwenye [masjidomar.online](https://masjidomar.online/): branding inaonekana, DNS na HTTPS zimefanikiwa, na `/api/health` imerudisha `ok: true`. HTTP na `www` zinaelekezwa kwenye HTTPS ya domain kuu. Deployment iliyohakikiwa ni `6b15d648a193e3652c50b59d` (`main@a66a09b`), saa 00:40 EAT; imeweka origin ya production kwenye Function. Deployment ya kwanza ilikuwa tayari imechapisha Function moja na kutumia migration moja. Hali na mipaka ya ukaguzi ipo kwenye [VERIFICATION.md](VERIFICATION.md). Mmiliki bado anahitaji kuanzisha admin, kuweka chanzo cha audio na kukamilisha uthibitisho wa barua pepe ya usajili wa domain kwenye Namecheap.

## 1. Project inayolengwa

| Kipengele | Thamani |
|---|---|
| Jina la project ya Netlify | `masjidomari` |
| Site ID | `3ddf2ba8-8888-48b5-b8b8-1ca9ac39de3f` |
| GitHub repository | `tidatz/MasjiOmar` |
| Production branch | `main` |
| Domain ya production | `masjidomar.online` |
| Ukurasa wa wasikilizaji | `/` |
| Usimamizi | `/supadmin` |
| API | `/api/*` |

Tumia project hii iliyopo. Hakikisha build settings zinasoma repository na branch sahihi kabla ya kuanzisha deployment mpya.

## 2. Namna sehemu zinavyounganishwa

Frontend ipo kwenye `public/`. Netlify huihudumia kama static assets. Maombi ya `/api/*` yanaelekezwa kwa Function iliyo chini ya `netlify/functions/`. Function inatumia handler ya `server/netlify/` na PostgreSQL ya Netlify Database.

Super Admin na wasikilizaji wanatumia API ileile kwenye domain ya website. Akaunti, sessions, mipangilio, ratiba, maoni na kumbukumbu za usimamizi zinahifadhiwa kwenye PostgreSQL. Hakuna database ya SQLite inayotengenezwa ndani ya Function.

| Setting katika `netlify.toml` | Thamani ya project |
|---|---|
| Build command | `npm run build` |
| Publish directory | `public` |
| Functions directory | `netlify/functions` |
| Node version | `24` |

Project ina dependency `@netlify/database` iliyofungwa kwenye version `2.0.4`. Tumia `npm ci` ili kusakinisha versions zinazolingana na lockfile. SDK na integration ya build hushughulikia kuunganisha/provision database na kutumia migrations za project kwenye mazingira ya Netlify. [Netlify Database: kuanza](https://docs.netlify.com/build/data-and-storage/netlify-database/getting-started/).

**Netlify Drop ya static files pekee haitoshi kwa mfumo huu.** Lazima deployment ipitie Git build inayojumuisha Function, dependencies na database. Kupakia `public/index.html` peke yake kutaacha API na Super Admin bila backend.

## 3. Database na migrations

SQL migrations zipo kwenye:

```text
netlify/database/migrations/
```

Migration ya mwanzo inaandaa schema ya mfumo. Migrations zinapaswa kutumika kupitia build/deployment flow ya Netlify Database. Wakati wa kubadilisha schema baadaye, ongeza migration mpya yenye mpangilio wa tarehe/namba; usibadilishe kiholela migration iliyokwisha kutumika kwenye production. [Mwongozo rasmi wa migrations](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/).

Hakikisha huduma ya Netlify Database inapatikana kwa akaunti/project yako na provisioning imefanikiwa. Huduma hii inahusishwa na mipango inayotumia credits; compute na bandwidth zinaweza kutumia credits. Angalia matumizi na masharti ya akaunti yako badala ya kutegemea ahadi ya matumizi yasiyo na kikomo bila gharama. [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/).

Database ikikosekana au kutofikiwa, API inapaswa kurudisha hitilafu ya huduma. Haipaswi kubadilisha maoni au admin kuwa data ya kivinjari pekee. Kwenye error ya database, kagua provisioning, migrations na Function logs kabla ya kujaribu setup tena.

## 4. Environment variables

### Variable ya mmiliki inayohitajika kwa setup ya kwanza

| Jina | Matumizi | Mahali pa kuweka |
|---|---|---|
| `MASJIOMAR_SETUP_TOKEN` | Kuruhusu mmiliki kuunda Super Admin wa kwanza | Environment variables za Netlify; scope ya Functions au all scopes |

Tumia secret ya nasibu yenye angalau herufi **32**; hex ya nasibu yenye herufi **64** ni chaguo linalofaa. Token isijumuishe nafasi na isiwe neno au herufi moja iliyojirudia. Hifadhi thamani yake kwa faragha kwa sababu utaandika kwenye fomu ya setup mara moja.

Usiweke token kwenye:

- GitHub/repository.
- `netlify.toml` au `.env.example`.
- HTML au JavaScript ya frontend.
- URL ya `/supadmin`.
- Maoni au ujumbe wa umma.

Katika Netlify, hakikisha variable inapatikana kwenye **Functions** au **all scopes** na deployment context unayotumia, kwa kawaida Production. Variable ya build pekee haitoshi ikiwa haipatikani wakati Function inaendeshwa. **Anzisha deployment mpya baada ya kuweka au kubadilisha environment variable.** [Environment variables za Functions](https://docs.netlify.com/build/functions/environment-variables/).

### Origin na URL ya website

Wrapper hutumia URL/origin inayotolewa na Netlify, ikiwemo URL ya site kwenye platform context. `PUBLIC_ORIGIN` ni override ya hiari pale configuration yako inapohitaji origin maalumu.

Kwa production hii, `PUBLIC_ORIGIN=https://masjidomar.online` imehifadhiwa kwa scope ya **Functions** pekee na context ya **Production**. Imetumika kwenye redeploy iliyofanikiwa `6b15d648a193e3652c50b59d` ya saa 00:40 EAT, 7 Desemba 2026. Domain hiyo na HTTPS yake zimehakikiwa. Kwa installation nyingine, weka override inayolingana na origin inayofanya kazi; origin isiyolingana inaweza kusababisha ombi la login/setup likataliwe. Kila mabadiliko ya environment yanahitaji deployment mpya.

`DATABASE_PATH`, `HOST`, `PORT`, `TRUST_PROXY` na `DOMAIN` katika mwongozo wa SQLite/Docker si mbadala wa configuration ya Netlify Database. Usipakie SQLite yako kama faili la data la Function.

## 5. Kuunda Super Admin wa kwanza

1. Hakikisha Git deployment, Function na database zimeandaliwa.
2. Weka `MASJIOMAR_SETUP_TOKEN` kwenye Netlify na ufanye deployment mpya.
3. Fungua `/supadmin` kwenye website yako.
4. Mfumo hukagua `GET /api/setup/status`:
   - Akaunti tayari ipo: unaona login ya kawaida.
   - Hakuna admin na setup imeruhusiwa: unaona fomu ya kuandaa Super Admin.
   - Hakuna admin na token haijawekwa ipasavyo: unaona maelekezo kwa mmiliki; kuunda akaunti kunabaki kumefungwa.
   - Huduma haiwezi kufikiwa: unaona hitilafu na chaguo la kujaribu tena.
5. Kwenye fomu, weka jina, barua pepe, nenosiri jipya, kurudia nenosiri na setup token.
6. Baada ya kuundwa, ingia kwa barua pepe na nenosiri ulilochagua.

Nenosiri la akaunti liwe na herufi **12–128**. Hakuna default email/password. Setup token ni ruhusa ya kuandaa akaunti, si nenosiri la kawaida la kuingia.

Token hutumwa katika JSON ya ombi la HTTPS, haiongezwi kwenye URL na haihifadhiwi kwenye localStorage. Baada ya setup kufanikiwa, password/token fields husafishwa na login ya kawaida huonyeshwa.

Baada ya admin wa kwanza kuwepo, setup haikubali kuunda admin mwingine kwa njia hii hata environment variable ikibaki. Unaweza kuiondoa kwenye Netlify baada ya setup, kisha kufanya deployment mpya. Ikiwa browser haikupokea jibu baada ya kutuma fomu, tumia **Kagua hali ya akaunti** kabla ya kurudia; usihitimishe kuwa akaunti haikuundwa kwa sababu ombi lilikatika.

**Usitumie `npm run setup` kuunda admin wa Netlify.** Amri hiyo inaandika kwenye SQLite ya kompyuta au VPS. Haiunganishi wala kubadilisha PostgreSQL ya deployment hii.

## 6. Kutumia Super Admin

Andika `https://masjidomar.online/supadmin` kwenye address bar baada domain kuwa imeunganishwa. Public navigation haina link ya admin.

Baada ya kuingia, unaweza:

- Kubadilisha mada, maelezo, kitabu/mzungumzaji na tangazo fupi.
- Kuweka direct HTTPS stream URL na kuruhusu au kusimamisha matumizi yake kwenye player.
- Kuongeza/kuhariri/futa ratiba ya kila siku, kila wiki au tarehe maalumu.
- Kukagua, kuidhinisha, kukataa au kufuta maoni ya wasikilizaji.
- Kubadilisha utambulisho wa redio, timezone na mapokezi ya maoni.
- Kubadilisha nenosiri na kutoka kwenye akaunti.

Kujua URL ya `/supadmin` hakutoi mamlaka. API inahitaji session ya Super Admin; mabadiliko yanahitaji pia CSRF token na Origin inayoruhusiwa.

## 7. Sauti ya redio kwenye Netlify

Netlify katika project hii inahudumia website, API na database. **Matangazo ya audio yanatoka kwenye stream server tofauti.** Functions si mchakato unaoendelea kurusha sauti ya live.

Kwenye Super Admin → Matangazo na mada:

1. Weka listener URL ya HTTPS kutoka kwenye huduma/seva yako ya radio.
2. Hakikisha broadcaster/encoder tayari inapeleka sauti kwenye server hiyo.
3. Washa **Ruhusu kusikiliza stream**.
4. Fungua public page na ujaribu Play kwenye kifaa cha msikilizaji.

Switch ya admin haiwashi microphone, haiendeshi encoder na haithibitishi kuwa stream server iko hewani. Ratiba ni taarifa za vipindi; haibadilishi audio au kuanzisha matangazo yenyewe.

Icecast ya Docker iliyojumuishwa katika project inaweza kuendeshwa kwenye **VPS tofauti**. Haitatumika kwa ku-upload Docker files kwenye Netlify. Ukiwa unaweka audio kwenye subdomain tofauti, kwa mfano `radio.masjidomar.online`, subdomain hiyo inahitaji DNS, HTTPS na stream server yake inayofanya kazi. Tumia URL halisi kutoka server hiyo; usidhani `/radio/live.mp3` ya website ya Netlify ndiyo audio stream.

Usiweke password ya broadcaster/Icecast admin ndani ya listener URL. URL ambayo wasikilizaji wanapokea ni ya umma.

## 8. Custom domain

`masjidomar.online` na `www.masjidomar.online` zimeunganishwa kwenye project ya Netlify. Ukaguzi wa **7 Desemba 2026** umethibitisha DNS na HTTPS kufanya kazi.

Rekodi hizi mbili zimehifadhiwa kwenye Namecheap. ALIAS ya `@` imechukua nafasi ya URL redirect ya awali:

| Host | Aina | Thamani | TTL |
|---|---|---|---|
| `@` / `masjidomar.online` | ALIAS | `apex-loadbalancer.netlify.com` | Dakika 1 |
| `www` | CNAME | `masjidomari.netlify.app` | Dakika 30 |

Netlify imeripoti **DNS verification successful** na **HTTPS enabled**. Cheti cha Let's Encrypt kinahusu `masjidomar.online` na `www.masjidomar.online`; kiliundwa **7 Desemba 2026, 00:39 EAT**. Dashboard inaonyesha kujisasisha kiotomatiki kabla ya **6 Machi 2027**. `http://masjidomar.online/` inaelekezwa HTTPS, na `https://www.masjidomar.online/` inaelekezwa `https://masjidomar.online/`.

Hifadhi rekodi nyingine za domain, hasa MX/TXT za email; usiongeze rekodi ya A inayoshindana na ALIAS iliyowekwa. **Namecheap bado inaonyesha Needs to be verified kwa registrant contact email.** Mmiliki akamilishe uthibitisho wa barua pepe ya usajili wa domain. Kufanya kazi kwa DNS na HTTPS hakumaanishi hatua hiyo imekamilika.

Usifuate hatua za README zinazosema kupeleka `A` record ya domain kuu kwenye VPS ikiwa website hii inabaki Netlify. Hatua hizo ni za deployment mbadala ya Docker/SQLite. Audio server tofauti inaweza kuwa na DNS yake kwenye subdomain tofauti.

Ukaguzi wa domain kuu umethibitisha:

- `/` inafungua public page yenye logo na branding sahihi.
- `/supadmin` inaonyesha maandalizi ya mmiliki yaliyofungwa kama inavyotarajiwa, kwa kuwa akaunti na setup token bado havijawekwa.
- `/api/health` inarudisha `{ "ok": true }`.

Baada ya mmiliki kuweka `MASJIOMAR_SETUP_TOKEN`, kufanya deployment mpya na kuunda admin, kagua login, kuhifadhi mada, ratiba na moderation kwenye domain hiyo. Mzunguko huo wa authenticated production haujathibitishwa bado. Chanzo halisi cha sauti pia hakijawekwa.

## 9. Build na tests za source

Kwenye mazingira ya development yenye Node.js 24:

```sh
npm ci
npm run build
npm run check
npm test
```

Kwa suites maalumu:

```sh
npm run test:sqlite
npm run test:netlify
```

Tests za SQLite zinakagua toleo la local/VPS. Tests za Netlify zinakagua handler na PostgreSQL-compatible behavior. Matokeo halisi ya verification na mipaka yake yanawekwa kwenye `docs/VERIFICATION.md`; mwongozo huu hauongezi madai ya tests au deployment ambazo hazijafanyika.

## 10. Backup, kubadilisha nenosiri na recovery

Nenosiri linaweza kubadilishwa ndani ya Super Admin → Akaunti yangu ukiwa unajua nenosiri la sasa. Kubadilisha kunafuta sessions zilizopo ili uingie tena.

`npm run backup`, `npm run reset-admin` na amri zinazofanana katika sehemu ya Docker ya README ni za **SQLite**. Hazi-backup wala ku-reset akaunti ya Netlify PostgreSQL.

Kwa data ya Netlify, mmiliki mwenye ruhusa za database atumie njia ya PostgreSQL export/backup inayofaa kwa huduma na mpango wake. Hakikisha backup inaweza kurejeshwa kabla ya kuitumia kama mpango wa recovery. Hifadhi export za data na taarifa za uthibitishaji sehemu binafsi.

Ukisahau nenosiri la Netlify admin, recovery inahitaji mmiliki mwenye access ya hosting/database. Setup token haiwezi kutumika kutengeneza admin wa pili baada ya wa kwanza kuwepo, na app hii haijajumuisha password reset kwa email. Usifute database ili kutatua tatizo la login.

## 11. Kutatua matatizo yanayojulikana

| Tatizo | Kagua |
|---|---|
| HTML inafunguka lakini `/api/*` haifanyi kazi | Deployment imetumia Git build na `netlify.toml`, si static Drop; Function imejengwa na redirects zipo |
| Setup inaonyesha kuwa haijaruhusiwa | `MASJIOMAR_SETUP_TOKEN` ni secret inayokubalika, inapatikana kwa Functions/context husika, na deployment mpya imefanyika |
| Setup/login inakataliwa kwa Origin | URL iliyofunguliwa na allowed origin ya Function zinalingana; usitumie override ya domain isiyounganishwa |
| API inarudisha 503 ya database | Netlify Database eligibility, provisioning, migration results na Function logs |
| Setup inasema admin tayari ipo | Fungua login ya kawaida; usitumie CLI ya local kujaribu kuunda akaunti ya Netlify |
| Stream haichezi | Direct listener URL ya HTTPS, source/encoder iko hewani, format ya audio inafaa; hakikisha si homepage/video link |
| Maoni mapya hayaonekani hadharani | Maoni yanasubiri ukaguzi; admin ayaruhusu kwenye Maoni |
| Mabadiliko ya env hayaonekani | Scope/context ni sahihi na deployment mpya imefanyika |

## Vyanzo rasmi

- [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/)
- [Getting started](https://docs.netlify.com/build/data-and-storage/netlify-database/getting-started/)
- [Database migrations](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/)
- [Database API](https://docs.netlify.com/build/data-and-storage/netlify-database/api/)
- [Database local development](https://docs.netlify.com/build/data-and-storage/netlify-database/local-development/)
- [Netlify Functions API](https://docs.netlify.com/build/functions/api/)
- [Functions environment variables](https://docs.netlify.com/build/functions/environment-variables/)
