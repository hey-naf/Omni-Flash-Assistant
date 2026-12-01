// OmniAI Assistant - Startup, globals, timers, keep-alive (split from content.js v4.20.5; loads as content/00-bootstrap.js).
'use strict';
  // ===== QWEN PROJECT FOLDER — LAND AT THE TOP =====
  // Qwen lands /p/{id} (a project folder = a list of chats) scrolled DOWN, so the
  // newest chats are off-screen and you have to scroll up every single time.
  // The previous attempt here called window.scrollTo({top:0}) — but Qwen's chat list
  // lives in its OWN overflow container, so the window scroll did nothing at all.
  // This version resets every scrollable container in the content area.
  //
  // Two safety rules, because this runs unattended:
  //   1. Bounded — a fixed number of attempts, then it stops for good.
  //   2. Yields to the user — the first wheel / touch / key press cancels it, so it
  //      can never yank the page back while you are reading or scrolling.
  function isQwenProjectFolder() {
    return location.hostname.includes('qwen.ai') && /^\/p\/[^/]+\/?$/.test(location.pathname);
  }

  // A project folder has no conversation — /c/{id} and /p/{pid}/c/{cid} are chats.
  function isQwenConversationPage() {
    const p = location.pathname;
    return /^\/c\/[^/]+/.test(p) || /^\/p\/[^/]+\/c\/[^/]+/.test(p);
  }

  function scrollQwenProjectListToTop() {
    try { window.scrollTo(0, 0); } catch (e) {}
    let nodes;
    try { nodes = document.querySelectorAll('div, main, section, ul, ol'); } catch (e) { return; }
    for (const el of nodes) {
      if (el.scrollTop <= 0) continue;
      if (el.scrollHeight <= el.clientHeight + 20) continue;
      // Never touch the sidebar, code blocks, or anything inside them
      if (el.closest('[class*="sidebar"], [class*="sidepanel"], pre, code, [class*="code-block"]')) continue;
      let style;
      try { style = window.getComputedStyle(el); } catch (e) { continue; }
      if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;
      try { el.scrollTop = 0; } catch (e) {}
    }
  }

  function initQwenProjectScrollReset() {
    if (!isQwenProjectFolder()) return;

    let cancelled = false;
    const cancel = () => { cancelled = true; };
    for (const evt of ['wheel', 'touchstart', 'keydown']) {
      window.addEventListener(evt, cancel, { once: true, passive: true, capture: true });
    }

    let attempts = 0;
    const tick = () => {
      if (cancelled || !isQwenProjectFolder()) return;
      scrollQwenProjectListToTop();
      // ~10s of cover: enough for SPA hydration + late list render
      if (++attempts < 20) setTimeout(tick, 500);
    };

    if (document.readyState === 'complete') setTimeout(tick, 300);
    else window.addEventListener('load', () => setTimeout(tick, 300), { once: true });
  }

  initQwenProjectScrollReset();

  // Inject clipboard interceptor immediately (runs at document_start)
  function injectInterceptor() {
    try {
      if (document.getElementById('omniai-interceptor-script')) return;
      const target = document.head || document.documentElement || document.body;
      if (!target) return;
      const interceptor = document.createElement('script');
      interceptor.id = 'omniai-interceptor-script';
      interceptor.src = chrome.runtime.getURL('interceptor.js');
      target.appendChild(interceptor);
    } catch(e) {
      console.warn("OmniAI: Clipboard interceptor inject failed", e);
    }
  }
  injectInterceptor();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectInterceptor);
  }

  // ===== CONFIGURATION & GLOBALS =====
  let running = false;
  let cursor = 0;
  let queue = [];
  let quietTimeSec = 1;
  let gapTimeSec = 1;

  // Qwen error-bubble recovery (see watchQwenReplyWindow)
  let qwenErrorCooldownSec = 15;   // how long to sit still before re-sending a failed prompt
  let qwenErrorMaxRetries = 3;     // re-sends allowed for ONE prompt before giving up on it
  let consecutiveQwenFailures = 0; // circuit breaker: prompts in a row that all failed
  
  let tabId = null;
  let qwenCounterObserver = null;
  let themeObserver = null;
  
  const OLD_FAVICON_URL = chrome.runtime.getURL("icons/Qwen_logo.svg");
  const OLD_LOGO_SVG_CONTENT = `
  <path d="M174.82 108.75L155.38 75L165.64 57.75C166.46 56.31 166.46 54.53 165.64 53.09L155.38 35.84C154.86 34.91 153.87 34.33 152.78 34.33H114.88L106.14 19.03C105.62 18.1 104.63 17.52 103.54 17.52H83.3C82.21 17.52 81.22 18.1 80.7 19.03L61.26 52.77H41.02C39.93 52.77 38.94 53.35 38.42 54.28L28.16 71.53C27.34 72.97 27.34 74.75 28.16 76.19L45.52 107.5L36.78 122.8C35.96 124.24 35.96 126.02 36.78 127.46L47.04 144.71C47.56 145.64 48.55 146.22 49.64 146.22H87.54L96.28 161.52C96.8 162.45 97.79 163.03 98.88 163.03H119.12C120.21 163.03 121.2 162.45 121.72 161.52L141.16 127.78H158.52C159.61 127.78 160.6 127.2 161.12 126.27L171.38 109.02C172.2 107.58 172.2 105.8 171.38 104.36L174.82 108.75Z" fill="url(#paint0_radial_classic)"/>
  <path d="M119.12 163.03H98.88L87.54 144.71H49.64L61.26 126.39H80.7L38.42 55.29H61.26L83.3 19.03L93.56 37.35L83.3 55.29H161.58L151.32 72.54L170.76 106.28H151.32L141.16 88.34L101.18 163.03H119.12Z" fill="white"/>
  <path d="M127.86 79.83H76.14L101.18 122.11L127.86 79.83Z" fill="url(#paint1_radial_classic)"/>
  <defs>
    <radialGradient id="paint0_radial_classic" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(100 100) rotate(90) scale(100)">
      <stop stop-color="#665CEE"/>
      <stop offset="1" stop-color="#332E91"/>
    </radialGradient>
    <radialGradient id="paint1_radial_classic" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(100 100) rotate(90) scale(100)">
      <stop stop-color="#665CEE"/>
      <stop offset="1" stop-color="#332E91"/>
    </radialGradient>
  </defs>
  `;
  
  const host = window.location.hostname;
  const isOnQwen = host.includes('qwen.ai');
  const isOnDeepSeek = host.includes('deepseek.com');
  const isOnClaude = host.includes('claude.ai');
  const isOnChatGPT = host.includes('chatgpt.com');
  const isOnGemini = host.includes('gemini.google.com');
  
  const siteType = isOnQwen ? 'qwen' : isOnDeepSeek ? 'deepseek' : isOnClaude ? 'claude' : isOnChatGPT ? 'chatgpt' : isOnGemini ? 'gemini' : 'unknown';

  if (isOnQwen) {
    try {
      document.documentElement.classList.add('omniai-classic-theme-active');
    } catch(e) {}
  }

  // State settings synced from storage
  let qwenCounterEnabled = true;
  let draftSaverEnabled = true;
  let draftIgnoredKeywords = "Ready?, veo, ok, hi, hello";
  let qwenThemeEnabled = true;
  let qwenTabTitleEnabled = true;
  let autoSendEnabled = false;
  let scrollBottomEnabled = true;
  let claudeEnterDisable = true;
  let currentTextarea = null;
  let ctrlEnterRegistered = false;

  const stylesheetCache = new Map(); // url -> raw css text
  let qwenCustomColors = [];

  // Qwen Tab Title State — resolved once per route, then HELD.
  // The hold is done in interceptor.js (MAIN world) by making the page's own
  // document.title writes a no-op — see the OMNIAI_TITLE_LOCK message below.
  // NO DOM observers and NO per-second re-asserts: that machinery caused the
  // 4.7.0 tab-title flip-flop and the 4.8.0 scroll flicker. Both stay gone.
  const qwenTitleCache = new Map();   // pageKey -> title
  const QWEN_TITLE_TTL_MS = 12 * 60 * 60 * 1000; // 12h — renames must not stick forever
  let qwenTitleLockedValue = null;    // title we own right now
  let qwenTitleLockedKey = null;      // route the lock belongs to

  // ===== BACKGROUND STREAM & NETWORK TRACKING =====
  let isNetworkStreaming = false;
  let lastNetworkStreamEnd = 0;
  let lastFileUploadCompleteTime = 0;
  let aiGeneratingStartTime = 0;

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.type === 'OMNIAI_AI_STREAM_STATE') {
      isNetworkStreaming = !!event.data.isGenerating;
      if (!isNetworkStreaming) {
        lastNetworkStreamEnd = Date.now();
      }
    } else if (event.data.type === 'OMNIAI_FILE_UPLOAD_COMPLETE') {
      lastFileUploadCompleteTime = Date.now();
    }
  });

  // ===== WEB WORKER TIMER (Throttle-Immune) =====
  // Web Workers run on a separate thread and their timers are NOT throttled
  // when the parent tab/window is unfocused or occluded by another window.
  // This is critical for multi-profile setups where each profile's window
  // may lose focus but queue execution must continue uninterrupted.
  let _timerWorker = null;
  const _timerCallbacks = new Map();
  let _timerId = 0;

  function _createBlobWorker() {
    try {
      const code = `self.onmessage=function(e){const{id,delay}=e.data;setTimeout(()=>self.postMessage({id}),delay);};`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const worker = new Worker(URL.createObjectURL(blob));
      worker.onmessage = (e) => {
        const cb = _timerCallbacks.get(e.data.id);
        if (cb) { _timerCallbacks.delete(e.data.id); cb(); }
      };
      return worker;
    } catch(e) {
      return null;
    }
  }

  function _initTimerWorker() {
    try {
      _timerWorker = new Worker(chrome.runtime.getURL('timer-worker.js'));
      _timerWorker.onmessage = (e) => {
        const cb = _timerCallbacks.get(e.data.id);
        if (cb) { _timerCallbacks.delete(e.data.id); cb(); }
      };
      _timerWorker.onerror = () => {
        try { _timerCallbacks.forEach(cb => cb()); } catch(e) {}
        _timerCallbacks.clear();
        _timerWorker = _createBlobWorker();
      };
    } catch(e) {
      _timerWorker = _createBlobWorker();
    }
  }

  function workerTimeout(ms) {
    if (!_timerWorker) _initTimerWorker();
    if (!_timerWorker) return new Promise(r => setTimeout(r, ms)); // Fallback
    return new Promise(resolve => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      const id = _timerId++;
      _timerCallbacks.set(id, finish);
      // Watchdog: guarantees the wait resolves even if the worker message is
      // lost (worker killed, extension reloaded), so the loop can never hang.
      setTimeout(finish, ms + 2500);
      try {
        _timerWorker.postMessage({ id, delay: ms });
      } catch (e) {
        finish();
      }
    });
  }

  // ===== BACKGROUND RELIABILITY KEEP-ALIVE =====
  // When the Chrome window loses focus (another app, another profile's window,
  // minimized), the tab becomes a "hidden" page: Chrome throttles ALL timers —
  // including Web Worker timers — to 1/sec, then to 1/min after 5 minutes, and
  // Memory Saver may freeze or discard the tab entirely. Pages that are
  // actively producing real (non-silent) audio are exempt from every throttling
  // stage and are never frozen/discarded, so while automation runs we emit an
  // inaudible tone through an oscillator with near-zero gain.
  let _keepAliveCtx = null;
  let _keepAliveNodes = null;
  let _keepAliveActive = false;

  const _kaTryResume = () => {
    if (_keepAliveCtx && _keepAliveCtx.state === 'suspended') {
      _keepAliveCtx.resume().catch(() => {});
    }
  };
  document.addEventListener('pointerdown', _kaTryResume, true);
  document.addEventListener('keydown', _kaTryResume, true);

  function startKeepAliveAudio() {
    try {
      if (!_keepAliveCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        _keepAliveCtx = new AC();
      }
      const ctx = _keepAliveCtx;

      const retryResume = () => {
        if (!_keepAliveActive || !ctx || ctx.state === 'closed') return;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        workerTimeout(2000).then(retryResume).catch(() => {});
      };
      retryResume();

      if (!_keepAliveNodes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 90;
        gain.gain.value = 0.0008; // Real non-silent signal, below perception
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        _keepAliveNodes = { osc, gain };
      }
    } catch (e) {}
  }

  function stopKeepAliveAudio() {
    try {
      if (_keepAliveNodes) {
        try { _keepAliveNodes.gain.gain.value = 0; } catch (e) {}
        try { _keepAliveNodes.osc.stop(); } catch (e) {}
        _keepAliveNodes = null;
      }
      if (_keepAliveCtx) {
        const ctx = _keepAliveCtx;
        _keepAliveCtx = null;
        ctx.close().catch(() => {});
      }
    } catch (e) {}
  }

  function syncKeepAliveState() {
    const want = running || autoSendEnabled;
    if (want && !_keepAliveActive) {
      _keepAliveActive = true;
      startKeepAliveAudio();
    } else if (!want && _keepAliveActive) {
      _keepAliveActive = false;
      stopKeepAliveAudio();
    }
  }

