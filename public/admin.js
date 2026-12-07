'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const state = { user: null, csrf: '', station: null, panel: 'overview', schedule: [], commentStatus: 'all', commentOffset: 0, commentTotal: 0, commentLimit: 20, commentQuery: '', authenticated: false, pageRequest: 0, commentRequest: 0, scheduleRequest: 0, accessRequest: 0, accessMode: 'login' };
  const dirty = new Set();
  const panels = {
    overview: { label: 'Muhtasari', eyebrow: 'KARIBU KWENYE USIMAMIZI', title: 'Muhtasari wa redio', description: 'Hali ya matangazo na shughuli za wasikilizaji, sehemu moja.' },
    broadcast: { label: 'Matangazo na mada', eyebrow: 'SAUTI NA MAUDHUI', title: 'Matangazo na mada', description: 'Unganisha stream na pangilia kinachoonekana kwa msikilizaji.' },
    schedule: { label: 'Ratiba ya masomo', eyebrow: 'MPANGILIO WA MATANGAZO', title: 'Ratiba ya masomo', description: 'Panga darsa, khutba na mawaidha kwa siku na muda unaofaa.' },
    comments: { label: 'Maoni ya wasikilizaji', eyebrow: 'USHIRIKI WA WASIKILIZAJI', title: 'Maoni ya wasikilizaji', description: 'Kagua maoni kabla hayajaonekana kwenye ukurasa wa redio.' },
    settings: { label: 'Mipangilio', eyebrow: 'UTAMBULISHO WA REDIO', title: 'Mipangilio ya MasjiOmar', description: 'Simamia taarifa za msikiti, matangazo mafupi na mapokezi ya maoni.' },
    account: { label: 'Akaunti yangu', eyebrow: 'USIMAMIZI WA AKAUNTI', title: 'Akaunti yangu', description: 'Taarifa za msimamizi na mabadiliko ya nenosiri.' }
  };
  const weekdays = ['Jumapili', 'Jumatatu', 'Jumanne', 'Jumatano', 'Alhamisi', 'Ijumaa', 'Jumamosi'];
  const statuses = { pending: 'Inasubiri ukaguzi', approved: 'Imeruhusiwa', rejected: 'Imekataliwa' };
  let toastTimer;
  let searchTimer;
  let confirmResolve = null;

  function setText(id, value) { const element = $(id); if (element) element.textContent = String(value ?? ''); }
  function show(id, visible) { const element = $(id); if (element) element.hidden = !visible; }
  function make(tag, className = '', value) { const element = document.createElement(tag); if (className) element.className = className; if (value !== undefined) element.textContent = String(value); return element; }
  function icon(name) { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true'); const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', `#ic-${name}`); svg.append(use); return svg; }
  function errorText(error) { return error && error.message ? error.message : 'Hatukuweza kukamilisha ombi. Tafadhali jaribu tena.'; }
  function formError(id, message = '') { setText(id, message); show(id, Boolean(message)); }
  function notify(message, isError = false) { clearTimeout(toastTimer); setText('toast', message); $('toast').classList.toggle('is-error', isError); show('toast', true); toastTimer = setTimeout(() => show('toast', false), 6000); }
  function initialLetters(name) { return String(name || 'M').trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] || '').join('').toLocaleUpperCase(); }
  function timezone() { return state.station?.timezone || 'Africa/Dar_es_Salaam'; }
  function formatTime(date) { const parsed = new Date(date); if (Number.isNaN(parsed.getTime())) return '—'; try { return new Intl.DateTimeFormat('sw-TZ', { timeZone: timezone(), dateStyle: 'medium', timeStyle: 'short' }).format(parsed); } catch (_) { return parsed.toLocaleString('sw-TZ'); } }
  function formatDate(date) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return 'Tarehe maalumu'; try { return new Intl.DateTimeFormat('sw-TZ', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(`${date}T12:00:00Z`)); } catch (_) { return date; } }
  function updateDate() { try { setText('adminDate', new Intl.DateTimeFormat('sw-TZ', { timeZone: timezone(), weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())); } catch (_) { setText('adminDate', 'Masjid Omar Bin Khatwaab'); } }

  async function api(path, options = {}) {
    const { method = 'GET', data, authRequired = true } = options;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && state.csrf) headers['X-CSRF-Token'] = state.csrf;
    let response;
    try {
      response = await fetch(path, { method, headers, credentials: 'same-origin', cache: 'no-store', signal: controller.signal, ...(method !== 'GET' ? { body: JSON.stringify(data ?? {}) } : {}) });
    } catch (error) {
      const message = error.name === 'AbortError' ? 'Ombi limechukua muda mrefu. Angalia muunganisho kisha ujaribu tena.' : 'Hatukuweza kuwasiliana na mfumo. Angalia muunganisho wako.';
      throw new Error(message);
    } finally { clearTimeout(timer); }
    let result = {};
    try { result = await response.json(); } catch (_) { if (response.ok && response.status !== 204) throw new Error('Mfumo umetoa jibu lisilotarajiwa. Tafadhali jaribu tena.'); }
    if (!response.ok) {
      if (response.status === 401 && authRequired && state.authenticated) showLogin('Muda wa kuingia umeisha. Tafadhali ingia tena.');
      const failure = new Error(result?.error?.message || (response.status === 429 ? 'Maombi yamekuwa mengi. Subiri kidogo kisha ujaribu tena.' : 'Ombi halijakamilika. Tafadhali jaribu tena.'));
      failure.status = response.status;
      failure.code = result?.error?.code || '';
      throw failure;
    }
    return result;
  }

  async function busy(formOrButton, operation) {
    const controls = formOrButton.matches('button') ? [formOrButton] : [...formOrButton.querySelectorAll('button[type="submit"], input, textarea, select')];
    const previous = controls.map(element => [element, element.disabled]);
    controls.forEach(element => { element.disabled = true; });
    formOrButton.setAttribute('aria-busy', 'true');
    try { return await operation(); }
    finally { previous.forEach(([element, disabled]) => { element.disabled = disabled; }); formOrButton.removeAttribute('aria-busy'); }
  }

  function confirmAction({ title, message, accept = 'Endelea', danger = false }) {
    if (confirmResolve) return Promise.resolve(false);
    setText('confirmTitle', title); setText('confirmMessage', message); setText('confirmAccept', accept);
    $('confirmAccept').className = `button ${danger ? 'danger' : 'primary'}`;
    $('confirmDialog').returnValue = '';
    $('confirmDialog').showModal();
    $('confirmCancel').focus();
    return new Promise(resolve => { confirmResolve = resolve; });
  }
  $('confirmAccept').addEventListener('click', () => $('confirmDialog').close('accepted'));
  $('confirmCancel').addEventListener('click', () => $('confirmDialog').close('cancelled'));
  $('confirmDialog').addEventListener('close', () => { const resolve = confirmResolve; confirmResolve = null; if (resolve) resolve($('confirmDialog').returnValue === 'accepted'); });

  function showLogin(message = '') {
    state.authenticated = false; state.csrf = ''; state.user = null; state.station = null; clearTimeout(searchTimer); state.commentQuery = ''; state.commentOffset = 0;
    state.pageRequest += 1;
    dirty.clear();
    for (const id of ['scheduleDialog', 'confirmDialog']) if ($(id).open) $(id).close('cancelled');
    for (const form of document.querySelectorAll('form')) form.reset();
    resetPasswordVisibility();
    for (const id of ['adminComments', 'recentComments', 'auditList', 'scheduleEntries']) $(id).replaceChildren();
    for (const id of ['statPending', 'statApproved', 'statSchedule', 'statRejected']) setText(id, '—');
    $('loginPassword').value = '';
    closeMenu();
    show('initialState', false); show('appShell', false); show('loginView', true);
    renderAccessMode('login');
    formError('setupError'); setText('loginNotice', ''); show('loginNotice', false);
    formError('loginError', message);
    document.title = 'Super Admin · MasjiOmar';
  }

  function renderAccessMode(mode, message = '') {
    state.accessMode = mode;
    $('accessCard').dataset.accessMode = mode;
    show('loginForm', mode === 'login'); show('loginHelp', mode === 'login');
    show('setupForm', mode === 'setup'); show('setupUnavailable', mode === 'unavailable'); show('accessFailure', mode === 'error');
    const copy = {
      login: ['Karibu, msimamizi.', 'Ingia kwenye akaunti ya Super Admin.'],
      setup: ['Andaa Super Admin.', 'Unda akaunti ya kwanza ya kusimamia MasjiOmar.'],
      unavailable: ['Maandalizi ya akaunti.', 'Hatua ya kuandaa mmiliki wa mfumo bado haijawezeshwa.'],
      error: ['Hatujaweza kuunganisha.', 'Hali ya akaunti haijathibitishwa kwa sasa.']
    };
    setText('loginTitle', copy[mode][0]); setText('loginDescription', copy[mode][1]);
    if (mode === 'error') setText('accessFailureMessage', message);
  }

  function showSetupState(mode, message = '') {
    showLogin();
    renderAccessMode(mode, message);
    document.title = `${mode === 'setup' ? 'Andaa Super Admin' : 'Maandalizi ya usimamizi'} · MasjiOmar`;
  }

  function acceptSession(session) {
    if (!session?.authenticated || !session?.user || session.user.role !== 'super_admin' || !session.csrfToken) throw new Error('Akaunti hii haina ruhusa ya Super Admin.');
    state.authenticated = true; state.user = session.user; state.csrf = session.csrfToken;
    setText('adminName', session.user.name || 'Msimamizi'); setText('adminEmail', session.user.email); setText('adminInitials', initialLetters(session.user.name || session.user.email));
    setText('accountName', session.user.name || 'Msimamizi'); setText('accountEmail', session.user.email);
    $('loginPassword').value = '';
    show('initialState', false); show('loginView', false); show('appShell', true);
    updateDate();
  }

  $('loginForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('loginError');
    const payload = { email: $('loginEmail').value.trim(), password: $('loginPassword').value };
    if (!event.currentTarget.reportValidity()) return;
    try {
      await busy(event.currentTarget, async () => {
        const session = await api('/api/auth/login', { method: 'POST', data: payload, authRequired: false });
        acceptSession(session);
        const initial = location.hash.slice(1);
        await navigate(Object.hasOwn(panels, initial) ? initial : 'overview', { force: true });
      });
    } catch (error) { formError('loginError', errorText(error)); }
  });

  $('setupForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('setupError');
    if (state.accessMode !== 'setup') return;
    if (!event.currentTarget.reportValidity()) return;
    if ($('setupPassword').value !== $('setupConfirmPassword').value) { formError('setupError', 'Manenosiri hayalingani. Andika nenosiri lilelile mara mbili.'); $('setupConfirmPassword').focus(); return; }
    const payload = { name: $('setupName').value.trim(), email: $('setupEmail').value.trim(), password: $('setupPassword').value, token: $('setupToken').value.trim() };
    if (payload.name.length < 2) { formError('setupError', 'Andika jina lenye angalau herufi mbili.'); $('setupName').focus(); return; }
    if (!payload.token) { formError('setupError', 'Weka ufunguo wa kuandaa akaunti uliowekwa na mmiliki wa mfumo.'); $('setupToken').focus(); return; }
    try {
      await busy(event.currentTarget, async () => {
        const result = await api('/api/setup', { method: 'POST', data: payload, authRequired: false });
        if (result?.created !== true) throw new Error('Hatujaweza kuthibitisha kuundwa kwa akaunti. Tumia “Kagua hali ya akaunti” kabla ya kujaribu tena.');
        // No setup token or password is retained in a URL, storage or application state.
        $('setupToken').value = ''; $('setupPassword').value = ''; $('setupConfirmPassword').value = '';
        payload.token = ''; payload.password = '';
        const email = payload.email;
        showLogin(); $('loginEmail').value = email;
        setText('loginNotice', 'Akaunti ya Super Admin imeandaliwa. Ingia kwa barua pepe na nenosiri ulilochagua.'); show('loginNotice', true);
        $('loginPassword').focus();
      });
    } catch (error) {
      payload.token = ''; payload.password = '';
      if (error.status === 409) {
        $('setupToken').value = ''; $('setupPassword').value = ''; $('setupConfirmPassword').value = '';
        await initialize();
        if (state.accessMode === 'login' && !state.authenticated) { setText('loginNotice', 'Akaunti ya msimamizi tayari ipo. Ingia kwa taarifa za akaunti hiyo.'); show('loginNotice', true); }
      } else formError('setupError', errorText(error));
    }
  });
  document.querySelectorAll('[data-retry-access]').forEach(button => button.addEventListener('click', () => busy(button, initialize)));

  async function logout() {
    if (dirty.size && !await confirmAction({ title: 'Ondoka kwenye akaunti?', message: 'Kuna mabadiliko ambayo hayajahifadhiwa. Yataachwa ukiondoka.', accept: 'Ondoka' })) return;
    const button = $('logoutButton');
    try { await busy(button, () => api('/api/auth/logout', { method: 'POST' })); showLogin(); notify('Umetoka kwenye akaunti.'); }
    catch (error) { notify(errorText(error), true); }
  }
  $('logoutButton').addEventListener('click', logout);

  document.querySelectorAll('[data-password-target]').forEach(button => button.addEventListener('click', () => {
    const input = $(button.dataset.passwordTarget); const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(visible)); button.setAttribute('aria-label', visible ? 'Ficha nenosiri' : 'Onyesha nenosiri');
    button.querySelector('use').setAttribute('href', visible ? '#ic-eye-off' : '#ic-eye');
  }));

  function resetPasswordVisibility() {
    document.querySelectorAll('[data-password-target]').forEach(button => {
      $(button.dataset.passwordTarget).type = 'password';
      button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-label', 'Onyesha nenosiri');
      button.querySelector('use').setAttribute('href', '#ic-eye');
    });
  }

  function closeMenu() { $('sidebar').classList.remove('is-open'); $('sidebar').inert = window.innerWidth <= 800; $('menuToggle').setAttribute('aria-expanded', 'false'); $('menuToggle').setAttribute('aria-label', 'Fungua menyu'); show('navBackdrop', false); }
  $('menuToggle').addEventListener('click', () => {
    const open = $('menuToggle').getAttribute('aria-expanded') !== 'true';
    $('sidebar').classList.toggle('is-open', open); $('sidebar').inert = !open && window.innerWidth <= 800; $('menuToggle').setAttribute('aria-expanded', String(open)); $('menuToggle').setAttribute('aria-label', open ? 'Funga menyu' : 'Fungua menyu'); show('navBackdrop', open);
    if (open) $('adminNav').querySelector('[aria-current="page"]')?.focus();
  });
  $('navBackdrop').addEventListener('click', closeMenu);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && $('sidebar').classList.contains('is-open') && !document.querySelector('dialog[open]')) { closeMenu(); $('menuToggle').focus(); } });
  const desktop = matchMedia('(min-width: 801px)'); desktop.addEventListener('change', closeMenu);

  document.querySelectorAll('[data-dirty-track]').forEach(form => {
    form.addEventListener('input', () => { if (state.authenticated) dirty.add(form.id); });
    form.addEventListener('change', () => { if (state.authenticated) dirty.add(form.id); });
  });
  $('scheduleForm').addEventListener('input', () => dirty.add('scheduleForm'));
  $('scheduleForm').addEventListener('change', () => dirty.add('scheduleForm'));
  window.addEventListener('beforeunload', event => { if (dirty.size && state.authenticated) { event.preventDefault(); event.returnValue = ''; } });

  async function navigate(panel, { force = false } = {}) {
    if (!state.authenticated || !Object.hasOwn(panels, panel)) return;
    if (!force && dirty.size && !await confirmAction({ title: 'Mabadiliko hayajahifadhiwa', message: 'Unataka kuondoka sehemu hii na kuacha mabadiliko ambayo hujahifadhi?', accept: 'Ondoka sehemu hii' })) return;
    dirty.clear(); state.panel = panel; const config = panels[panel];
    Object.keys(panels).forEach(name => show(`panel-${name}`, name === panel));
    document.querySelectorAll('[data-panel]').forEach(button => { const active = button.dataset.panel === panel; button.classList.toggle('is-active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    setText('topbarLabel', config.label); setText('pageEyebrow', config.eyebrow); setText('pageTitle', config.title); setText('pageDescription', config.description);
    history.replaceState(null, '', `${location.pathname}#${panel}`); document.title = `${config.label} · MasjiOmar`;
    closeMenu(); formError('pageError');
    await refreshPanel();
    if (state.authenticated) $('pageTitle').focus({ preventScroll: true });
  }
  document.querySelectorAll('[data-panel],[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.panel || button.dataset.go)));
  $('refreshButton').addEventListener('click', async () => { if (dirty.size && !await confirmAction({ title: 'Sasisha taarifa?', message: 'Kusasaisha kutaondoa mabadiliko ambayo bado hujahifadhi.', accept: 'Sasisha taarifa' })) return; dirty.clear(); await busy($('refreshButton'), refreshPanel); });

  async function refreshPanel() {
    const generation = ++state.pageRequest; const panel = state.panel; formError('pageError');
    try {
      if (panel === 'overview') await loadOverview();
      else if (panel === 'broadcast') { await getStation(); if (generation === state.pageRequest) renderBroadcast(); }
      else if (panel === 'settings') { await getStation(); if (generation === state.pageRequest) renderSettings(); }
      else if (panel === 'schedule') await loadSchedule();
      else if (panel === 'comments') await loadComments();
      else if (panel === 'account') { $('passwordForm').reset(); resetPasswordVisibility(); formError('passwordError'); }
    } catch (error) { if (state.authenticated && generation === state.pageRequest) formError('pageError', errorText(error)); }
  }

  async function getStation() { const data = await api('/api/admin/station'); state.station = data.station; updateDate(); return data.station; }
  function statusPill(status) { return make('span', `status-pill ${status}`, statuses[status] || status); }
  function empty(container, message, iconName = 'info') { container.replaceChildren(); const block = make('div', 'empty-state'); const illustration = make('span', 'empty-illustration'); illustration.append(icon(iconName)); block.append(illustration, make('p', '', message)); container.append(block); }

  async function loadOverview() {
    const result = await api('/api/admin/overview');
    if (!state.authenticated) return;
    state.station = result.station;
    const stats = result.stats || {};
    setText('statPending', stats.pendingComments ?? 0); setText('statApproved', stats.approvedComments ?? 0); setText('statRejected', stats.rejectedComments ?? 0); setText('statSchedule', stats.scheduleEntries ?? 0);
    setText('pendingBadge', stats.pendingComments ?? 0); show('pendingBadge', Number(stats.pendingComments) > 0);
    const program = result.station?.program || {};
    setText('overviewCategory', program.category || 'MAUDHUI YA REDIO'); setText('overviewProgram', program.title || 'Karibu MasjiOmar'); setText('overviewSubtitle', program.subtitle || 'Weka maelezo ya mada kwenye sehemu ya matangazo.');
    const enabled = Boolean(result.station?.streamEnabled && result.station?.streamUrl && !result.station.streamUrl.startsWith('https://widgets.cloud.caster.fm/'));
    setText('overviewStreamState', enabled ? 'Stream imewezeshwa' : 'Stream haijawezeshwa'); $('overviewStreamState').classList.toggle('good', enabled);
    setText('overviewStreamHelp', enabled ? 'Wasikilizaji wanaweza kujaribu kusikiliza stream iliyowekwa.' : 'Weka anwani ya stream na uwashe matangazo ukiwa tayari.');
    renderRecentComments(Array.isArray(result.recentComments) ? result.recentComments : []);
    renderAudit(Array.isArray(result.audit) ? result.audit : []);
    updateDate();
  }
  function renderRecentComments(comments) {
    const container = $('recentComments'); container.replaceChildren();
    if (!comments.length) { empty(container, 'Maoni ya wasikilizaji yataonekana hapa yakipokelewa.', 'chat'); return; }
    comments.slice(0, 3).forEach(comment => { const item = make('article', 'recent-item'); const meta = make('div', 'recent-meta'); meta.append(make('strong', '', comment.name), statusPill(comment.status)); item.append(meta, make('p', '', comment.text)); container.append(item); });
  }
  function renderAudit(entries) {
    const container = $('auditList'); container.replaceChildren();
    if (!entries.length) { empty(container, 'Shughuli za usimamizi zitaonekana hapa.', 'shield'); return; }
    const labels = { 'auth.login': 'Msimamizi ameingia', 'auth.logout': 'Msimamizi ametoka', 'auth.password': 'Nenosiri limebadilishwa', 'password.change': 'Nenosiri limebadilishwa', 'station.update': 'Taarifa za redio zimehifadhiwa', 'settings.update': 'Mipangilio imehifadhiwa', 'schedule.create': 'Kipindi kimeongezwa', 'schedule.update': 'Kipindi kimehaririwa', 'schedule.delete': 'Kipindi kimefutwa', 'comment.approve': 'Maoni yameruhusiwa', 'comment.reject': 'Maoni yamekataliwa', 'comment.update': 'Hali ya maoni imebadilishwa', 'comment.delete': 'Maoni yamefutwa', 'admin.create': 'Akaunti ya msimamizi imeandaliwa', 'admin.password': 'Nenosiri limebadilishwa' };
    entries.slice(0, 8).forEach(entry => {
      const row = make('article', 'audit-row'); const emblem = make('span', 'audit-icon'); emblem.append(icon('clock'));
      const copy = make('div', 'audit-copy'); copy.append(make('strong', '', labels[entry.action] || 'Shughuli ya usimamizi'));
      const detail = typeof entry.detail === 'string' ? entry.detail : ''; const actor = typeof entry.actor === 'string' ? entry.actor : '';
      copy.append(make('p', '', [detail, actor].filter(Boolean).join(' · ') || 'Mabadiliko ya mfumo yamehifadhiwa.'));
      const time = make('time', 'audit-time', formatTime(entry.createdAt)); if (entry.createdAt) time.setAttribute('datetime', entry.createdAt);
      row.append(emblem, copy, time); container.append(row);
    });
  }

  function renderBroadcast() {
    const station = state.station || {}; $('streamEnabled').checked = Boolean(station.streamEnabled); $('streamUrl').value = station.streamUrl || '';
    show('streamSourceNotice', $('streamUrl').value.startsWith('https://widgets.cloud.caster.fm/'));
    $('programCategory').value = station.program?.category || ''; $('programTitleInput').value = station.program?.title || ''; $('programSubtitleInput').value = station.program?.subtitle || '';
    $('speakerIconInput').value = station.program?.speakerIcon || 'mic';
    $('topicIconInput').value = station.program?.topicIcon || 'topic';
    $('showTopicInput').checked = station.program?.showTopic !== false;
    show('broadcastPreview', false); formError('broadcastError'); dirty.delete('broadcastForm');
  }
  $('previewBroadcast').addEventListener('click', () => {
    const enabled = $('streamEnabled').checked;
    const url = $('streamUrl').value.trim();
    setText('broadcastPreviewCategory', $('programCategory').value.trim() || 'MAUDHUI YA REDIO');
    setText('broadcastPreviewTitle', $('programTitleInput').value.trim() || 'Hakuna kichwa cha mada');
    setText('broadcastPreviewSubtitle', $('programSubtitleInput').value.trim() || 'Hakuna maelezo yaliyowekwa.');
    setText('broadcastPreviewStream', enabled && url ? 'Stream imechaguliwa kwa wasikilizaji; hali ya sauti haijajaribiwa.' : 'Stream haijawezeshwa kwa wasikilizaji.');
    show('broadcastPreview', true);
    $('broadcastPreview').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  $('broadcastForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('broadcastError');
    const patch = {
      streamEnabled: $('streamEnabled').checked,
      streamUrl: $('streamUrl').value.trim(),
      program: {
        category: $('programCategory').value.trim(),
        title: $('programTitleInput').value.trim(),
        subtitle: $('programSubtitleInput').value.trim(),
        speakerIcon: $('speakerIconInput').value,
        topicIcon: $('topicIconInput').value,
        showTopic: $('showTopicInput').checked
      }
    };
    if (!event.currentTarget.reportValidity()) return;
    if (patch.streamEnabled && !patch.streamUrl) { formError('broadcastError', 'Weka anwani ya audio stream kabla ya kuruhusu kusikiliza.'); $('streamUrl').focus(); return; }
    try { await busy(event.currentTarget, async () => { const latest = await getStation(); const result = await api('/api/admin/station', { method: 'PUT', data: { ...latest, ...patch } }); state.station = result.station; dirty.delete('broadcastForm'); renderBroadcast(); notify('Matangazo na mada vimehifadhiwa.'); }); }
    catch (error) { if (state.authenticated) formError('broadcastError', errorText(error)); }
  });

  function renderSettings() {
    const station = state.station || {}; $('stationNameInput').value = station.name || ''; $('mosqueNameInput').value = station.mosqueName || ''; $('taglineInput').value = station.tagline || '';
    $('timezoneInput').value = station.timezone || 'Africa/Dar_es_Salaam'; $('announcementInput').value = station.announcement || ''; $('commentsOpenInput').checked = Boolean(station.commentsOpen);
    formError('settingsError'); dirty.delete('settingsForm');
  }
  $('settingsForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('settingsError');
    const patch = { name: $('stationNameInput').value.trim(), mosqueName: $('mosqueNameInput').value.trim(), tagline: $('taglineInput').value.trim(), timezone: $('timezoneInput').value.trim(), announcement: $('announcementInput').value.trim(), commentsOpen: $('commentsOpenInput').checked };
    if (!event.currentTarget.reportValidity()) return;
    try { new Intl.DateTimeFormat('sw-TZ', { timeZone: patch.timezone }).format(); } catch (_) { formError('settingsError', 'Timezone hii haitambuliki. Kwa Tanzania tumia Africa/Dar_es_Salaam.'); return; }
    try { await busy(event.currentTarget, async () => { const latest = await getStation(); const result = await api('/api/admin/station', { method: 'PUT', data: { ...latest, ...patch } }); state.station = result.station; dirty.delete('settingsForm'); renderSettings(); updateDate(); notify('Mipangilio ya redio imehifadhiwa.'); }); }
    catch (error) { if (state.authenticated) formError('settingsError', errorText(error)); }
  });

  function recurrenceLabel(entry) { if (entry.recurrence === 'date') return formatDate(entry.date); if (entry.recurrence === 'weekly') return (Array.isArray(entry.weekdays) ? entry.weekdays : []).map(day => weekdays[day] || '').filter(Boolean).join(', '); return 'Kila siku'; }
  function actionButton(label, iconName, className, action) { const button = make('button', className); button.type = 'button'; button.setAttribute('aria-label', label); button.title = label; button.append(icon(iconName)); button.addEventListener('click', async () => { try { await action(button); } catch (error) { if (state.authenticated) notify(errorText(error), true); } }); return button; }

  async function loadSchedule() {
    const request = ++state.scheduleRequest;
    const [result, stationResult] = await Promise.all([api('/api/admin/schedule'), api('/api/admin/station')]);
    if (!state.authenticated || request !== state.scheduleRequest) return;
    state.schedule = Array.isArray(result.entries) ? result.entries : []; state.station = stationResult.station;
    setText('scheduleTimezone', `Timezone: ${timezone()}. Muda unatumia saa 24.`);
    const container = $('scheduleEntries'); container.replaceChildren();
    if (!state.schedule.length) { empty(container, 'Bado hakuna kipindi. Ongeza darsa au kipindi cha kwanza kwenye ratiba.', 'calendar'); return; }
    state.schedule.forEach(entry => {
      const row = make('article', 'schedule-entry');
      const timing = make('div', 'schedule-time'); timing.append(make('strong', '', entry.start), make('span', '', `hadi ${entry.end}`));
      const content = make('div', 'schedule-copy'); content.append(make('h3', '', entry.title)); if (entry.speaker) content.append(make('p', '', entry.speaker));
      const meta = make('div', 'schedule-meta'); meta.append(make('span', '', recurrenceLabel(entry)), make('span', `status-pill ${entry.enabled ? 'good' : ''}`, entry.enabled ? 'Inaonekana' : 'Imefichwa')); content.append(meta);
      const actions = make('div', 'schedule-actions');
      const useTopic = make('button', 'row-text-button', 'Tumia mada'); useTopic.type = 'button'; useTopic.title = 'Weka mada hii kwenye ukurasa wa redio';
      useTopic.addEventListener('click', async () => {
        try {
          if (!await confirmAction({ title: 'Tumia mada hii?', message: `“${entry.title}” itaonekana kama mada kwenye ukurasa wa wasikilizaji.`, accept: 'Tumia mada' })) return;
          await busy(useTopic, async () => { const station = await getStation(); const result = await api('/api/admin/station', { method: 'PUT', data: { ...station, program: { ...station.program, title: entry.title, subtitle: entry.speaker || '' } } }); state.station = result.station; notify('Mada imewekwa kwenye ukurasa wa redio.'); });
        } catch (error) { if (state.authenticated) notify(errorText(error), true); }
      });
      const duplicate = make('button', 'row-text-button', 'Nakili kipindi');
      duplicate.type = 'button';
      duplicate.title = 'Tengeneza nakala ya kipindi ili uibadilishe kabla ya kuhifadhi';
      duplicate.addEventListener('click', () => {
        openSchedule({ ...entry, id: '', title: entry.title + ' (nakala)' });
        setText('scheduleDialogTitle', 'Nakili kipindi');
      });
      actions.append(useTopic, duplicate, actionButton(`Hariri ${entry.title}`, 'edit', 'icon-button', () => openSchedule(entry)), actionButton(`Futa ${entry.title}`, 'trash', 'icon-button delete-button', async button => {
        if (!await confirmAction({ title: 'Futa kipindi?', message: `“${entry.title}” kitaondolewa kwenye ratiba.`, accept: 'Futa kipindi', danger: true })) return;
        await busy(button, () => api(`/api/admin/schedule/${encodeURIComponent(entry.id)}`, { method: 'DELETE' })); await loadSchedule(); notify('Kipindi kimeondolewa kwenye ratiba.');
      }));
      row.append(timing, content, actions); container.append(row);
    });
  }

  function updateRecurrenceFields() { const recurrence = $('scheduleRecurrence').value; show('weekdaysField', recurrence === 'weekly'); show('scheduleDateField', recurrence === 'date'); $('scheduleDateInput').required = recurrence === 'date'; }
  function openSchedule(entry = null) {
    $('scheduleForm').reset(); dirty.delete('scheduleForm'); formError('scheduleFormError');
    $('scheduleEntryId').value = entry?.id || ''; $('scheduleTitleInput').value = entry?.title || ''; $('scheduleSpeakerInput').value = entry?.speaker || '';
    $('scheduleStart').value = entry?.start || ''; $('scheduleEnd').value = entry?.end || ''; $('scheduleRecurrence').value = entry?.recurrence || 'daily'; $('scheduleDateInput').value = entry?.date || ''; $('scheduleEnabled').checked = entry ? Boolean(entry.enabled) : true;
    document.querySelectorAll('input[name="weekday"]').forEach(input => { input.checked = Boolean(entry?.weekdays?.includes(Number(input.value))); });
    updateRecurrenceFields(); setText('scheduleDialogTitle', entry ? 'Hariri kipindi' : 'Ongeza kipindi'); $('scheduleDialog').showModal(); $('scheduleTitleInput').focus();
  }
  async function closeSchedule() {
    if (dirty.has('scheduleForm') && !await confirmAction({ title: 'Funga fomu?', message: 'Mabadiliko ya kipindi hiki hayajahifadhiwa. Unataka kuyaacha?', accept: 'Acha mabadiliko' })) return;
    dirty.delete('scheduleForm'); $('scheduleDialog').close();
  }
  $('addSchedule').addEventListener('click', () => openSchedule());
  $('closeScheduleDialog').addEventListener('click', closeSchedule); $('cancelSchedule').addEventListener('click', closeSchedule);
  $('scheduleDialog').addEventListener('cancel', event => { event.preventDefault(); closeSchedule(); });
  $('scheduleRecurrence').addEventListener('change', updateRecurrenceFields);
  $('scheduleForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('scheduleFormError');
    const id = $('scheduleEntryId').value;
    const recurrence = $('scheduleRecurrence').value;
    const payload = { title: $('scheduleTitleInput').value.trim(), speaker: $('scheduleSpeakerInput').value.trim(), start: $('scheduleStart').value, end: $('scheduleEnd').value, recurrence, weekdays: recurrence === 'weekly' ? [...document.querySelectorAll('input[name="weekday"]:checked')].map(input => Number(input.value)) : [], date: recurrence === 'date' ? $('scheduleDateInput').value : '', enabled: $('scheduleEnabled').checked };
    if (!event.currentTarget.reportValidity()) return;
    if (payload.end <= payload.start) { formError('scheduleFormError', 'Muda wa kumaliza uwe baada ya muda wa kuanza. Kipindi kinachovuka usiku wa manane kigawanywe katika vipengele viwili.'); return; }
    if (recurrence === 'weekly' && !payload.weekdays.length) { formError('scheduleFormError', 'Chagua angalau siku moja ya wiki.'); return; }
    try {
      await busy(event.currentTarget, async () => {
        await api(id ? `/api/admin/schedule/${encodeURIComponent(id)}` : '/api/admin/schedule', { method: id ? 'PUT' : 'POST', data: payload });
        dirty.delete('scheduleForm'); $('scheduleDialog').close(); await loadSchedule(); notify(id ? 'Kipindi kimehaririwa.' : 'Kipindi kimeongezwa kwenye ratiba.');
      });
    } catch (error) { if (state.authenticated) formError('scheduleFormError', errorText(error)); }
  });

  async function loadComments(allowBacktrack = true) {
    const request = ++state.commentRequest;
    const result = await api(`/api/admin/comments?status=${encodeURIComponent(state.commentStatus)}&limit=${state.commentLimit}&offset=${state.commentOffset}&q=${encodeURIComponent(state.commentQuery)}`);
    if (!state.authenticated || request !== state.commentRequest) return;
    state.commentTotal = Number(result.total) || 0;
    if (allowBacktrack && state.commentOffset > 0 && state.commentOffset >= state.commentTotal) { state.commentOffset = Math.max(0, Math.floor((state.commentTotal - 1) / state.commentLimit) * state.commentLimit); return loadComments(false); }
    const comments = Array.isArray(result.comments) ? result.comments : []; const container = $('adminComments'); container.replaceChildren();
    if (!comments.length) empty(container, state.commentStatus === 'pending' ? 'Hakuna maoni yanayosubiri ukaguzi kwa sasa.' : 'Hakuna maoni katika sehemu hii.', 'chat');
    comments.forEach(comment => {
      const row = make('article', 'moderation-entry');
      const top = make('div', 'moderation-top'); const avatar = make('span', 'avatar', initialLetters(comment.name)); avatar.setAttribute('aria-hidden', 'true');
      const identity = make('div', 'moderation-identity'); const time = make('time', '', formatTime(comment.createdAt)); if (comment.createdAt) time.setAttribute('datetime', comment.createdAt); identity.append(make('strong', '', comment.name), time); top.append(avatar, identity, statusPill(comment.status));
      const actions = make('div', 'moderation-actions');
      if (comment.status === 'approved') {
        const pinned = comment.id === result.pinnedId;
        if (pinned) top.append(make('span', 'status-pill', 'Imebandikwa'));
        const button = actionButton(pinned ? 'Ondoa pin' : 'Bandika juu', 'pin', 'button secondary', async target => {
          await busy(target, () => api(`/api/admin/comments/${encodeURIComponent(comment.id)}`, { method: 'PATCH', data: { pinned: !pinned } }));
          await loadComments();
          notify(pinned ? 'Pin imeondolewa.' : 'Maoni yamebandikwa juu.');
        });
        button.append(make('span', '', pinned ? 'Ondoa pin' : 'Bandika juu'));
        actions.append(button);
      }
      const addStatusAction = (status, label, emblem, primary = false) => {
        if (comment.status === status) return;
        const button = make('button', `button ${primary ? 'primary' : 'secondary'}`); button.type = 'button'; button.append(icon(emblem), make('span', '', label));
        button.addEventListener('click', async () => { try { await busy(button, () => api(`/api/admin/comments/${encodeURIComponent(comment.id)}`, { method: 'PATCH', data: { status } })); await loadComments(); notify(status === 'approved' ? 'Maoni yameruhusiwa kuonekana.' : status === 'rejected' ? 'Maoni yamekataliwa.' : 'Maoni yamerudishwa kwa ukaguzi.'); refreshPendingCount(); } catch (error) { if (state.authenticated) notify(errorText(error), true); } });
        actions.append(button);
      };
      addStatusAction('approved', 'Ruhusu', 'check', true); addStatusAction('rejected', 'Kataa', 'close'); if (comment.status !== 'pending') addStatusAction('pending', 'Rudisha ukaguzi', 'clock');
      actions.append(actionButton(`Futa maoni ya ${comment.name}`, 'trash', 'icon-button delete-button', async button => {
        if (!await confirmAction({ title: 'Futa maoni?', message: 'Maoni haya yataondolewa kabisa kwenye mfumo. Unaweza kuchagua “Kataa” ikiwa unataka kuyaficha pekee.', accept: 'Futa maoni', danger: true })) return;
        await busy(button, () => api(`/api/admin/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' })); await loadComments(); notify('Maoni yamefutwa.'); refreshPendingCount();
      }));
      row.append(top, make('p', 'moderation-message', comment.text), actions); container.append(row);
    });
    const from = comments.length ? state.commentOffset + 1 : 0; const to = state.commentOffset + comments.length;
    setText('commentsRange', `${from}–${to} kati ya maoni ${state.commentTotal}`); $('commentsPrevious').disabled = state.commentOffset === 0; $('commentsNext').disabled = !result.hasMore;
  }
  async function refreshPendingCount() { try { const result = await api('/api/admin/overview'); if (!state.authenticated) return; setText('pendingBadge', result.stats?.pendingComments ?? 0); show('pendingBadge', Number(result.stats?.pendingComments) > 0); } catch (_) { /* Main operation has already completed; next refresh updates the counter. */ } }
  $('commentSearch').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      if (!state.authenticated) return;
      state.commentQuery = $('commentSearch').value.trim();
      state.commentOffset = 0;
      try { await loadComments(); } catch (error) { if (state.authenticated) formError('pageError', errorText(error)); }
    }, 300);
  });
  $('clearCommentSearch').addEventListener('click', async () => {
    clearTimeout(searchTimer); $('commentSearch').value = ''; state.commentQuery = ''; state.commentOffset = 0;
    try { await loadComments(); } catch (error) { if (state.authenticated) formError('pageError', errorText(error)); }
    $('commentSearch').focus();
  });
  $('commentFilters').addEventListener('click', async event => {
    const button = event.target.closest('[data-status]'); if (!button) return;
    state.commentStatus = button.dataset.status; state.commentOffset = 0;
    document.querySelectorAll('[data-status]').forEach(item => { const active = item === button; item.classList.toggle('is-active', active); item.setAttribute('aria-pressed', String(active)); });
    try { await loadComments(); } catch (error) { if (state.authenticated) formError('pageError', errorText(error)); }
  });
  $('commentsPrevious').addEventListener('click', async () => { state.commentOffset = Math.max(0, state.commentOffset - state.commentLimit); try { await loadComments(); } catch (error) { if (state.authenticated) formError('pageError', errorText(error)); } });
  $('commentsNext').addEventListener('click', async () => { state.commentOffset += state.commentLimit; try { await loadComments(); } catch (error) { if (state.authenticated) formError('pageError', errorText(error)); } });

  $('passwordForm').addEventListener('submit', async event => {
    event.preventDefault(); formError('passwordError');
    const currentPassword = $('currentPassword').value; const newPassword = $('newPassword').value;
    if (!event.currentTarget.reportValidity()) return;
    if (newPassword !== $('confirmPassword').value) { formError('passwordError', 'Manenosiri mapya hayalingani. Hakikisha umeandika nenosiri lilelile mara mbili.'); $('confirmPassword').focus(); return; }
    if (newPassword === currentPassword) { formError('passwordError', 'Chagua nenosiri jipya tofauti na la sasa.'); return; }
    try { await busy(event.currentTarget, () => api('/api/auth/password', { method: 'POST', data: { currentPassword, newPassword } })); dirty.delete('passwordForm'); showLogin(); notify('Nenosiri limebadilishwa. Ingia tena kwa nenosiri jipya.'); }
    catch (error) { if (state.authenticated) formError('passwordError', errorText(error)); }
  });

  setInterval(() => { if (state.authenticated) updateDate(); if (state.authenticated && !document.hidden && state.panel === 'overview' && !dirty.size && !document.querySelector('dialog[open]')) loadOverview().catch(() => { /* Keep last good overview; explicit refresh reports errors. */ }); }, 45000);

  async function initialize() {
    const request = ++state.accessRequest;
    try {
      const session = await api('/api/auth/session', { authRequired: false });
      if (request !== state.accessRequest) return;
      if (!session.authenticated) {
        let setupStatus;
        try { setupStatus = await api('/api/setup/status', { authRequired: false }); }
        catch (error) {
          if (request !== state.accessRequest) return;
          if (error.status === 404) { showLogin(); return; }
          throw error;
        }
        if (request !== state.accessRequest) return;
        if (typeof setupStatus?.required !== 'boolean' || typeof setupStatus?.enabled !== 'boolean') throw new Error('Mfumo haujarudisha hali sahihi ya akaunti. Tafadhali jaribu tena.');
        if (!setupStatus.required) showLogin();
        else showSetupState(setupStatus.enabled ? 'setup' : 'unavailable');
        return;
      }
      acceptSession(session);
      const requested = location.hash.slice(1);
      await navigate(Object.hasOwn(panels, requested) ? requested : 'overview', { force: true });
    } catch (error) { if (request === state.accessRequest) showSetupState('error', errorText(error)); }
  }
  initialize();
})();
