/* MasjiOmar public radio client. All shared content comes from the server. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const put = (id, value) => { if ($(id)) $(id).textContent = String(value ?? ''); };
  const show = (id, visible) => { if ($(id)) $(id).hidden = !visible; };
  const on = (id, event, fn) => $(id)?.addEventListener(event, fn);
  const make = (tag, cls, text) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = String(text);
    return element;
  };
  const audio = $('radioAudio');
  const playerOnly = new URLSearchParams(location.search).get('player') === '1';
  document.body.classList.toggle('player-only', playerOnly);
  show('openPlayerTab', !playerOnly);
  show('playerTabHelp', playerOnly);
  const casterPlayer = $('casterPlayer');
  const casterFrameOrigin = location.hostname === 'masjidomari.netlify.app' ? 'https://masjidomar.online' : 'https://masjidomari.netlify.app';
  const state = { station: null, source: '', player: 'unconfigured', expected: false, attempt: 0, playerVisible: true, clockOffset: 0, sending: false, stationBusy: false, commentsBusy: false, scheduleSequence: 0, commentSignature: '', error: '' };
  let connectionTimer;
  let toastTimer;

  function notify(message) {
    clearTimeout(toastTimer);
    put('toastMessage', message);
    show('toast', true);
    toastTimer = setTimeout(() => show('toast', false), 6500);
  }
  async function api(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(path, {
        ...options, cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
        headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || 'Huduma haipatikani kwa sasa. Tafadhali jaribu tena.');
      return body;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('Muunganisho umechukua muda mrefu. Tafadhali jaribu tena.');
      throw error;
    } finally { clearTimeout(timeout); }
  }
  function sourceUrl(raw) {
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }
  function configurePlayer(source) {
    const url = source ? new URL(source) : null;
    const useWidget = url?.origin === 'https://widgets.cloud.caster.fm' && url.pathname === '/player/';
    if (useWidget) {
      const embed = new URL('/radio-player', casterFrameOrigin);
      for (const name of ['token', 'theme', 'color', 'channelId']) {
        if (url.searchParams.has(name)) embed.searchParams.set(name, url.searchParams.get(name));
      }
      if (casterPlayer.src !== embed.href) {
        casterPlayer.style.removeProperty('height');
        casterPlayer.src = embed.href;
      }
    }
    if (!useWidget && casterPlayer.hasAttribute('src')) casterPlayer.removeAttribute('src');
    show('casterPlayer', useWidget);
    show('nativePlayerStage', !useWidget);
    show('nativePlayerCaption', !useWidget);
    return useWidget ? '' : source;
  }
  window.addEventListener('message', ({ origin, source, data }) => {
    if (casterPlayer.hidden || origin !== casterFrameOrigin || source !== casterPlayer.contentWindow) return;
    if (data?.type !== 'masjiomar:caster-size' || !Number.isInteger(data.height) || data.height < 100 || data.height > 1200) return;
    casterPlayer.style.height = `${data.height + 2}px`;
  });
  function timezone() { return state.station?.timezone || 'Africa/Dar_es_Salaam'; }
  function now() { return new Date(Date.now() + state.clockOffset); }
  function stationParts() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now());
    return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  }
  function selectedDate() {
    const parts = stationParts();
    const offset = Number($('scheduleDaySelect').value) === 1 ? 1 : 0;
    return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + offset, 12));
  }
  function updateClock() {
    put('stationClock', new Intl.DateTimeFormat('sw-TZ', { timeZone: timezone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now()));
    put('copyrightYear', now().getFullYear());
  }

  const playerCopy = {
    unconfigured: { status: 'Karibu MasjiOmar', hint: 'Matangazo hayapo kwa sasa. Tafadhali angalia ratiba.', badge: 'REDIO YA MTANDAONI', action: 'Sikiliza redio' },
    idle: { status: 'Sikiliza moja kwa moja', hint: 'Bonyeza Play kuanza kusikiliza.', badge: 'REDIO YA MTANDAONI', action: 'Anza kusikiliza' },
    loading: { status: 'Inaunganisha…', hint: 'Tunasubiri sauti ya matangazo.', badge: 'INAUNGANISHA', action: 'Ghairi kuunganisha' },
    playing: { status: 'Unasikiliza sasa', hint: 'Endelea kusikiliza na kushiriki maoni yako.', badge: 'MOJA KWA MOJA', action: 'Sitisha kusikiliza' },
    paused: { status: 'Umesitisha kusikiliza', hint: 'Bonyeza Play kurudi kwenye matangazo ya sasa.', badge: 'IMESITISHWA', action: 'Endelea kusikiliza' },
    error: { status: 'Sauti haipatikani kwa sasa', hint: 'Angalia intaneti na ujaribu tena.', badge: 'JARIBU TENA', action: 'Jaribu kusikiliza tena' }
  };
  function updateMiniPlayer() {
    show('stickyPlayer', !state.playerVisible && ['playing', 'loading', 'paused'].includes(state.player));
  }
  function renderPlayer(value) {
    state.player = value;
    const copy = playerCopy[value];
    document.body.dataset.playerState = value;
    put('playerStatus', value === 'unconfigured' ? `Karibu ${state.station?.name || 'MasjiOmar'}` : copy.status);
    put('playerHint', value === 'error' && state.error ? state.error : copy.hint);
    put('liveBadge', copy.badge);
    put('miniPlayerState', copy.status);
    show('playerIconPlay', !['playing', 'loading'].includes(value));
    show('playerIconPause', value === 'playing');
    show('playerIconSpinner', value === 'loading');
    show('miniPlayIcon', value !== 'playing');
    show('miniPauseIcon', value === 'playing');
    show('retryButton', value === 'error');
    for (const id of ['playButton', 'miniPlayButton']) {
      $(id).setAttribute('aria-label', copy.action);
      $(id).setAttribute('aria-pressed', String(['playing', 'loading'].includes(value)));
      $(id).setAttribute('aria-busy', String(value === 'loading'));
    }
    updateMiniPlayer();
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = value === 'playing' ? 'playing' : value === 'paused' ? 'paused' : 'none'; } catch {}
    }
  }
  function disconnect() { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  function fail(message) {
    state.attempt++;
    state.expected = false;
    clearTimeout(connectionTimer);
    state.error = message;
    renderPlayer('error');
    disconnect();
  }
  function connectionDeadline() {
    clearTimeout(connectionTimer);
    connectionTimer = setTimeout(() => {
      if (state.expected && state.player === 'loading') fail('Muunganisho umechukua muda mrefu. Tafadhali jaribu tena.');
    }, 20000);
  }
  async function play() {
    if (!state.source) { notify('Matangazo hayapo kwa sasa. Tafadhali angalia ratiba.'); return; }
    const attempt = ++state.attempt;
    state.expected = true;
    state.error = '';
    renderPlayer('loading');
    connectionDeadline();
    try {
      audio.src = state.source;
      audio.load();
      await audio.play();
    } catch (error) {
      if (attempt !== state.attempt || !state.expected || error.name === 'AbortError') return;
      fail(error.name === 'NotAllowedError' ? 'Ruhusu sauti kwenye kivinjari, kisha bonyeza Play tena.' : 'Hatukuweza kufungua sauti. Tafadhali jaribu tena.');
    }
  }
  function pause() {
    state.attempt++;
    state.expected = false;
    clearTimeout(connectionTimer);
    renderPlayer(state.source ? 'paused' : 'unconfigured');
    disconnect();
  }
  function toggle() { if (['playing', 'loading'].includes(state.player)) pause(); else play(); }
  on('playButton', 'click', toggle);
  on('miniPlayButton', 'click', toggle);
  on('retryButton', 'click', play);
  audio.addEventListener('playing', () => {
    if (!state.expected) { audio.pause(); return; }
    if (audio.paused || audio.readyState < 2) return;
    clearTimeout(connectionTimer);
    renderPlayer('playing');
  });
  audio.addEventListener('waiting', () => { if (state.expected) { renderPlayer('loading'); connectionDeadline(); } });
  audio.addEventListener('stalled', () => { if (state.expected && audio.readyState < 3) { renderPlayer('loading'); connectionDeadline(); } });
  audio.addEventListener('error', () => { if (state.expected && audio.error) fail('Sauti ya redio haipatikani kwa sasa. Tafadhali jaribu tena.'); });
  audio.addEventListener('ended', () => { if (state.expected) fail('Matangazo yamesimama. Unaweza kuunganisha tena.'); });
  audio.addEventListener('pause', () => {
    if (state.expected && state.player === 'playing') { state.expected = false; clearTimeout(connectionTimer); renderPlayer('paused'); }
  });
  window.addEventListener('offline', () => { if (state.expected) fail('Intaneti imekatika. Unganisha tena kisha ujaribu Play.'); });
  window.addEventListener('pagehide', () => { if (state.expected) pause(); clearTimeout(connectionTimer); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => { state.playerVisible = entries[0].isIntersecting; updateMiniPlayer(); }, { threshold: .15 }).observe($('playButton'));
  }
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', play);
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('stop', pause);
    } catch {}
  }
  let savedVolume = .75;
  try { const saved = Number(localStorage.getItem('masjiomar:volume:v1')); if (localStorage.getItem('masjiomar:volume:v1') !== null && Number.isFinite(saved)) savedVolume = Math.min(1, Math.max(0, saved)); } catch {}
  audio.volume = savedVolume;
  function renderVolume() {
    const muted = audio.muted || audio.volume === 0;
    $('volumeSlider').value = String(audio.volume);
    $('volumeSlider').style.setProperty('--volume', `${audio.volume * 100}%`);
    $('volumeSlider').setAttribute('aria-valuetext', `Sauti asilimia ${Math.round(audio.volume * 100)}`);
    $('muteButton').setAttribute('aria-pressed', String(muted));
    $('muteButton').setAttribute('aria-label', muted ? 'Washa sauti' : 'Zima sauti');
    show('volumeIcon', !muted); show('muteIcon', muted);
  }
  on('volumeSlider', 'input', event => {
    audio.volume = Number(event.target.value); audio.muted = false;
    try { localStorage.setItem('masjiomar:volume:v1', String(audio.volume)); } catch {}
    renderVolume();
  });
  on('muteButton', 'click', () => { if (audio.volume === 0) { audio.volume = .5; audio.muted = false; } else audio.muted = !audio.muted; renderVolume(); });
  audio.addEventListener('volumechange', renderVolume);

  function setCommentAvailability() {
    const open = Boolean(state.station?.commentsOpen);
    $('commenterName').disabled = !open;
    $('commentText').disabled = !open;
    $('commentSubmit').disabled = !open || state.sending;
    put('commentsNotice', !state.station ? 'Tunasubiri muunganisho wa huduma ya maoni.' : open ? 'Maoni yako yataonekana baada ya kuidhinishwa na msimamizi.' : 'Sehemu ya maoni imefungwa kwa sasa.');
  }
  async function loadStation() {
    if (state.stationBusy) return;
    state.stationBusy = true;
    try {
      const data = await api('/api/station');
      if (!data.station || !data.station.program) throw new Error('Taarifa za redio hazijapatikana.');
      const firstLoad = state.station === null;
      state.station = data.station;
      const serverTime = Date.parse(data.serverTime);
      if (Number.isFinite(serverTime)) state.clockOffset = serverTime - Date.now();
      const nextSource = configurePlayer(state.station.streamEnabled ? sourceUrl(state.station.streamUrl) : '');
      if (state.source !== nextSource) {
        const wasPlaying = state.expected;
        pause(); state.source = nextSource;
        if (wasPlaying && nextSource) play(); else renderPlayer(nextSource ? 'idle' : 'unconfigured');
      } else if (firstLoad) renderPlayer(nextSource ? 'idle' : 'unconfigured');
      const program = state.station.program;
      put('programTitle', program.title); put('miniProgramTitle', program.title);
      put('programSubtitle', program.subtitle); put('programCategory', program.category);
      document.title = playerOnly ? `Sikiliza redio · ${state.station.name}` : `${state.station.name} — ${state.station.mosqueName}`;
      for (const el of document.querySelectorAll('[data-station-name]')) if (el.textContent !== state.station.name) el.textContent = state.station.name;
      for (const el of document.querySelectorAll('[data-mosque-name]')) el.textContent = state.station.mosqueName;
      for (const el of document.querySelectorAll('[data-station-tagline]')) el.textContent = state.station.tagline;
      put('stationAnnouncement', state.station.announcement);
      show('stationAnnouncement', Boolean(state.station.announcement));
      if ('mediaSession' in navigator && 'MediaMetadata' in window) {
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: program.title, artist: program.subtitle, album: state.station.name, artwork: [{ src: new URL('/assets/logo.webp', location.href).href, type: 'image/webp', sizes: '1536x1536' }] }); } catch {}
      }
      show('refreshStation', false);
      setCommentAvailability(); updateClock();
      if (firstLoad && !playerOnly) loadSchedule();
    } catch (error) {
      show('refreshStation', true);
      if (!state.station) { put('playerHint', 'Taarifa za redio hazijapatikana. Tafadhali pakia tena.'); setCommentAvailability(); }
    } finally { state.stationBusy = false; }
  }
  on('refreshStation', 'click', () => { loadStation(); if (!playerOnly) { loadComments(); loadSchedule(); } });

  async function loadSchedule() {
    const sequence = ++state.scheduleSequence;
    const selected = selectedDate();
    const date = selected.toISOString().slice(0, 10);
    put('scheduleDate', new Intl.DateTimeFormat('sw-TZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(selected));
    try {
      const data = await api(`/api/schedule?date=${encodeURIComponent(date)}`);
      if (sequence !== state.scheduleSequence) return;
      const list = $('scheduleList');
      list.replaceChildren();
      if (!Array.isArray(data.entries) || !data.entries.length) { list.append(make('li', 'empty-state', 'Ratiba ya siku hii itawekwa hivi karibuni.')); return; }
      const parts = stationParts();
      const clock = `${parts.hour}:${parts.minute}`;
      const isToday = Number($('scheduleDaySelect').value) === 0;
      for (const entry of data.entries) {
        const current = isToday && clock >= entry.start && clock < entry.end;
        const row = make('li', `schedule-item${current ? ' is-current' : ''}`);
        if (current) row.setAttribute('aria-current', 'true');
        const timing = make('div', 'schedule-time');
        timing.append(make('span', 'schedule-start', entry.start), make('span', 'schedule-end', entry.end));
        const copy = make('div', 'schedule-copy');
        copy.append(make('h3', 'schedule-title', entry.title));
        if (entry.speaker) copy.append(make('p', 'schedule-speaker', entry.speaker));
        row.append(timing, copy);
        if (current) row.append(make('span', 'schedule-badge', 'Kwa ratiba: sasa'));
        list.append(row);
      }
    } catch {
      if (sequence !== state.scheduleSequence) return;
      $('scheduleList').replaceChildren(make('li', 'empty-state', 'Ratiba haijapatikana. Tutajaribu tena.'));
    }
  }
  on('scheduleDaySelect', 'change', loadSchedule);

  async function loadComments() {
    if (state.commentsBusy) return;
    state.commentsBusy = true;
    try {
      const data = await api('/api/comments?limit=30');
      if (!Array.isArray(data.comments)) throw new Error('Invalid comments');
      const signature = JSON.stringify(data);
      if (signature === state.commentSignature) return;
      state.commentSignature = signature;
      put('commentCount', data.total ?? data.comments.length);
      const list = $('commentList');
      list.replaceChildren();
      if (!data.comments.length) list.append(make('p', 'empty-state', 'Karibu uwe wa kwanza kushiriki maoni yako.'));
      for (const comment of data.comments) {
        const row = make('article', 'comment-item');
        const avatar = make('div', 'comment-avatar', comment.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] || '').join('').toLocaleUpperCase());
        avatar.setAttribute('aria-hidden', 'true');
        const body = make('div', 'comment-body');
        const meta = make('div', 'comment-meta');
        meta.append(make('span', 'comment-name', comment.name));
        const date = new Date(comment.createdAt);
        if (Number.isFinite(date.getTime())) meta.append(make('span', 'comment-time', new Intl.DateTimeFormat('sw-TZ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone() }).format(date)));
        body.append(meta, make('p', 'comment-message', comment.text));
        row.append(avatar, body); list.append(row);
      }
    } catch {
      if (!state.commentSignature) $('commentList').replaceChildren(make('p', 'empty-state', 'Hatukuweza kupakia maoni. Tutajaribu tena.'));
    } finally { state.commentsBusy = false; }
  }
  on('commentText', 'input', event => { put('charCount', `${event.target.value.length} / 600`); event.target.setCustomValidity(''); });
  on('commenterName', 'input', event => event.target.setCustomValidity(''));
  on('commentForm', 'submit', async event => {
    event.preventDefault();
    if (state.sending || !state.station?.commentsOpen) return;
    const name = $('commenterName').value.trim();
    const text = $('commentText').value.trim();
    $('commenterName').setCustomValidity(name.length >= 2 && name.length <= 60 ? '' : 'Andika jina lenye herufi 2 hadi 60.');
    $('commentText').setCustomValidity(text.length >= 3 && text.length <= 600 ? '' : 'Andika maoni yenye herufi 3 hadi 600.');
    if (!event.currentTarget.reportValidity()) return;
    state.sending = true; setCommentAvailability();
    $('commentSubmit').setAttribute('aria-busy', 'true');
    try {
      const data = await api('/api/comments', { method: 'POST', body: JSON.stringify({ name, text, website: $('commentWebsite').value }) });
      if (data.status !== 'pending') throw new Error('Hatujaweza kuthibitisha kupokelewa kwa maoni.');
      $('commentText').value = ''; put('charCount', '0 / 600');
      notify('Maoni yamepokelewa. Yataonekana baada ya kuidhinishwa.');
    } catch (error) { notify(error.message || 'Maoni hayajatumwa. Ujumbe wako umebaki kwenye kisanduku.'); }
    finally { state.sending = false; setCommentAvailability(); $('commentSubmit').setAttribute('aria-busy', 'false'); }
  });

  function menu(open) {
    const active = typeof open === 'boolean' ? open : $('menuButton').getAttribute('aria-expanded') !== 'true';
    $('siteNav').classList.toggle('is-open', active);
    $('menuButton').setAttribute('aria-expanded', String(active));
    $('menuButton').setAttribute('aria-label', active ? 'Funga menyu' : 'Fungua menyu');
    if (active) $('siteNav').querySelector('a').focus();
  }
  on('menuButton', 'click', () => menu());
  on('siteNav', 'click', event => { if (event.target.closest('a')) menu(false); });
  document.addEventListener('click', event => { if (!$('siteNav').contains(event.target) && !$('menuButton').contains(event.target)) menu(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && $('menuButton').getAttribute('aria-expanded') === 'true') { menu(false); $('menuButton').focus(); } });
  matchMedia('(min-width: 761px)').addEventListener('change', event => { if (event.matches) menu(false); });
  on('logoOpen', 'click', () => $('logoDialog').showModal());
  on('logoClose', 'click', () => $('logoDialog').close());
  $('logoDialog').addEventListener('close', () => $('logoOpen').focus());
  $('logoDialog').addEventListener('click', event => {
    if (event.target !== $('logoDialog')) return;
    const box = $('logoDialog').getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('logoDialog').close();
  });
  on('shareButton', 'click', async () => {
    if (!['https:', 'http:'].includes(location.protocol) || ['localhost', '127.0.0.1'].includes(location.hostname)) { notify('Kiungo kitapatikana baada ya redio kuchapishwa.'); return; }
    const url = new URL('/', location.href).href;
    try {
      if (navigator.share) { await navigator.share({ title: state.station?.name || 'MasjiOmar', text: 'Karibu usikilize redio ya MasjiOmar.', url }); return; }
      await navigator.clipboard.writeText(url);
      notify('Kiungo cha redio kimenakiliwa.');
    } catch (error) { if (error.name !== 'AbortError') notify('Nakili kiungo kutoka kwenye anwani ya kivinjari.'); }
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        for (const link of document.querySelectorAll('#siteNav a')) link.classList.toggle('is-active', link.hash === `#${entry.target.id}`);
      }
    }, { rootMargin: '-20% 0px -50% 0px' });
    for (const id of ['sikiliza', 'maoni', 'ratiba']) observer.observe($(id));
  }
  renderPlayer('unconfigured'); renderVolume(); setCommentAvailability(); updateClock();
  loadStation();
  if (!playerOnly) loadComments();
  setInterval(() => { if (document.visibilityState === 'visible' || state.expected) loadStation(); }, 15000);
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    updateClock();
    if (!playerOnly) { loadComments(); loadSchedule(); }
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    loadStation();
    if (!playerOnly) { loadComments(); loadSchedule(); }
  });
})();
