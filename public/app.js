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
  const casterPlayer = $('casterPlayer');
  const casterFrameOrigin = location.hostname === 'masjidomari.netlify.app' ? 'https://masjidomar.online' : 'https://masjidomari.netlify.app';
  const state = { station: null, source: '', player: 'unconfigured', expected: false, attempt: 0, clockOffset: 0, sending: false, stationBusy: false, commentSequence: 0, scheduleSequence: 0, commentSignature: '', error: '' };
  let connectionTimer;
  let audioContext;
  let analyserInput;
  let waveformFrame;
  let olderComments = [];
  let commentCursor = null;
  let loadingOlder = false;
  let loadedOlder = false;
  let latestComments = [];
  let loadedCommentCount = null;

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
      if (casterPlayer.src !== embed.href) casterPlayer.src = embed.href;
    } else if (casterPlayer.hasAttribute('src')) {
      casterPlayer.removeAttribute('src');
      casterPlayer.style.removeProperty('height');
    }
    show('embeddedPlayer', useWidget);
    show('playerOrbit', !useWidget);
    show('nativePlayerCaption', !useWidget);
    $('sikiliza').classList.toggle('uses-embedded-player', useWidget);
    return useWidget ? '' : source;
  }
  window.addEventListener('message', ({ origin, source, data }) => {
    if (origin !== casterFrameOrigin || source !== casterPlayer.contentWindow) return;
    if (data?.type !== 'masjiomar:caster-size' || !Number.isInteger(data.height) || data.height < 100 || data.height > 1200) return;
    casterPlayer.style.height = `${data.height}px`;
  });
  function timezone() { return state.station?.timezone || 'Africa/Dar_es_Salaam'; }
  function now() { return new Date(Date.now() + state.clockOffset); }
  function stationParts() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone(), year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now());
    return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  }
  function updateHijriDate() {
    const date = now();
    const options = { timeZone: timezone(), day: 'numeric', month: 'long', year: 'numeric' };
    const ummAlQura = new Intl.DateTimeFormat('ar-SA', { ...options, calendar: 'islamic-umalqura' });
    const formatter = ummAlQura.resolvedOptions().calendar === 'islamic-umalqura'
      ? ummAlQura : new Intl.DateTimeFormat('ar-SA', { ...options, calendar: 'islamic-civil' });
    const label = formatter.format(date);
    const parts = stationParts();
    const time = $('hijriDate');
    if (time.textContent === label) return;
    time.textContent = label;
    time.dateTime = `${parts.year}-${parts.month}-${parts.day}`;
    $('openSchedule').setAttribute('aria-label', `Fungua ratiba, tarehe ya Hijria ${label}`);
  }
  function selectedDate() {
    const parts = stationParts();
    const offset = Number($('scheduleDaySelect').value) === 1 ? 1 : 0;
    return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + offset, 12));
  }
  const playerCopy = {
    unconfigured: { status: 'Sauti haipatikani kwa sasa.', action: 'Sikiliza redio' },
    idle: { status: '', action: 'Anza kusikiliza' },
    loading: { status: 'Inaunganisha…', action: 'Ghairi kuunganisha' },
    playing: { status: '', action: 'Sitisha kusikiliza' },
    paused: { status: '', action: 'Endelea kusikiliza' },
    error: { status: 'Sauti haipatikani kwa sasa.', action: 'Jaribu kusikiliza tena' }
  };
  function stopWaveform() {
    cancelAnimationFrame(waveformFrame);
    analyserInput?.disconnect();
    analyserInput = null;
    $('waveform').style.removeProperty('transform');
  }
  function syncWaveform() {
    if (analyserInput || !audioContext || audioContext.state !== 'running') return;
    try {
      const stream = audio.captureStream();
      if (!stream.getAudioTracks().length) return;
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyserInput = audioContext.createMediaStreamSource(stream);
      analyserInput.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      function update() {
        analyser.getFloatTimeDomainData(samples);
        const level = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
        $('waveform').style.transform = `scaleY(${.75 + Math.min(.55, level * 4)})`;
        waveformFrame = requestAnimationFrame(update);
      }
      update();
    } catch {
      stopWaveform();
    }
  }
  function renderPlayer(value) {
    if (value !== 'playing') stopWaveform();
    state.player = value;
    const copy = playerCopy[value];
    document.body.dataset.playerState = value;
    put('playerHint', value === 'error' && state.error ? state.error : copy.status);
    show('playerHint', Boolean(copy.status));
    show('playerIconPlay', !['playing', 'loading'].includes(value));
    show('playerIconPause', value === 'playing');
    show('playerIconSpinner', value === 'loading');
    show('retryButton', value === 'error');
    const playButton = $('playButton');
    playButton.setAttribute('aria-label', copy.action);
    playButton.setAttribute('aria-pressed', String(['playing', 'loading'].includes(value)));
    playButton.setAttribute('aria-busy', String(value === 'loading'));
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
    if (!state.source) {
      put('playerHint', 'Sauti haipatikani kwenye player hii kwa sasa.');
      show('playerHint', true);
      return;
    }
    if (typeof audio.captureStream === 'function' && typeof AudioContext === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      try {
        audioContext ||= new AudioContext();
        audioContext.resume().then(() => { if (state.player === 'playing') syncWaveform(); }).catch(() => {});
      } catch { /* Browser cannot capture audio for the waveform. */ }
    }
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
  on('retryButton', 'click', play);
  audio.addEventListener('playing', () => {
    if (!state.expected) { audio.pause(); return; }
    if (audio.paused || audio.readyState < 2) return;
    clearTimeout(connectionTimer);
    renderPlayer('playing');
    syncWaveform();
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
    $('commenterName').disabled = !open || $('commentNamePrompt').hidden;
    $('commentText').disabled = !open;
    $('commentSubmit').disabled = !open || state.sending;
    put('commentsNotice', state.station ? 'Maoni yamefungwa kwa sasa.' : 'Inapakia…');
    show('commentsNotice', !open);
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
      updateHijriDate();
      const configured = state.station.streamEnabled ? sourceUrl(state.station.streamUrl) : '';
      const nextSource = configurePlayer(configured);
      show('nativeVolume', Boolean(nextSource));
      if (state.source !== nextSource) {
        const wasPlaying = state.expected;
        pause(); state.source = nextSource;
        if (wasPlaying && nextSource) play(); else renderPlayer(nextSource ? 'idle' : 'unconfigured');
      } else if (firstLoad) renderPlayer(nextSource ? 'idle' : 'unconfigured');
      const program = state.station.program;
      put('programTitle', program.title);
      put('programSubtitle', program.subtitle);
      show('topicLine', program.showTopic !== false);
      show('speakerLine', Boolean(program.subtitle));
      const speaker = program.speakerIcon === 'person' ? 'person' : 'mic';
      $('speakerIcon').setAttribute('href', '#i-' + speaker);
      $('speakerIcon').closest('svg').toggleAttribute('hidden', program.speakerIcon === 'none');
      const topic = ['book', 'lesson'].includes(program.topicIcon) ? program.topicIcon : 'topic';
      $('topicIcon').setAttribute('href', '#i-' + topic);
      $('topicIcon').closest('svg').toggleAttribute('hidden', program.topicIcon === 'none');
      document.title = `${state.station.name} — ${state.station.mosqueName}`;
      for (const el of document.querySelectorAll('[data-station-name]')) if (el.textContent !== state.station.name) el.textContent = state.station.name;
      for (const el of document.querySelectorAll('[data-mosque-name]')) el.textContent = state.station.mosqueName;
      if ($('stationAnnouncement').textContent !== state.station.announcement) {
        put('stationAnnouncement', state.station.announcement);
        put('announcementRepeat', state.station.announcement);
      }
      show('announcementTicker', Boolean(state.station.announcement));
      if ('mediaSession' in navigator && 'MediaMetadata' in window) {
        try { navigator.mediaSession.metadata = new MediaMetadata({ title: program.title, artist: program.subtitle, album: state.station.name, artwork: [{ src: new URL('/assets/logo.webp', location.href).href, type: 'image/webp', sizes: '1536x1536' }] }); } catch {}
      }
      show('refreshStation', false);
      setCommentAvailability();
    } catch (error) {
      show('refreshStation', true);
      if (!state.station) { put('playerHint', 'Taarifa za redio hazijapatikana.'); show('playerHint', true); setCommentAvailability(); }
    } finally { state.stationBusy = false; }
  }
  on('refreshStation', 'click', loadStation);
  on('openSchedule', 'click', () => { $('ratiba').showModal(); loadSchedule(); });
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
      if (!Array.isArray(data.entries) || !data.entries.length) { list.append(make('li', 'empty-state', 'Hakuna vipindi.')); return; }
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

  function renderComment(comment) {
    const row = make('article', 'comment-item');
    const avatar = make('div', 'comment-avatar', comment.name.split(/\s+/).slice(0, 2).map(word => Array.from(word)[0] || '').join('').toLocaleUpperCase());
    avatar.setAttribute('aria-hidden', 'true');
    const body = make('div', 'comment-body');
    const meta = make('div', 'comment-meta');
    meta.append(make('span', 'comment-name', comment.name));
    const date = new Date(comment.createdAt);
    if (Number.isFinite(date.getTime())) {
      meta.append(make('span', 'comment-time', new Intl.DateTimeFormat('sw-TZ', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone()
      }).format(date)));
    }
    body.append(meta, make('p', 'comment-message', comment.text));
    row.append(avatar, body);
    return row;
  }
  function renderCommentList() {
    const pinnedId = $('pinnedComment').dataset.commentId;
    const unique = new Map([...olderComments, ...latestComments].map(comment => [comment.id, comment]));
    unique.delete(pinnedId);
    const sorted = [...unique.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const scroll = $('commentScroll');
    const list = $('commentList');
    const offset = scroll.scrollTop;
    list.replaceChildren(...sorted.map(renderComment));
    scroll.scrollTop = offset;
    show('loadOlderComments', Boolean(commentCursor));
  }
  async function loadComments() {
    const sequence = ++state.commentSequence;
    try {
      const data = await api('/api/comments?limit=30');
      if (sequence !== state.commentSequence || !Array.isArray(data.comments)) return;
      const signature = JSON.stringify(data);
      if (signature === state.commentSignature) return;
      state.commentSignature = signature;
      const pin = $('pinnedComment');
      pin.dataset.commentId = data.pinned?.id || '';
      pin.replaceChildren();
      if (data.pinned) pin.append(make('p', 'pin-label', 'Imebandikwa'), renderComment(data.pinned));
      show('pinnedComment', Boolean(data.pinned));
      if (loadedCommentCount !== null && data.total < loadedCommentCount) {
        olderComments = [];
        loadedOlder = false;
      }
      loadedCommentCount = data.total;
      latestComments = data.comments;
      if (!loadedOlder && !loadingOlder) commentCursor = data.next;
      renderCommentList();
    } catch {
      if (sequence === state.commentSequence && !state.commentSignature) $('commentList').replaceChildren(make('p', 'empty-state', 'Maoni hayajapatikana.'));
    }
  }
  async function loadOlderComments() {
    if (loadingOlder || !commentCursor) return;
    const cursor = commentCursor;
    const button = $('loadOlderComments');
    loadingOlder = true;
    button.disabled = true;
    try {
      const data = await api('/api/comments?' + new URLSearchParams({ limit: '30', before: cursor }));
      if (cursor !== commentCursor) return;
      olderComments.push(...data.comments);
      commentCursor = data.next;
      loadedOlder = true;
      renderCommentList();
    } catch {
      put('commentsNotice', 'Maoni ya awali hayajapatikana. Jaribu tena.');
      show('commentsNotice', true);
    } finally {
      loadingOlder = false;
      button.disabled = false;
    }
  }
  on('loadOlderComments', 'click', loadOlderComments);
  on('commentScroll', 'scroll', event => {
    const area = event.currentTarget;
    if (area.scrollHeight - area.scrollTop - area.clientHeight < 64) loadOlderComments();
  });
  on('commentText', 'input', event => event.target.setCustomValidity(''));
  on('commentText', 'keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || state.sending) return;
    event.preventDefault();
    $('commentForm').requestSubmit();
  });
  on('commenterName', 'input', event => event.target.setCustomValidity(''));
  on('commentForm', 'submit', async event => {
    event.preventDefault();
    if (state.sending || !state.station?.commentsOpen) return;
    const message = $('commentText');
    const text = message.value.trim();
    message.setCustomValidity(text.length >= 3 && text.length <= 600 ? '' : 'Andika maoni yenye herufi 3 hadi 600.');
    if (!message.reportValidity()) return;
    const nameInput = $('commenterName');
    if ($('commentNamePrompt').hidden) {
      show('commentNamePrompt', true);
      nameInput.disabled = false;
      nameInput.focus();
      return;
    }
    const name = nameInput.value.trim();
    nameInput.setCustomValidity(name.length >= 2 && name.length <= 60 ? '' : 'Andika jina lenye herufi 2 hadi 60.');
    if (!nameInput.reportValidity()) return;
    state.sending = true;
    message.readOnly = true;
    nameInput.readOnly = true;
    setCommentAvailability();
    $('commentSubmit').setAttribute('aria-busy', 'true');
    try {
      const data = await api('/api/comments', { method: 'POST', body: JSON.stringify({ name, text, website: $('commentWebsite').value }) });
      if (data.status !== 'approved') throw new Error('Hatujaweza kuthibitisha kupokelewa kwa maoni.');
      message.value = '';
      nameInput.value = '';
      if (document.activeElement === nameInput) message.focus();
      show('commentNamePrompt', false);
      await loadComments();
      $('commentScroll').scrollTop = 0;
    } catch (error) {
      put('commentsNotice', error.message || 'Maoni hayajatumwa.');
      show('commentsNotice', true);
    } finally {
      state.sending = false;
      message.readOnly = false;
      nameInput.readOnly = false;
      nameInput.disabled = !state.station?.commentsOpen || $('commentNamePrompt').hidden;
      $('commentSubmit').disabled = !state.station?.commentsOpen;
      $('commentSubmit').setAttribute('aria-busy', 'false');
    }
  });

  on('logoOpen', 'click', () => $('logoDialog').showModal());
  on('logoClose', 'click', () => $('logoDialog').close());
  $('logoDialog').addEventListener('close', () => $('logoOpen').focus());
  $('logoDialog').addEventListener('click', event => {
    if (event.target !== $('logoDialog')) return;
    const box = $('logoDialog').getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) $('logoDialog').close();
  });
  renderPlayer('unconfigured'); renderVolume(); setCommentAvailability();
  updateHijriDate();
  loadStation();
  loadComments();
  setInterval(() => {
    if (document.visibilityState === 'visible') updateHijriDate();
    if (document.visibilityState === 'visible' || state.expected) loadStation();
    if (document.visibilityState === 'visible') loadComments();
    if (document.visibilityState === 'visible' && $('ratiba').open) loadSchedule();
  }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    loadStation();
    loadComments();
    if ($('ratiba').open) loadSchedule();
  });
})();
