/* Centernex browser dialpad: JsSIP -> WSS -> Asterisk -> Centernex SIP.
 *
 * Ways a number can arrive (click-to-call from Zoho CRM):
 *   1. URL:              /?account=acme&number=+14045551234&name=Jane%20Doe&autocall=1
 *   2. BroadcastChannel: call.html (opened by a Zoho custom button) hands the number to an open dialpad tab
 *   3. postMessage:      a Zoho widget that embeds this page sends {type:'centernex:dial', number, name}
 *
 * Only one dialpad per browser is active at a time (Web Locks), so a click never rings two tabs.
 */
(() => {
  'use strict';

  const cfg = Object.assign({
    wsUrl: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
    sipDomain: location.hostname,
    defaultCountryCode: '',
    iceServers: []
  }, window.CENTERNEX_DIALPAD_CONFIG || {});

  const ZOHO_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*(zoho\.(com|eu|in|com\.au|jp|sa|uk|com\.cn)|zohocloud\.ca|zohosandbox\.com)$/;
  const STORE_KEY = 'centernex.dialpad.credentials';
  // Customer (GHL sub-account) code, e.g. "acme". Each customer's Zoho URLs carry ?account=<code>.
  const ACCOUNT_RE = /^[a-z0-9]{2,20}$/;
  const urlAccount = (() => {
    const a = (new URLSearchParams(location.search).get('account') || '').trim().toLowerCase();
    return ACCOUNT_RE.test(a) ? a : '';
  })();
  const LOCK_NAME = 'centernex-dialpad-active';
  const CHANNEL_NAME = 'centernex-dialpad';
  const POPUP_NAME = 'centernex-dialpad';
  const inIframe = window.self !== window.top;

  const $ = id => document.getElementById(id);
  const views = ['view-login', 'view-busy', 'view-popup', 'view-phone'];

  let ua = null;
  let session = null;
  let sessionDirection = null;
  let creds = null;
  let muted = false;
  let held = false;
  let timerId = null;
  let callStartedAt = 0;
  let pendingAutocall = false;
  let releaseLock = null;
  let channel = null;
  let popupRef = null;
  let tone = null;
  let audioCtx = null;
  let notification = null;
  let titleTimer = null;
  const baseTitle = document.title;

  if (window.JsSIP && JsSIP.debug) JsSIP.debug.disable('JsSIP:*');

  // ------------------------------------------------------------------ helpers
  function log(msg) {
    const el = $('log');
    el.textContent += `[${new Date().toLocaleTimeString()}] ${msg}\n`;
    el.scrollTop = el.scrollHeight;
  }
  function setStatus(text, cls = '') {
    $('status').textContent = text;
    $('dot').className = 'dot ' + cls;
  }
  function show(view) {
    views.forEach(v => { $(v).hidden = v !== view; });
    $('menu').hidden = view !== 'view-phone';
    $('popout').hidden = !inIframe;
  }
  function normalizeNumber(raw) {
    let n = String(raw || '').trim().replace(/[^\d+*#]/g, '');
    if (n.startsWith('00')) n = '+' + n.slice(2);
    n = n.replace(/(?!^)\+/g, '');
    const digits = n.replace(/\D/g, '');
    if (cfg.defaultCountryCode && !n.startsWith('+') && /^\d{10}$/.test(n)) n = `+${cfg.defaultCountryCode}${n}`;
    return digits.length ? n : '';
  }
  function setContact(name) {
    const el = $('contact');
    el.textContent = name || '';
    el.hidden = !name;
  }
  function fmtDuration(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }
  function parentOrigin() {
    if (!inIframe) return null;
    try {
      const o = document.referrer ? new URL(document.referrer).origin : null;
      return o && ZOHO_ORIGIN.test(o) ? o : null;
    } catch (_) { return null; }
  }
  // Lets a future Zoho widget log calls. Only sent to a verified Zoho parent frame.
  function emitCallEvent(event, extra = {}) {
    const origin = parentOrigin();
    if (!origin) return;
    window.parent.postMessage(Object.assign({ type: 'centernex:call', event, direction: sessionDirection, number: $('number').value }, extra), origin);
  }

  // ------------------------------------------------------------------ audio (ringback / ringtone)
  function unlockAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function startTone(freqs, pattern, volume) {
    stopTone();
    const ctx = unlockAudio();
    if (!ctx) return;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(ctx.destination);
    const oscs = freqs.map(f => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(gain);
      o.start();
      return o;
    });
    let i = 0, timer = null;
    const step = () => {
      const [on, ms] = pattern[i++ % pattern.length];
      gain.gain.setValueAtTime(on ? volume : 0, ctx.currentTime);
      timer = setTimeout(step, ms);
    };
    step();
    tone = {
      stop() {
        clearTimeout(timer);
        oscs.forEach(o => { try { o.stop(); } catch (_) {} });
        gain.disconnect();
      }
    };
  }
  function stopTone() { if (tone) { tone.stop(); tone = null; } }
  const startRingback = () => startTone([440, 480], [[1, 2000], [0, 4000]], 0.05);
  const startRingtone = () => startTone([440, 480], [[1, 400], [0, 200], [1, 400], [0, 2000]], 0.12);

  function startAttention(caller) {
    stopAttention();
    let flip = false;
    titleTimer = setInterval(() => { document.title = (flip = !flip) ? `📞 ${caller}` : baseTitle; }, 900);
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try {
        notification = new Notification('Incoming call', { body: caller, tag: 'centernex-call', requireInteraction: true });
        notification.onclick = () => { window.focus(); notification.close(); };
      } catch (_) { /* some browsers only allow notifications from service workers */ }
    }
  }
  function stopAttention() {
    clearInterval(titleTimer);
    titleTimer = null;
    document.title = baseTitle;
    if (notification) { notification.close(); notification = null; }
  }

  // ------------------------------------------------------------------ single active instance
  function acquireLock(steal) {
    if (!navigator.locks) return Promise.resolve(true);
    return new Promise(resolve => {
      navigator.locks.request(LOCK_NAME, steal ? { steal: true } : { ifAvailable: true }, lock => {
        if (!lock) { resolve(false); return undefined; }
        resolve(true);
        return new Promise(release => { releaseLock = release; });
      }).catch(err => {
        if (err && err.name === 'AbortError') onLockLost();
      });
    });
  }
  function onLockLost() {
    log('Dialpad was opened in another tab/window; this one is now inactive');
    releaseLock = null;
    stopChannel();
    stopUa();
    $('busy-text').textContent = 'The dialpad moved to another tab or window of this browser.';
    show('view-busy');
    setStatus('Inactive', '');
  }
  function startChannel() {
    if (!('BroadcastChannel' in window) || channel) return;
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = e => {
      const m = e.data || {};
      if (m.type === 'dial' && m.number) {
        if (wrongAccount(m.account)) {
          // Never place a call for customer A through customer B's line.
          channel.postMessage({ type: 'dial-nack', reqId: m.reqId, account: activeAccount() });
          log(`Refused click-to-call for account ${m.account}: signed in to ${activeAccount()}`);
          return;
        }
        channel.postMessage({ type: 'dial-ack', reqId: m.reqId });
        log(`Click-to-call request for ${m.number}${m.autocall ? '' : ' (fill only)'}`);
        requestDial(m.number, m.name, m.autocall === true);
      }
    };
  }
  function stopChannel() { if (channel) { channel.close(); channel = null; } }

  // ------------------------------------------------------------------ credentials
  function loadCreds() {
    for (const store of [localStorage, sessionStorage]) {
      try {
        const v = JSON.parse(store.getItem(STORE_KEY) || 'null');
        if (v && v.account && v.user && v.pass) return v;
      } catch (_) {}
    }
    return null;
  }
  function saveCreds(c, remember) {
    try {
      clearCreds();
      (remember ? localStorage : sessionStorage).setItem(STORE_KEY, JSON.stringify(c));
    } catch (_) { /* storage blocked (e.g. third-party frame); the session still works */ }
  }
  function clearCreds() {
    try { localStorage.removeItem(STORE_KEY); sessionStorage.removeItem(STORE_KEY); } catch (_) {}
  }
  function activeAccount() { return (creds && creds.account) || urlAccount; }
  function wrongAccount(requested) {
    const a = String(requested || '').toLowerCase();
    return !!(a && activeAccount() && a !== activeAccount());
  }
  const readyText = c => `Ready · ${c.account} · ${c.user}`;

  // ------------------------------------------------------------------ SIP user agent
  function connect(c) {
    if (typeof JsSIP === 'undefined') { setStatus('JsSIP failed to load', 'bad'); return; }
    stopUa();
    creds = c;
    show('view-phone');
    setStatus('Connecting…', 'warn');
    const socket = new JsSIP.WebSocketInterface(cfg.wsUrl);
    ua = new JsSIP.UA({
      sockets: [socket],
      uri: `sip:${c.account}-${c.user}@${cfg.sipDomain}`,
      password: c.pass,
      register: true,
      session_timers: false,
      user_agent: 'Centernex-Dialpad',
      connection_recovery_min_interval: 2,
      connection_recovery_max_interval: 30
    });
    ua.on('connecting', () => setStatus('Connecting…', 'warn'));
    ua.on('connected', () => log('WebSocket connected'));
    ua.on('disconnected', () => { setStatus('Connection lost – retrying…', 'bad'); updateButtons(); log('WebSocket disconnected'); });
    ua.on('registered', () => {
      setStatus(readyText(c), 'ok');
      log(`Registered as ${c.account}-${c.user}`);
      updateButtons();
      if (pendingAutocall) { pendingAutocall = false; placeCall(); }
    });
    ua.on('unregistered', () => { setStatus('Not registered', 'bad'); updateButtons(); });
    ua.on('registrationFailed', e => {
      log('Registration failed: ' + (e.cause || 'unknown'));
      if (e.cause === JsSIP.C.causes.AUTHENTICATION_ERROR || e.cause === JsSIP.C.causes.REJECTED) {
        stopUa();
        clearCreds();
        showLogin('Wrong account, extension or password.');
      } else {
        setStatus('Registration failed – retrying…', 'bad');
      }
      updateButtons();
    });
    ua.on('newRTCSession', onNewSession);
    ua.start();
  }
  function stopUa() {
    if (session) { try { session.terminate(); } catch (_) {} }
    if (ua) {
      const old = ua;
      ua = null;
      old.removeAllListeners();
      try { old.stop(); } catch (_) {}
    }
    resetCall();
  }
  function showLogin(error) {
    show('view-login');
    setStatus('Signed out', '');
    $('login-error').textContent = error || '';
    $('login-error').hidden = !error;
    // An account given in the URL (the customer's Zoho link) is fixed; otherwise the agent types it.
    const account = urlAccount || (creds && creds.account) || '';
    $('login-account').value = account;
    $('login-account-row').hidden = !!urlAccount;
    $('login-account-fixed').hidden = !urlAccount;
    $('login-account-fixed').textContent = urlAccount ? `Account: ${urlAccount}` : '';
    if (creds && creds.account === account) $('login-ext').value = creds.user;
    $('login-pass').value = '';
    const first = ['login-account', 'login-ext', 'login-pass'].find(id => !$(id).value && !$(id).closest('[hidden]'));
    $(first || 'login-pass').focus();
  }

  // ------------------------------------------------------------------ calls
  function canCall() { return !!(ua && ua.isRegistered() && !session); }

  function requestDial(number, name, autocall) {
    const n = normalizeNumber(number);
    if (!n) return;
    if (session) { log(`Ignored dial request for ${n}: already in a call`); return; }
    if (popupRef && !popupRef.closed) {
      popupRef.postMessage({ type: 'centernex:dial', number: n, name, autocall, account: activeAccount() }, location.origin);
      popupRef.focus();
      return;
    }
    $('number').value = n;
    setContact(name || '');
    if (!autocall) { $('number').focus(); return; }
    if (canCall()) placeCall();
    else pendingAutocall = true;
  }

  function placeCall() {
    const number = normalizeNumber($('number').value);
    if (!number || !canCall()) return;
    $('number').value = number;
    unlockAudio();
    log(`Calling ${number}`);
    try {
      ua.call(number, {
        mediaConstraints: { audio: true, video: false },
        pcConfig: { iceServers: cfg.iceServers },
        rtcOfferConstraints: { offerToReceiveAudio: true, offerToReceiveVideo: false }
      });
    } catch (e) {
      log('Call could not start: ' + e.message);
    }
  }

  function onNewSession({ session: s, originator }) {
    if (originator === 'remote') {
      if (session) { s.terminate({ status_code: 486, reason_phrase: 'Busy Here' }); return; }
      const who = s.remote_identity.display_name || s.remote_identity.uri.user;
      const num = s.remote_identity.uri.user;
      session = s;
      sessionDirection = 'inbound';
      $('incoming-from').textContent = who && who !== num ? `${who} (${num})` : num;
      $('incoming').hidden = false;
      $('number').value = num;
      setContact(who && who !== num ? who : '');
      setStatus('Incoming call', 'warn');
      startRingtone();
      startAttention(who || num);
      emitCallEvent('ringing');
      log(`Incoming call from ${num}`);
    } else {
      session = s;
      sessionDirection = 'outbound';
      setStatus('Calling…', 'warn');
      $('call-state').textContent = 'Calling…';
      emitCallEvent('dialing');
    }
    if (s.connection) hookPeerConnection(s.connection);
    s.on('peerconnection', e => hookPeerConnection(e.peerconnection));
    s.on('progress', e => {
      if (s.direction !== 'outgoing') return;
      const r = e.response;
      if (r && r.status_code === 183 && r.body) stopTone(); // provider sends its own ringback/announcement
      else startRingback();
      $('call-state').textContent = 'Ringing…';
      setStatus('Ringing…', 'warn');
    });
    s.on('accepted', onAnswered);
    s.on('confirmed', onAnswered);
    s.on('ended', e => endCall('Call ended', e));
    s.on('failed', e => endCall('Call failed', e));
    updateButtons();
  }

  function hookPeerConnection(pc) {
    pc.addEventListener('track', ev => {
      const audio = $('remote-audio');
      audio.srcObject = ev.streams[0] || new MediaStream([ev.track]);
      audio.play().catch(() => {});
    });
  }

  function onAnswered() {
    stopTone();
    stopAttention();
    $('incoming').hidden = true;
    if (!callStartedAt) {
      callStartedAt = Date.now();
      emitCallEvent('answered');
      timerId = setInterval(() => { $('timer').textContent = fmtDuration(Date.now() - callStartedAt); }, 1000);
    }
    $('call-state').textContent = 'In call';
    setStatus('In call', 'ok');
    updateButtons();
  }

  function endCall(label, e) {
    const r = e && e.message;
    const sip = r && r.status_code ? ` (${r.status_code}${r.reason_phrase ? ' ' + r.reason_phrase : ''})` : '';
    const cause = (e && e.cause) || '';
    log(`${label}: ${cause}${sip}`);
    emitCallEvent('ended', { cause, durationSec: callStartedAt ? Math.round((Date.now() - callStartedAt) / 1000) : 0 });
    if (cause === JsSIP.C.causes.USER_DENIED_MEDIA_ACCESS) {
      if (inIframe) {
        $('popup-text').textContent = 'The CRM frame blocked the microphone. Open the dialpad in its own window to make calls.';
        stopUa();
        show('view-popup');
        return;
      }
      alert('Microphone access is blocked. Allow the microphone for this site in the browser address bar, then try again.');
    }
    resetCall();
    $('call-state').textContent = cause && cause !== JsSIP.C.causes.BYE ? cause : 'Call ended';
    setTimeout(() => { if (!session) $('call-state').textContent = ''; }, 4000);
  }

  function resetCall() {
    stopTone();
    stopAttention();
    clearInterval(timerId);
    timerId = null;
    callStartedAt = 0;
    session = null;
    sessionDirection = null;
    muted = false;
    held = false;
    $('incoming').hidden = true;
    $('timer').textContent = '';
    $('remote-audio').srcObject = null;
    if (ua && ua.isRegistered() && creds) setStatus(readyText(creds), 'ok');
    updateButtons();
  }

  function updateButtons() {
    const inCall = !!session;
    const established = inCall && session.isEstablished();
    $('call').hidden = inCall;
    $('hangup').hidden = !inCall;
    $('call').disabled = !canCall();
    $('mute').disabled = !established;
    $('hold').disabled = !established;
    $('mute').textContent = muted ? 'Unmute' : 'Mute';
    $('hold').textContent = held ? 'Resume' : 'Hold';
    $('mute').classList.toggle('active', muted);
    $('hold').classList.toggle('active', held);
  }

  // ------------------------------------------------------------------ popup (when the CRM frame has no microphone)
  function micAllowedHere() {
    const fp = document.permissionsPolicy || document.featurePolicy;
    if (fp && typeof fp.allowsFeature === 'function') return fp.allowsFeature('microphone');
    return true; // unknown: try, and fall back to the popup if getUserMedia is denied
  }
  function openPopup() {
    const p = new URLSearchParams();
    const n = $('number') && $('number').value;
    if (n) p.set('number', n);
    if (activeAccount()) p.set('account', activeAccount());
    popupRef = window.open(`${location.origin}/?${p}`, POPUP_NAME, 'popup=yes,width=390,height=740');
    if (!popupRef) { alert('Your browser blocked the pop-up. Allow pop-ups for this CRM, then click again.'); return; }
    $('popup-text').textContent = 'The dialpad is open in a separate window. Click below to bring it to the front.';
    $('open-popup').textContent = 'Show dialpad window';
  }

  // ------------------------------------------------------------------ UI wiring
  function buildKeypad() {
    const keys = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
      ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']];
    keys.forEach(([k, sub]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${k}<small>${sub || '&nbsp;'}</small>`;
      if (k === '0') {
        // Long-press 0 types "+", like on a mobile phone.
        let timer = null, longPress = false;
        b.addEventListener('pointerdown', () => {
          longPress = false;
          timer = setTimeout(() => { longPress = true; if (!session) $('number').value += '+'; }, 600);
        });
        ['pointerup', 'pointerleave'].forEach(ev => b.addEventListener(ev, () => clearTimeout(timer)));
        b.addEventListener('click', () => { if (!longPress) pressKey('0'); longPress = false; });
      } else {
        b.addEventListener('click', () => pressKey(k));
      }
      $('pad').appendChild(b);
    });
  }
  function pressKey(k) {
    if (session && session.isEstablished()) {
      try {
        session.sendDTMF(k, { transportType: JsSIP.C.DTMF_TRANSPORT.RFC2833 });
        log('DTMF ' + k);
      } catch (e) { log('DTMF failed: ' + e.message); }
      return;
    }
    if (!session) $('number').value += k;
  }

  function wireUi() {
    $('login-form').addEventListener('submit', e => {
      e.preventDefault();
      unlockAudio();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      const c = {
        account: (urlAccount || $('login-account').value).trim().toLowerCase(),
        user: $('login-ext').value.trim(),
        pass: $('login-pass').value
      };
      if (!ACCOUNT_RE.test(c.account)) { showLogin('Account code must be 2–20 lowercase letters or digits.'); return; }
      if (!/^\d{3,6}$/.test(c.user)) { showLogin('Extension must be 3–6 digits.'); return; }
      saveCreds(c, $('login-remember').checked);
      connect(c);
    });
    $('signout').addEventListener('click', () => { stopUa(); clearCreds(); showLogin(); });
    $('call').addEventListener('click', placeCall);
    $('hangup').addEventListener('click', () => { if (session) session.terminate(); });
    $('answer').addEventListener('click', () => {
      if (!session) return;
      unlockAudio();
      session.answer({ mediaConstraints: { audio: true, video: false }, pcConfig: { iceServers: cfg.iceServers } });
    });
    $('decline').addEventListener('click', () => { if (session) session.terminate({ status_code: 486, reason_phrase: 'Busy Here' }); });
    $('mute').addEventListener('click', () => {
      if (!session) return;
      muted = !muted;
      muted ? session.mute({ audio: true }) : session.unmute({ audio: true });
      updateButtons();
    });
    $('hold').addEventListener('click', () => {
      if (!session) return;
      held = !held;
      held ? session.hold() : session.unhold();
      updateButtons();
    });
    $('backspace').addEventListener('click', () => { $('number').value = $('number').value.slice(0, -1); });
    $('number').addEventListener('keydown', e => { if (e.key === 'Enter') placeCall(); });
    $('number').addEventListener('input', () => setContact(''));
    $('takeover').addEventListener('click', async () => {
      await acquireLock(true);
      startChannel();
      start();
    });
    $('open-popup').addEventListener('click', () => {
      if (popupRef && !popupRef.closed) popupRef.focus(); else openPopup();
    });
    $('popout').addEventListener('click', () => {
      if (session && !confirm('This ends the current call. Continue?')) return;
      stopUa();
      openPopup();
      show('view-popup');
      setStatus('Running in separate window', '');
    });
    document.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('beforeunload', e => { if (session) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('message', e => {
      if (e.origin !== location.origin && !ZOHO_ORIGIN.test(e.origin)) return;
      const m = e.data;
      if (!m || typeof m !== 'object' || m.type !== 'centernex:dial' || !m.number) return;
      if (wrongAccount(m.account)) { log(`Refused dial request for account ${m.account}: signed in to ${activeAccount()}`); return; }
      requestDial(m.number, m.name, m.autocall !== false);
    });
  }

  function start() {
    const saved = loadCreds();
    if (saved && urlAccount && saved.account !== urlAccount) {
      // This link belongs to a different customer than the saved sign-in: ask for that customer's login.
      creds = null;
      showLogin(`You were signed in to account "${saved.account}". This link is for "${urlAccount}": sign in with your extension there.`);
    } else if (saved) connect(saved);
    else showLogin();
  }

  async function init() {
    buildKeypad();
    wireUi();
    updateButtons();

    const q = new URLSearchParams(location.search);
    if (q.get('number')) {
      requestDial(q.get('number'), q.get('name'), q.get('autocall') === '1');
      history.replaceState(null, '', location.pathname + (urlAccount ? `?account=${urlAccount}` : ''));
    }

    if (inIframe && !micAllowedHere()) {
      log('Microphone is not delegated to this frame; using a separate window');
      show('view-popup');
      setStatus('Click “Open dialpad window”', '');
      return;
    }
    if (!(await acquireLock(false))) {
      show('view-busy');
      setStatus('Inactive', '');
      return;
    }
    startChannel();
    start();
  }

  init();
})();
