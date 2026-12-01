// OmniAI Assistant - Content Script
(function() {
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

  // ===== PLATFORM SELECTORS =====
  const SELECTORS = {
    qwen: {
      textarea: "textarea.message-input-textarea, textarea[placeholder*='message']",
      sendButton: "button.send-button, .chat-prompt-send-button button, .message-input-right-button-send button, button[aria-label*='Send' i], button[aria-label*='发送' i]",
      msgContainer: ".qwen-chat-message-assistant, .chat-response-message, .qwen-chat-message",
      thinking: ".qwen-chat-thinking-tool-status-card-wraper, .qwen-chat-tool-status-card",
      answerMarkdown: ".response-message-content.phase-answer .custom-qwen-markdown, .response-message-content.phase-answer .qwen-markdown, .custom-qwen-markdown, .qwen-markdown, .response-message-content"
    },
    deepseek: {
      textarea: "textarea.ds-scroll-area",
      sendButton: "div.ds-button--primary[role='button'], button.ds-button--primary, [aria-label*='Send' i]",
      msgContainer: "div[class*='message-']", // Match message containers
      thinking: ".ds-block-thinking, .thinking-container",
      answerMarkdown: ".ds-markdown"
    },
    claude: {
      textarea: "div[contenteditable='true'][aria-label='Write your prompt to Claude'], div[contenteditable='true'][aria-label*='prompt' i], [data-testid='chat-input']",
      sendButton: "button[aria-label*='Send' i], button[data-testid='send-button'], button[data-testid='chat-input-send-button'], button[title*='Send' i]",
      // One element per chat turn. Claude virtualizes history (only ~3
      // div[role=article] in DOM), so DOM copy can never see the full chat.
      // performLazyCopy tries the conversation API first and only falls
      // back to this selector.
      msgContainer: "div[role='article']",
      thinking: ".claude-thinking-block, [class*='thinking']",
      answerMarkdown: ".font-claude-message .markdown, div.contents, .markdown"
    },
    gemini: {
      textarea: ".ql-editor.textarea.new-input-ui[role='textbox'], div[aria-label*='Enter a prompt' i], div[role='textbox']",
      sendButton: "button[aria-label*='Send' i], button[data-testid='send-button'], .send-button-container button, button.send-button",
      msgContainer: ".message-content, model-response, .model-response",
      thinking: "",
      answerMarkdown: ".message-content"
    },
    chatgpt: {
      // Measured 14 Oct 2026: the composer lost its id. It is now a bare
      // div.ProseMirror (contenteditable, no #prompt-textarea). Keep the old
      // selectors as fallback for older builds.
      textarea: "div.ProseMirror[contenteditable='true'], div.ProseMirror, div[contenteditable='true'][role='textbox'], div.ProseMirror#prompt-textarea[contenteditable='true'], #prompt-textarea",
      sendButton: "button[aria-label*='Send' i], [data-testid='send-button'], button[data-testid='fruitjuice-send-button']",
      msgContainer: "article[data-testid^='conversation-turn']",
      thinking: "",
      answerMarkdown: ".markdown"
    }
  };

  const sel = SELECTORS[siteType] || {};

  // ===== TEXT NORMALIZATION =====
  function normalizeText(t) {
    return (t || "")
      .replace(/\u00A0/g, " ")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/[\t]+\n/g, "\n")
      .replace(/\n{4,}/g, "\n\n\n")
      .trim();
  }

  // ===== SHADOW DOM AWARE DOM QUERY =====
  // Fixed: dedupe via Set. The old walk called querySelectorAll at every
  // ancestor, so one match was returned N times (depth N). That inflated
  // Claude "All" to 132 entries and made Count 10 span only 2 real replies.
  function deepQueryAll(selector, root = document) {
    const seen = new Set();
    const out = [];
    const walk = (node) => {
      if (!node) return;
      try {
        if (node.querySelectorAll) {
          const found = node.querySelectorAll(selector);
          for (const el of found) {
            if (!seen.has(el)) { seen.add(el); out.push(el); }
          }
        }
      } catch (e) {}
      const kids = node.children ? [...node.children] : [];
      for (const k of kids) walk(k);
      if (node.shadowRoot) walk(node.shadowRoot);
    };
    walk(root);
    return out;
  }

  // ===== FIND INPUT TEXTAREA / EDITABLE =====
  function findTextarea() {
    if (!sel.textarea) return null;
    const candidates = deepQueryAll(sel.textarea).filter(el => {
      try {
        const inShadow = el.getRootNode() instanceof ShadowRoot;
        if (!inShadow && el.offsetParent === null) return false;
        const r = el.getBoundingClientRect();
        return r.width > 20 && r.height > 10;
      } catch (e) { return false; }
    });
    return candidates[0] || null;
  }

  // ===== FIND SUBMIT/SEND BUTTON =====
  function findSendButton() {
    let b = null;
    if (sel.sendButton) {
      const candidates = deepQueryAll(sel.sendButton).filter(el => {
        try {
          if (el.offsetParent === null) return false;
          const r = el.getBoundingClientRect();
          return r.width > 10 && r.height > 10;
        } catch (e) { return false; }
      });
      if (candidates[0]) return candidates[0];
    }
    
    // Fallback: search for submit attributes
    b = deepQueryAll('button[type="submit"]').find(x => x.offsetParent !== null);
    if (!b) {
      b = deepQueryAll('button, div[role="button"]').find(el => {
        const name = (el.className || "").toString().toLowerCase();
        const aria = (el.getAttribute("aria-label") || "").toLowerCase();
        return (name.includes("send") || name.includes("submit") || aria.includes("send") || aria.includes("submit")) && el.offsetParent !== null;
      });
    }

    // Dynamic UI Fallback (especially for Qwen's new purple button layout)
    if (!b) {
      const ta = findTextarea();
      if (ta) {
        // Look within the textarea's parent tree for a clickable icon
        const wrapper = ta.closest('div[class*="container"], div[class*="wrap"], form') || ta.parentElement.parentElement;
        if (wrapper) {
          const clickables = deepQueryAll('button, [role="button"], [style*="cursor: pointer"]', wrapper).filter(el => el.offsetParent !== null);
          // Reverse search because send button is usually the last one on the right
          for (let i = clickables.length - 1; i >= 0; i--) {
            const btn = clickables[i];
            const html = btn.innerHTML.toLowerCase();
            const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
            if (html.includes('send') || html.includes('arrow') || html.includes('up') || html.includes('submit') || aria.includes('send')) {
              b = btn;
              break;
            }
          }
          if (!b && clickables.length > 0) {
            b = clickables[clickables.length - 1]; // Fallback to rightmost clickable item
          }
        }
      }
    }

    return b;
  }

  // ===== CHECK IF AI IS ACTIVELY RESPONDING / GENERATING =====
  function isButtonDisabled(btn, ta) {
    return isAIGenerating(btn, ta);
  }

  function isAIGenerating(btn, ta) {
    const isHiddenTab = document.hidden || document.visibilityState === 'hidden';

    // 1. Qwen Active Generation Check
    if (isOnQwen) {
      // Check for stop button anywhere in prompt area
      const stopBtn = document.querySelector('button[aria-label*="Stop" i], button[aria-label*="停止"], [class*="stop-button"], [class*="stopButton"], .qwen-icon-stop');
      if (stopBtn) {
        if (!aiGeneratingStartTime) aiGeneratingStartTime = Date.now();
        return true;
      }

      const currentBtn = btn || findSendButton();
      if (currentBtn) {
        const ariaLabel = (currentBtn.getAttribute('aria-label') || "").toLowerCase();
        if (ariaLabel.includes('stop') || ariaLabel.includes('停止')) {
          if (!aiGeneratingStartTime) aiGeneratingStartTime = Date.now();
          return true;
        }
      }

      // Check active streaming DOM markers
      const streaming = document.querySelector('.streaming, .is-generating, [data-is-streaming="true"], .chat-message-streaming, .typing-cursor');
      if (streaming) {
        if (!aiGeneratingStartTime) aiGeneratingStartTime = Date.now();
        return true;
      }

      // In hidden tabs only: respect verified active network stream as secondary indicator
      if (isHiddenTab && isNetworkStreaming) {
        if (!aiGeneratingStartTime) aiGeneratingStartTime = Date.now();
        if (Date.now() - aiGeneratingStartTime > 60000) { // 60s failsafe
          isNetworkStreaming = false;
          aiGeneratingStartTime = 0;
          return false;
        }
        return true;
      }

      aiGeneratingStartTime = 0;
      return false;
    }

    // 2. DeepSeek Active Generation Check
    if (siteType === 'deepseek') {
      const stopBtn = document.querySelector('.ds-icon--stop, [class*="stop"]');
      if (stopBtn) return true;

      const thinkingEls = document.querySelectorAll('[style*="animation-play-state"]');
      for (const el of thinkingEls) {
        if (el.textContent.includes('Thinking')) return true;
      }

      const responses = document.querySelectorAll('.ds-assistant-message-main-content');
      if (responses.length > 0) {
        const lastResponse = responses[responses.length - 1];
        let foundToolbar = false;
        let searchParent = lastResponse.parentElement;
        for (let level = 0; level < 3 && searchParent; level++) {
          if (searchParent.querySelector('.ds-button--iconLabelTertiary')) {
            foundToolbar = true;
            break;
          }
          searchParent = searchParent.parentElement;
        }
        if (!foundToolbar) return true;
      }
      return false;
    }

    // 3. Claude Active Generation Check
    if (siteType === 'claude') {
      const generating = document.querySelector('.is-generating, [data-is-streaming="true"]');
      if (generating) return true;
      
      const currentBtn = btn || findSendButton();
      if (currentBtn && (currentBtn.disabled || currentBtn.getAttribute('aria-disabled') === 'true')) {
        const isInputOrTextarea = ta && (ta.tagName === "TEXTAREA" || ta.tagName === "INPUT");
        const textVal = ta ? (isInputOrTextarea ? (ta.value || "") : (ta.textContent || ta.innerText || "")) : "";
        if (textVal.trim().length === 0) return true;
      }
      return false;
    }

    // 4. ChatGPT Active Generation Check
    if (siteType === 'chatgpt') {
      const stopBtn = document.querySelector('button[aria-label="Stop generating"], .result-streaming, [data-testid="stop-button"]');
      if (stopBtn) return true;
      return false;
    }

    // 5. Gemini Active Generation Check
    if (siteType === 'gemini') {
      const stopBtn = document.querySelector('mat-icon[fonticon="stop"], button[aria-label="Stop response"]');
      if (stopBtn) return true;
      return false;
    }

    aiGeneratingStartTime = 0;
    return false;
  }

  // ===== TRIGGER ENTER KEY EVENT =====
  function triggerEnter(el) {
    if (!el) return;
    try {
      el.focus();
      const eventInit = {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        charCode: 13,
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window
      };
      el.dispatchEvent(new KeyboardEvent('keydown', eventInit));
      el.dispatchEvent(new KeyboardEvent('keypress', eventInit));
      el.dispatchEvent(new KeyboardEvent('keyup', eventInit));
    } catch(e) {
      console.error("OmniAI Assistant enter trigger error:", e);
    }
  }

  // ===== TRIGGER NATIVE CLICK EVENT =====
  function triggerClick(el) {
    if (!el) return;
    try {
      el.focus();
      const pointerOpts = { bubbles: true, cancelable: true, composed: true, view: window, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      const mouseOpts = { bubbles: true, cancelable: true, composed: true, view: window, buttons: 1 };
      try { el.dispatchEvent(new PointerEvent('pointerdown', pointerOpts)); } catch(e) {}
      el.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
      try { el.dispatchEvent(new PointerEvent('pointerup', pointerOpts)); } catch(e) {}
      el.dispatchEvent(new MouseEvent('mouseup', mouseOpts));
      el.dispatchEvent(new MouseEvent('click', mouseOpts));
      if (typeof el.click === 'function') {
        el.click();
      }
    } catch(e) {
      console.error("OmniAI Assistant click trigger error:", e);
      try { if (typeof el.click === 'function') el.click(); } catch(err) {}
    }
  }

  // ===== NATIVE REACT/VUE TEXT SETTER (HEADLESS-READY) =====
  function setNativeValue(el, value) {
    if (!el) return false;
    try {
      try { el.focus(); } catch(e) {}
      
      // For contenteditable (like Claude — uses ProseMirror/tiptap)
      if (el.getAttribute('contenteditable') === 'true' || el.classList.contains('ProseMirror')) {
        let success = false;
        try {
          const range = document.createRange();
          range.selectNodeContents(el);
          const sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
          success = document.execCommand('insertText', false, value);
        } catch(e) {}
        
        if (!success || el.textContent !== value) {
          el.textContent = value;
          el.innerText = value;
        }
        
        try {
          el.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, composed: true, inputType: "insertText", data: value }));
        } catch(e) {}
        el.dispatchEvent(new Event("input", { bubbles: true, cancelable: true, composed: true }));
        el.dispatchEvent(new Event("change", { bubbles: true, cancelable: true, composed: true }));
        return true;
      }

      // For standard React/Vue textareas & inputs (Qwen, DeepSeek, ChatGPT)
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;

      // Reset React internal _valueTracker
      if (el._valueTracker) {
        try { el._valueTracker.setValue(''); } catch(e) {}
      }

      if (nativeSetter) {
        nativeSetter.call(el, value);
      } else {
        el.value = value;
      }
      
      // Dispatch input & change events for React 16/17/18+
      try {
        el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, composed: true, inputType: 'insertText', data: value }));
      } catch(e) {}
      el.dispatchEvent(new Event("input", { bubbles: true, cancelable: true, composed: true }));
      el.dispatchEvent(new Event("change", { bubbles: true, cancelable: true, composed: true }));
      
      return true;
    } catch (e) {
      console.error("OmniAI Assistant value setter error:", e);
      try {
        el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      } catch (err) {}
      return true;
    }
  }

  // ===== GET CHAT ID FROM PATHNAME =====
  function getChatId() {
    try {
      const path = window.location.pathname;
      const segments = path.split('/').filter(Boolean);
      if (segments.length === 0) return tabId ? `default_${tabId}` : 'default';

      const reserved = new Set([
        'new', 'chat', 'chats', 'c', 'p', 's', 'g', 'app', 'gem',
        'project', 'projects', 'coder', 'community', 'library', 'search',
        'canvas', 'explore', 'admin', 'settings', 'auth', 'login'
      ]);

      for (let i = segments.length - 1; i >= 0; i--) {
        const seg = segments[i].trim();
        if (seg && !reserved.has(seg.toLowerCase())) {
          const prev = (i > 0 ? segments[i - 1] : '').toLowerCase();
          if (prev === 'p' || prev === 'project') {
            return `p_${seg}`;
          }
          return seg;
        }
      }

      return tabId ? `default_${tabId}` : 'default';
    } catch(e) {
      return tabId ? `default_${tabId}` : 'default';
    }
  }

  // ===== DRAFT SAVER SYSTEM =====
  const MAX_DRAFTS = 30;
  let isSendingDraftSuppression = false;
  let draftSuppressionTimer = null;

  function isIgnoredDraftKeyword(text) {
    if (!text || typeof text !== 'string') return false;
    const cleanText = text.trim().toLowerCase();
    if (!cleanText) return false;

    const keywords = (draftIgnoredKeywords || "")
      .split(/[,;\n]+/)
      .map(k => k.trim().toLowerCase())
      .filter(Boolean);

    return keywords.includes(cleanText);
  }

  function suppressDraftSaving(durationMs = 3000) {
    isSendingDraftSuppression = true;
    if (draftSuppressionTimer) clearTimeout(draftSuppressionTimer);
    draftSuppressionTimer = setTimeout(() => {
      isSendingDraftSuppression = false;
    }, durationMs);
  }

  async function pruneDrafts() {
    try {
      const all = await chrome.storage.local.get(null);
      const draftKeys = Object.keys(all).filter(k => /^(qwen|deepseek|claude|chatgpt|gemini)Draft_/.test(k));
      
      const keysToRemove = [];
      const validKeys = [];
      for (const k of draftKeys) {
        const raw = all[k];
        const val = (typeof raw === 'string' ? raw : (raw?.text || '')).trim();
        if (!val || isIgnoredDraftKeyword(val)) {
          keysToRemove.push(k);
        } else {
          validKeys.push(k);
        }
      }

      if (validKeys.length > MAX_DRAFTS) {
        const excess = validKeys.slice(0, validKeys.length - MAX_DRAFTS);
        keysToRemove.push(...excess);
      }

      if (keysToRemove.length > 0) {
        await chrome.storage.local.remove(keysToRemove);
      }
    } catch(e) {}
  }

  async function saveDraft(text) {
    if (!draftSaverEnabled || isSendingDraftSuppression) return;
    try {
      const chatId = getChatId();
      const key = `${siteType}Draft_${chatId}`;
      const trimmed = (text || "").trim();
      if (!trimmed || isIgnoredDraftKeyword(trimmed)) {
        await chrome.storage.local.remove(key);
      } else {
        await chrome.storage.local.set({ [key]: text });
        if (chatId !== 'default' && !chatId.startsWith('default_')) {
          const keysToClean = [`${siteType}Draft_default`];
          if (tabId) keysToClean.push(`${siteType}Draft_default_${tabId}`);
          await chrome.storage.local.remove(keysToClean);
        }
        pruneDrafts();
      }
    } catch(e) {}
  }

  async function restoreDraft(textarea) {
    if (!draftSaverEnabled || !textarea || isSendingDraftSuppression) return;
    try {
      const chatId = getChatId();
      const key = `${siteType}Draft_${chatId}`;
      const defaultKey = `${siteType}Draft_default`;
      const tabDefaultKey = tabId ? `${siteType}Draft_default_${tabId}` : null;
      
      const queryKeys = [key, defaultKey];
      if (tabDefaultKey) queryKeys.push(tabDefaultKey);
      const result = await chrome.storage.local.get(queryKeys);
      
      const val = (typeof result[key] === 'string' ? result[key] : (result[key]?.text || ''))
               || (tabDefaultKey && (typeof result[tabDefaultKey] === 'string' ? result[tabDefaultKey] : (result[tabDefaultKey]?.text || '')))
               || (typeof result[defaultKey] === 'string' ? result[defaultKey] : (result[defaultKey]?.text || ''));

      if (val && (textarea.value || textarea.textContent || "").trim() === "") {
        setNativeValue(textarea, val);
        console.log("OmniAI Assistant: Restored draft for chat session:", chatId);
      }
    } catch(e) {}
  }

  async function clearDraft(targetId) {
    try {
      const chatId = targetId || getChatId();
      const keysToRemove = [
        `${siteType}Draft_${chatId}`,
        `${siteType}Draft_default`,
        tabId ? `${siteType}Draft_default_${tabId}` : null
      ].filter(Boolean);

      await chrome.storage.local.remove(keysToRemove);
      console.log("OmniAI Assistant: Cleared draft for chat session:", chatId, keysToRemove);
    } catch(e) {}
  }

  function handleSendAction(source = 'send') {
    const currentId = getChatId();
    console.log(`OmniAI Assistant: Send action detected (${source}), clearing draft for session:`, currentId);
    suppressDraftSaving(3000);
    clearDraft(currentId);

    // Run interval cleanups to handle asynchronous SPA chat ID updates / pushState URL transitions
    setTimeout(() => {
      const newId = getChatId();
      clearDraft(newId);
      if (newId !== currentId) {
        clearDraft(currentId);
      }
    }, 300);

    setTimeout(() => {
      const newId = getChatId();
      clearDraft(newId);
    }, 1200);

    setTimeout(() => {
      const newId = getChatId();
      clearDraft(newId);
    }, 2500);
  }

  function getElementText(el) {
    if (!el) return "";
    if (typeof el.value === 'string' && el.value.length > 0) {
      return el.value;
    }
    if (el.innerText && el.innerText.trim().length > 0) {
      return el.innerText;
    }
    if (el.textContent && el.textContent.trim().length > 0) {
      return el.textContent;
    }
    return el.value || "";
  }

  function initDraftSaver(textarea) {
    if (!textarea) return;
    
    const updateDraft = () => {
      if (isSendingDraftSuppression) return;
      const text = getElementText(textarea);
      saveDraft(text);
    };

    // Save draft on input, keyup, and change
    textarea.addEventListener('input', updateDraft);
    textarea.addEventListener('keyup', updateDraft);
    textarea.addEventListener('change', updateDraft);

    // On paste, delay slightly so rich text editors (ProseMirror/React/Vue) finish DOM updates
    textarea.addEventListener('paste', () => {
      setTimeout(updateDraft, 50);
      setTimeout(updateDraft, 200);
      setTimeout(updateDraft, 500);
    });
  }

  let globalSendListenersRegistered = false;
  function setupGlobalSendDraftHandlers() {
    if (globalSendListenersRegistered) return;
    globalSendListenersRegistered = true;

    // 1. Keyboard Send Listener (Capture Phase)
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const ta = findTextarea();
      if (!ta || (!ta.contains(e.target) && ta !== e.target)) return;

      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (claudeEnterDisable) {
        // When claudeEnterDisable is true: Ctrl+Enter sends! Plain Enter is newline.
        if (isCtrlOrMeta) {
          handleSendAction('ctrl_enter_send');
        }
      } else {
        // Normal mode: Plain Enter sends (without Shift), or Ctrl+Enter sends
        if (!e.shiftKey) {
          handleSendAction('enter_send');
        }
      }
    }, true);

    // 2. Delegated Click Listener for Send Buttons (Capture Phase)
    document.addEventListener('click', (e) => {
      const target = e.target;
      if (!target) return;

      const isSendButtonElement = () => {
        const sendBtnSelector = SELECTORS[siteType]?.sendButton;
        if (sendBtnSelector && (target.closest(sendBtnSelector) || (target.matches && target.matches(sendBtnSelector)))) {
          return true;
        }
        const btn = target.closest('button, [role="button"], div.ds-button--primary');
        if (btn) {
          const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
          const testId = (btn.getAttribute('data-testid') || '').toLowerCase();
          const title = (btn.getAttribute('title') || '').toLowerCase();
          const cls = (btn.className || '').toString().toLowerCase();
          const type = (btn.getAttribute('type') || '').toLowerCase();
          if (type === 'submit') return true;
          if (aria.includes('send') || aria.includes('submit') || aria.includes('发送') ||
              testId.includes('send') || testId.includes('submit') ||
              title.includes('send') || title.includes('submit') ||
              cls.includes('send-button') || cls.includes('chat-prompt-send-button')) {
            return true;
          }
        }
        const activeBtn = findSendButton();
        if (activeBtn && (activeBtn === target || activeBtn.contains(target))) {
          return true;
        }
        return false;
      };

      if (isSendButtonElement()) {
        handleSendAction('send_button_click');
      }
    }, true);

    // 3. Form Submit Listener (Capture Phase)
    document.addEventListener('submit', () => {
      handleSendAction('form_submit');
    }, true);
  }

  // ===== LAZYCOPY EXPORT TOOL =====
  function trimChapterHeaderSmart(text) {
    const lines = (text || "").split("\n");
    const firstNonEmptyIndex = lines.findIndex(l => (l || "").trim() !== "");
    if (firstNonEmptyIndex < 0) return { text: "", trimmed: false };
    
    const first = (lines[firstNonEmptyIndex] || "").trim();
    if (!/^chapter\b/i.test(first)) {
      return { text: normalizeText(lines.join("\n")), trimmed: false };
    }
    
    // Chapter Title inline Title "Chapter 1: Title"
    if (/:\s*\S+/.test(first)) {
      const kept = lines.slice(0, firstNonEmptyIndex).concat(lines.slice(firstNonEmptyIndex + 1));
      return { text: normalizeText(kept.join("\n")), trimmed: true };
    }
    
    // Two-line header: "Chapter 1" then "Title"
    const nonEmptyIdxs = [];
    for (let i = 0; i < lines.length; i++) {
      if ((lines[i] || "").trim() !== "") nonEmptyIdxs.push(i);
    }
    
    if (nonEmptyIdxs.length >= 2) {
      const titleIdx = nonEmptyIdxs[1];
      const titleLine = (lines[titleIdx] || "").trim();
      const isShort = titleLine.length <= 120;
      const looksNotBody = !/[.!?]\s*$/.test(titleLine);
      
      if (isShort && looksNotBody) {
        const kept = lines.filter((_, i) => i !== firstNonEmptyIndex && i !== titleIdx);
        return { text: normalizeText(kept.join("\n")), trimmed: true };
      }
    }
    
    const kept = lines.slice(0, firstNonEmptyIndex).concat(lines.slice(firstNonEmptyIndex + 1));
    return { text: normalizeText(kept.join("\n")), trimmed: true };
  }

  // HTML-to-Markdown Fallback Formatter (preserves code blocks, backticks, headings, paragraphs, and formatting)
  function convertElementToMarkdown(element) {
    if (!element) return "";
    try {
      const clone = element.cloneNode(true);

      // Remove thinking blocks, action control toolbars, copy buttons, status cards
      clone.querySelectorAll(
        '.qwen-chat-thinking-tool-status-card-wraper, .qwen-chat-tool-status-card, .thinking-container, ' +
        '.ds-block-thinking, .claude-thinking-block, .qwen-chat-package-comp-new-action-control, ' +
        '.response-message-footer, .user-message-footer, button, .svg-copy-button-container, .message-hoc-container'
      ).forEach(el => el.remove());

      // Format code blocks properly with triple backticks and language tag
      clone.querySelectorAll('.code-container, .custom-code-block, .steps-time-slot, pre, [class*="code-block"]').forEach(codeBox => {
        let lang = '';
        const langEl = codeBox.querySelector('.code-language, .language-label, [class*="language"], [class*="code-header"], .code-header');
        if (langEl) {
          lang = langEl.textContent.trim();
          langEl.remove();
        }

        // Remove copy buttons, line numbers, and toolbars inside code block
        codeBox.querySelectorAll('.copy-button, .svg-copy-button, .line-numbers, .monaco-editor-line-number, .linenumber, button, svg').forEach(el => el.remove());

        const codeEl = codeBox.querySelector('code') || codeBox;
        const codeText = (codeEl.textContent || '')
          .replace(/\u00A0/g, ' ')
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n');

        const mdCode = `\n\n\`\`\`${lang}\n${codeText.trim()}\n\`\`\`\n\n`;
        const placeholder = document.createTextNode(mdCode);
        if (codeBox.parentNode) {
          codeBox.parentNode.replaceChild(placeholder, codeBox);
        }
      });

      // Replace inline code (that wasn't part of pre / code-block)
      clone.querySelectorAll('code').forEach(el => {
        el.textContent = `\`${el.textContent.trim()}\``;
      });

      // Replace bold/strong
      clone.querySelectorAll('strong, b').forEach(el => {
        el.textContent = `**${el.textContent.trim()}**`;
      });

      // Replace italic/em
      clone.querySelectorAll('em, i').forEach(el => {
        el.textContent = `*${el.textContent.trim()}*`;
      });

      // Replace headings
      clone.querySelectorAll('h1').forEach(el => { el.textContent = `\n\n# ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h2').forEach(el => { el.textContent = `\n\n## ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h3').forEach(el => { el.textContent = `\n\n### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h4').forEach(el => { el.textContent = `\n\n#### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h5').forEach(el => { el.textContent = `\n\n##### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h6').forEach(el => { el.textContent = `\n\n###### ${el.textContent.trim()}\n\n`; });

      // Replace horizontal rules & spaces
      clone.querySelectorAll('hr, .qwen-markdown-space').forEach(el => {
        const hrNode = document.createTextNode('\n\n');
        if (el.parentNode) el.parentNode.replaceChild(hrNode, el);
      });

      // Replace list items
      clone.querySelectorAll('li').forEach(el => {
        el.textContent = `\n- ${el.textContent.trim()}`;
      });

      // Replace blockquotes
      clone.querySelectorAll('blockquote').forEach(el => {
        el.textContent = `\n\n> ${el.textContent.trim()}\n\n`;
      });

      // Replace paragraphs and line breaks
      clone.querySelectorAll('p, .qwen-markdown-paragraph').forEach(el => {
        const text = el.textContent.trim();
        if (text) {
          el.textContent = `\n\n${text}\n\n`;
        }
      });

      clone.querySelectorAll('br').forEach(el => {
        const brNode = document.createTextNode('\n');
        if (el.parentNode) el.parentNode.replaceChild(brNode, el);
      });

      // Replace links
      clone.querySelectorAll('a').forEach(el => {
        const href = el.getAttribute('href');
        const text = el.textContent.trim();
        if (href && text && href !== text) {
          el.textContent = `[${text}](${href})`;
        }
      });

      return normalizeText(clone.innerText || clone.textContent || "");
    } catch(e) {
      return normalizeText(element.innerText || element.textContent || "");
    }
  }

  function extractAnswerText(msgEl) {
    try {
      if (!msgEl) return "";
      const clone = msgEl.cloneNode(true);
      if (sel.thinking) {
        try { clone.querySelectorAll(sel.thinking).forEach(el => el.remove()); } catch(e) {}
      }
      clone.querySelectorAll(
        '.qwen-chat-thinking-tool-status-card-wraper, .qwen-chat-tool-status-card, .thinking-container, ' +
        '.ds-block-thinking, .claude-thinking-block, .qwen-chat-package-comp-new-action-control, ' +
        '.response-message-footer, .user-message-footer, button, .svg-copy-button-container, .message-hoc-container'
      ).forEach(el => el.remove());

      const answer = clone.querySelector(sel.answerMarkdown) || clone;
      return convertElementToMarkdown(answer);
    } catch(e) {
      return normalizeText(msgEl.innerText || msgEl.textContent || "");
    }
  }

  function getChatTitle() {
    try {
      if (isOnQwen) {
        const headerTitle = document.querySelector('.qwen-chat-header-title, .chat-title-text, [class*="session-title"], [class*="chat-title"]');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      } else if (isOnClaude) {
        const headerTitle = document.querySelector('[data-testid="chat-title"], h1, .font-claude-title');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      } else if (isOnChatGPT) {
        const headerTitle = document.querySelector('h1, [data-testid="conversation-title"]');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      }
      let title = document.title || "";
      title = title.replace(/\s*[-–|•]\s*(Qwen|DeepSeek|Claude|ChatGPT|Gemini).*$/i, '').trim();
      return title || "chat_export";
    } catch(e) {
      return "chat_export";
    }
  }

  function getQwenAssistantMessages(includeUser = false) {
    // 1. Primary: .qwen-chat-message wrapper
    const allMsgs = [...document.querySelectorAll('.qwen-chat-message')];
    if (allMsgs.length > 0) {
      return allMsgs.filter(msg => {
        if (!includeUser) {
          if (msg.classList.contains('qwen-chat-message-user') || msg.querySelector('.chat-user-message, .chat-user-message-container')) {
            return false;
          }
        }
        return msg.classList.contains('qwen-chat-message-assistant') || msg.querySelector('.chat-response-message, .response-message-content, .custom-qwen-markdown, .qwen-markdown') || includeUser;
      });
    }

    // 2. Fallback: .chat-response-message
    const responses = [...document.querySelectorAll('.chat-response-message')];
    if (responses.length > 0) {
      return responses;
    }

    // 3. Fallback: .response-message-content
    return [...document.querySelectorAll('.response-message-content')];
  }

  // ===== CLAUDE API COPY (bypasses DOM virtualization) =====
  // Claude only keeps ~3 div[role=article] in the DOM. Asking for 8 or 10
  // can only return the 2 visible replies. The conversation API has the full
  // history with clean text blocks (type=text) and separate thinking blocks
  // that we skip, so no "Claude responded:" labels and no reasoning leak.
  function getClaudeConvoId() {
    try {
      const m = location.pathname.match(/\/chat\/([0-9a-f-]{8,})/i);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  async function fetchClaudeMessagesViaAPI(options) {
    const convoId = getClaudeConvoId();
    if (!convoId) throw new Error('no-convo-id');
    const orgRes = await fetch('/api/organizations', { credentials: 'include' });
    if (!orgRes.ok) throw new Error('org-fetch-' + orgRes.status);
    const orgs = await orgRes.json();
    const orgUuid = Array.isArray(orgs) && orgs[0] ? orgs[0].uuid : orgs.uuid;
    if (!orgUuid) throw new Error('no-org');
    const url = `/api/organizations/${orgUuid}/chat_conversations/${convoId}?tree=true&rendering_mode=messages&render_all_tools=true`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('convo-fetch-' + res.status);
    const data = await res.json();
    const msgs = Array.isArray(data.chat_messages) ? data.chat_messages : [];
    const kept = msgs.filter(m => {
      if (options?.includeUserMessages) return m.sender === 'assistant' || m.sender === 'human';
      return m.sender === 'assistant';
    });
    const chunks = [];
    for (const m of kept) {
      let txt = '';
      if (Array.isArray(m.content)) {
        // Only type=text. thinking / tool_use / tool_result are skipped.
        txt = m.content
          .filter(b => b && b.type === 'text' && typeof b.text === 'string')
          .map(b => b.text)
          .join('\n\n');
      }
      if (!txt && typeof m.text === 'string') txt = m.text;
      txt = normalizeText(txt || '');
      if (txt) chunks.push({ role: m.sender, text: txt });
    }
    return { chunks, title: data.name || getChatTitle() };
  }

  function getClaudeAssistantMessagesDOM(includeUser) {
    const articles = deepQueryAll("div[role='article']");
    return articles.filter(msg => {
      let label = '';
      try { label = ((msg.innerText || '').slice(0, 30) || ''); } catch (e) {}
      const looksUser = label.trim().toLowerCase().startsWith('you said:');
      if (!includeUser && looksUser) return false;
      if (!includeUser) {
        try {
          if (msg.querySelector("[data-user-message-bubble='true'], [data-testid='user-message']")) {
            // Article contains a user bubble. Keep it only if the article
            // itself is an assistant turn (has assistant text after the quote).
            // Simplest reliable rule: drop pure user turns.
            const t = (msg.innerText || '');
            if (t.trim().toLowerCase().startsWith('you said:') && t.length < 500) return false;
          }
        } catch (e) {}
      }
      return true;
    });
  }

  function stripClaudeChrome(txt) {
    // Remove "Claude responded:" / "You said:" lead labels the DOM includes.
    return (txt || '')
      .replace(/^\s*Claude responded:\s*/i, '')
      .replace(/^\s*You said:\s*/i, '');
  }

  async function performLazyCopy(options) {
    // Claude: prefer the conversation API (full history, clean text).
    // DOM only has the visible ~3 turns, so Count 8/10 can never work there.
    if (isOnClaude) {
      try {
        const api = await fetchClaudeMessagesViaAPI(options);
        const direction = (options.direction || 'bottom');
        const count = parseInt(options.count) || 0;
        let picked = api.chunks;
        if (direction === 'top') {
          picked = api.chunks.slice(0, count > 0 ? count : api.chunks.length);
        } else if (direction === 'bottom') {
          picked = api.chunks.slice(-(count > 0 ? count : api.chunks.length));
        }
        // direction === 'all' keeps everything.
        const chunks = [];
        let trimmedCount = 0;
        for (const p of picked) {
          let txt = p.text;
          if (options?.trimChapter) {
            const trimRes = trimChapterHeaderSmart(txt);
            txt = trimRes.text;
            if (trimRes.trimmed) trimmedCount += 1;
          }
          txt = normalizeText(txt);
          if (txt) chunks.push(txt);
        }
        let finalChunks = chunks;
        if (options?.skipFirstTwo) finalChunks = chunks.slice(2);
        const separator = options?.twoGaps ? "\n\n\n" : "\n\n";
        return {
          ok: true,
          text: finalChunks.join(separator).trim(),
          title: api.title || getChatTitle(),
          replyCount: finalChunks.length,
          trimmedCount,
          reasoningRemovedCount: 0,
          source: 'api'
        };
      } catch (apiErr) {
        console.warn('OmniAI: Claude API copy failed, falling back to DOM:', apiErr);
      }
    }
    try {
      let assistantMessages = [];
      if (isOnQwen) {
        assistantMessages = getQwenAssistantMessages(options?.includeUserMessages);
      } else if (isOnClaude) {
        assistantMessages = getClaudeAssistantMessagesDOM(options?.includeUserMessages);
      } else {
        const messages = deepQueryAll(sel.msgContainer);
        assistantMessages = messages.filter(msg => {
          if (!options?.includeUserMessages) {
            if (isOnDeepSeek) {
              if (msg.className.includes('user')) return false;
            }
          }
          if (isOnDeepSeek) {
            return (msg.querySelector('.ds-markdown') && !msg.className.includes('user')) || options?.includeUserMessages;
          }
          return true;
        });
      }

      const direction = (options.direction || 'bottom');
      const count = parseInt(options.count) || 0;

      let selectedMessages = assistantMessages;
      if (direction === 'top') {
        selectedMessages = assistantMessages.slice(0, count > 0 ? count : assistantMessages.length);
      } else if (direction === 'bottom') {
        selectedMessages = assistantMessages.slice(-(count > 0 ? count : assistantMessages.length));
      }
      // direction === 'all' keeps everything.

      const chunks = [];
      let trimmedCount = 0;
      let reasoningSkipped = 0;

      selectedMessages.forEach(msg => {
        if (sel.thinking && msg.querySelector(sel.thinking)) {
          reasoningSkipped += 1;
        }

        let txt = extractAnswerText(msg);
        if (isOnClaude) txt = stripClaudeChrome(txt);
        if (!txt) return;

        if (options?.trimChapter) {
          const trimRes = trimChapterHeaderSmart(txt);
          txt = trimRes.text;
          if (trimRes.trimmed) trimmedCount += 1;
        }

        txt = normalizeText(txt);
        if (txt) chunks.push(txt);
      });

      let finalChunks = chunks;
      if (options?.skipFirstTwo) {
        finalChunks = chunks.slice(2);
      }

      const separator = options?.twoGaps ? "\n\n\n" : "\n\n";

      return {
        ok: true,
        text: finalChunks.join(separator).trim(),
        title: getChatTitle(),
        replyCount: finalChunks.length,
        trimmedCount,
        reasoningRemovedCount: reasoningSkipped,
        source: 'dom'
      };
    } catch(err) {
      console.error("LazyCopy failed:", err);
      return { ok: false, error: err.message };
    }
  }

  // ===== TOKEN COUNTER SYSTEM (Qwen Only) =====
  let qwenCounterEl = null;

  function estimateTokens(text) {
    if (!text) return 0;
    const chars = text.length;
    const words = text.split(/\s+/).filter(w => w.length > 0).length;
    return Math.round((chars / 4) + (words * 0.3));
  }

  function getQwenMessagesText() {
    const textBlocks = [];
    const elements = deepQueryAll('*');
    elements.forEach(el => {
      if (el.offsetParent === null) return;
      if (['BUTTON', 'INPUT', 'TEXTAREA', 'ICON', 'SVG', 'STYLE', 'SCRIPT'].includes(el.tagName)) return;
      if (el.closest('[class*="button"], [class*="icon"], [class*="meta"]')) return;
      
      const txt = (el.innerText || "").trim();
      if (!txt || txt.length < 10) return;
      
      // Ignore Qwen default layout UI
      if (txt.includes('Thinking completed') || txt.includes('How can I help') || txt.includes('Auto') || txt.includes('Subscribe')) {
        return;
      }
      
      if (!textBlocks.includes(txt)) {
        textBlocks.push(txt);
      }
    });
    return textBlocks;
  }

  function updateQwenCounter() {
    if (!isOnQwen || !qwenCounterEnabled) {
      hideQwenCounter();
      return;
    }

    try {
      const texts = getQwenMessagesText();
      let totalTokens = 0;
      texts.forEach(txt => {
        totalTokens += estimateTokens(txt);
      });

      // Count input textarea
      const ta = findTextarea();
      if (ta) {
        totalTokens += estimateTokens(ta.value || ta.textContent || "");
      }

      renderQwenCounter(totalTokens);
    } catch(e) {}
  }

  function renderQwenCounter(count) {
    if (!qwenCounterEl) {
      qwenCounterEl = document.createElement('div');
      qwenCounterEl.className = 'fc-qwen-counter-root';
      qwenCounterEl.dataset.qwenClassic = "ui";
      qwenCounterEl.innerHTML = `
        <div class="fc-counter-header">
          <span class="fc-counter-count">0</span>
          <span class="fc-counter-limit">/ 1M</span>
        </div>
        <div class="fc-counter-track">
          <div class="fc-counter-fill"></div>
        </div>
      `;
      document.body.appendChild(qwenCounterEl);
    }

    qwenCounterEl.style.display = 'flex';
    
    const limit = 1000000; // 1M Limit
    const pct = Math.min(1, count / limit);

    const fill = qwenCounterEl.querySelector('.fc-counter-fill');
    const countEl = qwenCounterEl.querySelector('.fc-counter-count');

    if (countEl) countEl.textContent = count.toLocaleString();
    
    if (fill) {
      fill.style.width = (pct * 100) + '%';
      fill.className = 'fc-counter-fill';
      if (pct >= 0.9) fill.classList.add('crit');
      else if (pct >= 0.75) fill.classList.add('warn');
    }
  }

  function hideQwenCounter() {
    if (qwenCounterEl) {
      qwenCounterEl.style.display = 'none';
    }
  }

  // ===== QWEN CLASSIC THEME IMPLEMENTATION =====
  const processedStylesheets = new Set();

  function replaceFavicon() {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      const links = document.querySelectorAll("link[rel*='icon'], link[rel*='apple-touch-icon']");
      let found = false;
      links.forEach(link => {
        if (link && link.href !== OLD_FAVICON_URL) {
          link.href = OLD_FAVICON_URL;
          found = true;
        }
      });

      if (!found && document.head) {
        const link = document.createElement("link");
        link.rel = "icon";
        link.href = OLD_FAVICON_URL;
        document.head.appendChild(link);
      }
    } catch (e) {
      console.warn("Favicon replacement error:", e);
    }
  }

  function replaceLogos() {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      // 1. Splash images
      const logoImages = document.querySelectorAll("img#logo, img[src*='tps-72-72'], img[src*='favicon.png']");
      logoImages.forEach(img => {
        if (img && img.src !== OLD_FAVICON_URL && !img.dataset.qwenClassic) {
          img.src = OLD_FAVICON_URL;
          img.dataset.qwenClassic = "true";
        }
      });

      // 2. SVG logos
      const targetSvgs = document.querySelectorAll("a[href='/'] svg, a[href='/chat'] svg, svg[class*='logo'], svg[id*='logo']");
      targetSvgs.forEach(svg => {
        if (svg && !svg.dataset.qwenClassic) {
          svg.setAttribute("viewBox", "0 0 200 200");
          svg.innerHTML = OLD_LOGO_SVG_CONTENT;
          svg.dataset.qwenClassic = "true";
        }
      });
    } catch (e) {
      console.warn("Logo replacement error:", e);
    }
  }

  function applyColorMappingsToCss(cssText, customColors) {
    let modifiedText = cssText;
    const mappings = customColors || [];
    
    // 1. Apply custom user colors (converts hex mapping to hex and rgb equivalents)
    mappings.forEach(mapping => {
      if (mapping.from && mapping.to) {
        const fromHex = mapping.from.trim();
        const toHex = mapping.to.trim();
        if (fromHex && toHex) {
          // Hex replacement
          const fromEscaped = fromHex.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
          const re = new RegExp(fromEscaped, 'gi');
          modifiedText = modifiedText.replace(re, toHex);
          
          // Helper to convert hex to rgb/rgba
          const rgbMatch = fromHex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
          const toRgbMatch = toHex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
          
          if (rgbMatch && toRgbMatch) {
            const r = parseInt(rgbMatch[1], 16);
            const g = parseInt(rgbMatch[2], 16);
            const b = parseInt(rgbMatch[3], 16);
            
            const tr = parseInt(toRgbMatch[1], 16);
            const tg = parseInt(toRgbMatch[2], 16);
            const tb = parseInt(toRgbMatch[3], 16);
            
            // Replace rgb(r, g, b)
            const rgbRe = new RegExp(`rgb\\(\\s*${r}\\s*,\\s*${g}\\s*,\\s*${b}\\s*\\)`, 'gi');
            modifiedText = modifiedText.replace(rgbRe, `rgb(${tr}, ${tg}, ${tb})`);
            
            // Replace rgba(r, g, b,
            const rgbaRe = new RegExp(`rgba\\(\\s*${r}\\s*,\\s*${g}\\s*,\\s*${b}\\s*,`, 'gi');
            modifiedText = modifiedText.replace(rgbaRe, `rgba(${tr}, ${tg}, ${tb},`);
          }
        }
      }
    });

    const appliedFroms = mappings.map(c => (c.from || "").trim().toLowerCase());
    const hasCustom = (hex) => appliedFroms.includes(hex.toLowerCase());

    // 2. Apply static theme defaults
    // Primary Blue
    if (!hasCustom("#0a28f0")) {
      modifiedText = modifiedText.replace(/#0a28f0/gi, "#5048c6");
      modifiedText = modifiedText.replace(/rgb\(\s*10\s*,\s*40\s*,\s*240\s*\)/gi, "rgb(80, 72, 198)");
      modifiedText = modifiedText.replace(/rgba\(\s*10\s*,\s*40\s*,\s*240\s*,/gi, "rgba(80, 72, 198,");
    }

    // Deep Blue
    if (!hasCustom("#0008xx")) {
      modifiedText = modifiedText.replace(/#0008[0-9a-f]{2}/gi, "#4c4790");
      modifiedText = modifiedText.replace(/rgb\(\s*0\s*,\s*8\s*,\s*\d+\s*\)/gi, "rgb(76, 71, 144)");
      modifiedText = modifiedText.replace(/rgba\(\s*0\s*,\s*8\s*,\s*\d+\s*,/gi, "rgba(76, 71, 144,");
    }

    // Darker Blue / Hover
    if (!hasCustom("#0025e6")) {
      modifiedText = modifiedText.replace(/#0025e6/gi, "#3e37ad");
      modifiedText = modifiedText.replace(/rgb\(\s*0\s*,\s*37\s*,\s*230\s*\)/gi, "rgb(62, 55, 173)");
      modifiedText = modifiedText.replace(/rgba\(\s*0\s*,\s*37\s*,\s*230\s*,/gi, "rgba(62, 55, 173,");
    }

    // Focus / Lighter Blue
    if (!hasCustom("#3d5cff")) {
      modifiedText = modifiedText.replace(/#3d5cff/gi, "#6a62db");
      modifiedText = modifiedText.replace(/rgb\(\s*61\s*,\s*92\s*,\s*255\s*\)/gi, "rgb(106, 98, 219)");
      modifiedText = modifiedText.replace(/rgba\(\s*61\s*,\s*92\s*,\s*255\s*,/gi, "rgba(106, 98, 219,");
    }

    // Very Light Blue background
    if (!hasCustom("#e6e9ff")) {
      modifiedText = modifiedText.replace(/#e6e9ff/gi, "#eef2ff");
      modifiedText = modifiedText.replace(/rgb\(\s*230\s*,\s*233\s*,\s*255\s*\)/gi, "rgb(238, 242, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*230\s*,\s*233\s*,\s*255\s*,/gi, "rgba(238, 242, 255,");
    }

    // Standard Tailwind Blues
    if (!hasCustom("#2563eb")) {
      modifiedText = modifiedText.replace(/#2563eb/gi, "#5048c6");
      modifiedText = modifiedText.replace(/rgb\(\s*37\s*,\s*99\s*,\s*235\s*\)/gi, "rgb(80, 72, 198)");
      modifiedText = modifiedText.replace(/rgba\(\s*37\s*,\s*99\s*,\s*235\s*,/gi, "rgba(80, 72, 198,");
    }

    if (!hasCustom("#3b82f6")) {
      modifiedText = modifiedText.replace(/#3b82f6/gi, "#6366f1");
      modifiedText = modifiedText.replace(/rgb\(\s*59\s*,\s*130\s*,\s*246\s*\)/gi, "rgb(99, 102, 241)");
      modifiedText = modifiedText.replace(/rgba\(\s*59\s*,\s*130\s*,\s*246\s*,/gi, "rgba(99, 102, 241,");
    }

    if (!hasCustom("#1d4ed8")) {
      modifiedText = modifiedText.replace(/#1d4ed8/gi, "#4338ca");
      modifiedText = modifiedText.replace(/rgb\(\s*29\s*,\s*78\s*,\s*216\s*\)/gi, "rgb(67, 56, 202)");
      modifiedText = modifiedText.replace(/rgba\(\s*29\s*,\s*78\s*,\s*216\s*,/gi, "rgba(67, 56, 202,");
    }

    if (!hasCustom("#1e40af")) {
      modifiedText = modifiedText.replace(/#1e40af/gi, "#3730a3");
      modifiedText = modifiedText.replace(/rgb\(\s*30\s*,\s*64\s*,\s*175\s*\)/gi, "rgb(55, 48, 163)");
      modifiedText = modifiedText.replace(/rgba\(\s*30\s*,\s*64\s*,\s*175\s*,/gi, "rgba(55, 48, 163,");
    }

    if (!hasCustom("#1e3a8a")) {
      modifiedText = modifiedText.replace(/#1e3a8a/gi, "#312e81");
      modifiedText = modifiedText.replace(/rgb\(\s*30\s*,\s*58\s*,\s*138\s*\)/gi, "rgb(49, 46, 129)");
      modifiedText = modifiedText.replace(/rgba\(\s*30\s*,\s*58\s*,\s*138\s*,/gi, "rgba(49, 46, 129,");
    }

    if (!hasCustom("#60a5fa")) {
      modifiedText = modifiedText.replace(/#60a5fa/gi, "#818cf8");
      modifiedText = modifiedText.replace(/rgb\(\s*96\s*,\s*165\s*,\s*250\s*\)/gi, "rgb(129, 140, 248)");
      modifiedText = modifiedText.replace(/rgba\(\s*96\s*,\s*165\s*,\s*250\s*,/gi, "rgba(129, 140, 248,");
    }

    if (!hasCustom("#93c5fd")) {
      modifiedText = modifiedText.replace(/#93c5fd/gi, "#a5b4fc");
      modifiedText = modifiedText.replace(/rgb\(\s*147\s*,\s*197\s*,\s*253\s*\)/gi, "rgb(165, 180, 252)");
      modifiedText = modifiedText.replace(/rgba\(\s*147\s*,\s*197\s*,\s*253\s*,/gi, "rgba(165, 180, 252,");
    }

    if (!hasCustom("#bfdbfe")) {
      modifiedText = modifiedText.replace(/#bfdbfe/gi, "#c7d2fe");
      modifiedText = modifiedText.replace(/rgb\(\s*199\s*,\s*210\s*,\s*254\s*\)/gi, "rgb(199, 210, 254)");
      modifiedText = modifiedText.replace(/rgba\(\s*199\s*,\s*210\s*,\s*254\s*,/gi, "rgba(199, 210, 254,");
    }

    if (!hasCustom("#dbeafe")) {
      modifiedText = modifiedText.replace(/#dbeafe/gi, "#e0e7ff");
      modifiedText = modifiedText.replace(/rgb\(\s*219\s*,\s*234\s*,\s*254\s*\)/gi, "rgb(224, 231, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*219\s*,\s*234\s*,\s*254\s*,/gi, "rgba(224, 231, 255,");
    }

    if (!hasCustom("#eff6ff")) {
      modifiedText = modifiedText.replace(/#eff6ff/gi, "#eef2ff");
      modifiedText = modifiedText.replace(/rgb\(\s*239\s*,\s*246\s*,\s*255\s*\)/gi, "rgb(238, 242, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*239\s*,\s*246\s*,\s*255\s*,/gi, "rgba(238, 242, 255,");
    }

    // Code blocks background
    if (!hasCustom("#1a1d36")) {
      modifiedText = modifiedText.replace(/#1a1d36/gi, "#2a285c");
      modifiedText = modifiedText.replace(/#1[0-9a-f]1[0-9a-f]3[5-7a-f]/gi, "#2a285c");
      modifiedText = modifiedText.replace(/rgb\(\s*26\s*,\s*29\s*,\s*54\s*\)/gi, "rgb(42, 40, 92)");
      modifiedText = modifiedText.replace(/rgba\(\s*26\s*,\s*29\s*,\s*54\s*,/gi, "rgba(42, 40, 92,");
    }

    // Code block text and borders
    if (!hasCustom("#2356ff")) {
      modifiedText = modifiedText.replace(/#2356ff/gi, "#7275ee");
      modifiedText = modifiedText.replace(/#2[2-5]5[5-8]ff/gi, "#7275ee");
      modifiedText = modifiedText.replace(/rgb\(\s*35\s*,\s*86\s*,\s*255\s*\)/gi, "rgb(114, 117, 238)");
      modifiedText = modifiedText.replace(/rgba\(\s*35\s*,\s*86\s*,\s*255\s*,/gi, "rgba(114, 117, 238,");
    }

    return modifiedText;
  }

  function recolorStylesheets(force = false) {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      const links = document.querySelectorAll("link[rel='stylesheet']");
      links.forEach(link => {
        if (!link || !link.href) return;
        const url = link.href;

        // Check if we already injected it
        const existing = document.querySelector(`style[data-source-url="${url}"]`);
        if (existing && !force) {
          existing.disabled = false;
          return;
        }

        const injectRecoloredStyle = (url, css) => {
          const styleBlock = document.querySelector(`style[data-source-url="${url}"]`);
          if (styleBlock) {
            styleBlock.textContent = css;
            styleBlock.disabled = false;
            return;
          }
          const style = document.createElement("style");
          style.textContent = css;
          style.dataset.qwenClassic = "recolored";
          style.dataset.sourceUrl = url;
          if (link.parentNode) {
            link.parentNode.insertBefore(style, link.nextSibling);
          } else if (document.head) {
            document.head.appendChild(style);
          }
        };

        if (stylesheetCache.has(url)) {
          const rawCss = stylesheetCache.get(url);
          const recoloredCss = applyColorMappingsToCss(rawCss, qwenCustomColors);
          injectRecoloredStyle(url, recoloredCss);
          return;
        }

        // Cache miss: fetch from background and save raw CSS
        try {
          chrome.runtime.sendMessage({ action: "fetchStylesheet", url: url }, response => {
            if (chrome.runtime.lastError) {
              return;
            }
            if (response && response.success && response.css) {
              stylesheetCache.set(url, response.css);
              const recoloredCss = applyColorMappingsToCss(response.css, qwenCustomColors);
              injectRecoloredStyle(url, recoloredCss);
            }
          });
        } catch (msgErr) {
          // Ignore messaging error
        }
      });
    } catch (e) {
      console.warn("Recolor stylesheets error:", e);
    }
  }

  function applyClassicThemeState(enabled, forceRefresh = false) {
    qwenThemeEnabled = enabled;
    if (!isOnQwen) return;

    if (enabled) {
      document.documentElement.classList.add('omniai-classic-theme-active');
      replaceFavicon();
      replaceLogos();
      
      if (forceRefresh) {
        document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.remove());
        processedStylesheets.clear();
      }
      
      recolorStylesheets();
      
      // Enable any previously disabled recolored styles
      document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.disabled = false);
      
      // Initialize or resume the theme observer
      startThemeObserver();
    } else {
      document.documentElement.classList.remove('omniai-classic-theme-active');
      // Disable injected style blocks
      document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.disabled = true);
      stopThemeObserver();
    }
  }

  function startThemeObserver() {
    if (themeObserver || !isOnQwen) return;
    try {
      // Only real Qwen brand logos trigger a re-run — NOT every chat row's generic
      // icons. The old "any img/svg" check fired a full stylesheet rewrite + repaint
      // on every scroll tick (virtualized rows), which was the scroll flicker.
      const LOGO_SEL = "img#logo, img[src*='tps-72-72'], img[src*='favicon.png'], a[href='/'] svg, a[href='/chat'] svg, svg[class*='logo'], svg[id*='logo']";
      const isLogoNode = (el) => {
        try { return !!(el && el.matches && el.matches(LOGO_SEL)); } catch(e) { return false; }
      };
      const subtreeHasLogo = (root) => {
        try {
          if (isLogoNode(root)) return true;
          if (root && root.querySelector && root.querySelector(LOGO_SEL)) return true;
        } catch(e) {}
        return false;
      };
      const reobserveTheme = () => {
        try {
          themeObserver.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["href", "src"]
          });
        } catch(e) {}
      };
      let themeDebounceTimer = null;
      let pendFav = false, pendSS = false, pendLogo = false;

      themeObserver = new MutationObserver((mutations) => {
        if (!qwenThemeEnabled) return;
        
        let needsFavicon = false;
        let needsStylesheets = false;
        let needsLogos = false;

        for (const mutation of mutations) {
          if (mutation.type === "childList" && mutation.addedNodes) {
            for (let i = 0; i < mutation.addedNodes.length; i++) {
              const node = mutation.addedNodes[i];
              if (node.nodeType !== 1) continue;
              if (node.dataset && node.dataset.qwenClassic) continue;

              const tag = node.nodeName;
              if (tag === "LINK") {
                const rel = node.getAttribute("rel") || "";
                if (rel.includes("icon")) needsFavicon = true;
                if (rel.includes("stylesheet")) needsStylesheets = true;
              } else if (tag === "IMG" || tag === "SVG") {
                if (isLogoNode(node)) needsLogos = true;
              } else if (node.querySelector) {
                if (node.querySelector("link[rel*='icon']")) needsFavicon = true;
                if (node.querySelector("link[rel*='stylesheet']")) needsStylesheets = true;
                if (subtreeHasLogo(node)) needsLogos = true;
              }
            }
          } else if (mutation.type === "attributes") {
            const target = mutation.target;
            if (target.nodeType === 1) {
              const tag = target.nodeName;
              if (tag === "LINK") {
                const rel = target.getAttribute("rel") || "";
                if (rel.includes("icon") && target.href !== OLD_FAVICON_URL) {
                  needsFavicon = true;
                }
                if (rel.includes("stylesheet") && !target.dataset.qwenClassic) {
                  needsStylesheets = true;
                }
              } else if (tag === "IMG") {
                // Lazy thumbnails change src on scroll — only brand logos matter
                if (isLogoNode(target) && target.src !== OLD_FAVICON_URL && !target.dataset.qwenClassic) {
                  needsLogos = true;
                }
              }
            }
          }
        }

        if (needsFavicon || needsStylesheets || needsLogos) {
          // Debounce: coalesce scroll bursts into one trailing pass, no per-tick repaint
          pendFav = pendFav || needsFavicon;
          pendSS = pendSS || needsStylesheets;
          pendLogo = pendLogo || needsLogos;
          if (themeDebounceTimer) clearTimeout(themeDebounceTimer);
          themeDebounceTimer = setTimeout(() => {
            themeDebounceTimer = null;
            if (!qwenThemeEnabled) { pendFav = pendSS = pendLogo = false; return; }
            const doFav = pendFav, doSS = pendSS, doLogo = pendLogo;
            pendFav = pendSS = pendLogo = false;
            try { themeObserver.disconnect(); } catch(e) {}
            if (doFav) replaceFavicon();
            if (doLogo) replaceLogos();
            if (doSS) recolorStylesheets();
            reobserveTheme();
          }, 1200);
        }
      });

      reobserveTheme();
    } catch(e) {}
  }

  function stopThemeObserver() {
    if (themeObserver) {
      themeObserver.disconnect();
      themeObserver = null;
    }
  }

  // ===== QWEN AUTO-SEND SYSTEM =====
  let autoSendWaiting = false;
  let autoSendPending = false;

  function runAutoSendCheck() {
    if (!autoSendEnabled) return;
    
    const btn = findSendButton();
    const ta = findTextarea();
    if (!btn) return;
    
    const currentlyDisabled = isButtonDisabled(btn, ta);
    
    if (currentlyDisabled) {
      autoSendWaiting = true;
    }
    if (!currentlyDisabled && (autoSendWaiting || autoSendPending)) {
      autoSendWaiting = false;
      autoSendPending = false;
      console.log("OmniAI Assistant: Auto-Send triggered!");
      workerTimeout(300).then(() => {
        const activeBtn = findSendButton();
        const activeTa = findTextarea();
        if (activeBtn && !isButtonDisabled(activeBtn, activeTa)) {
          handleSendAction('auto_send');
          triggerClick(activeBtn);
          // Turn off after 1 send
          autoSendEnabled = false;
          const key = `autoSend_${tabId}`;
          chrome.storage.local.set({ [key]: false });
          syncKeepAliveState();
        }
      });
    }
  }

  // ===== MEDIA ATTACHMENT INJECTION HELPERS =====
  function dataURLtoFile(dataUrl, filename, mimeType) {
    if (!dataUrl) return null;
    try {
      const arr = dataUrl.split(',');
      const mimeMatch = arr[0].match(/:(.*?);/);
      let mime = mimeType || (mimeMatch ? mimeMatch[1] : 'application/octet-stream');
      if (filename && filename.toLowerCase().endsWith('.md') && (mime === 'application/octet-stream' || !mime)) {
        mime = 'text/markdown';
      }
      const bstr = atob(arr[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      return new File([u8arr], filename || 'attachment', { type: mime });
    } catch (e) {
      console.error("OmniAI Assistant: Failed to convert dataURL to file", e);
      return null;
    }
  }

  async function attachFilesToPage(files, targetElement) {
    if (!files || files.length === 0) return false;
    console.log(`OmniAI Assistant: Attaching ${files.length} file(s) to page...`);
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Attaching ${files.length} file(s) to page...` }); } catch(e) {}

    const dt = new DataTransfer();
    files.forEach(f => {
      if (f) dt.items.add(f);
    });
    if (dt.files.length === 0) return false;

    // Dedicated path for Qwen: exactly ONE single synthetic paste event directly to textarea
    if (isOnQwen) {
      try {
        const pasteEvent = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          composed: true,
          clipboardData: dt
        });
        targetElement.dispatchEvent(pasteEvent);
        console.log(`OmniAI Assistant: Dispatched SINGLE paste event with ${files.length} files to textarea`);
        await workerTimeout(800);
        return true;
      } catch(e) {
        console.error("OmniAI Assistant: Failed to dispatch paste event on Qwen", e);
      }
    }

    let attached = false;

    // Strategy 1: Hidden or visible <input type="file"> on page (non-Qwen)
    let fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
    if (fileInputs.length === 0) {
      const attachBtn = document.querySelector('button[aria-label*="attach" i], button[aria-label*="upload" i], button[aria-label*="file" i], .ant-upload, [class*="upload"]');
      if (attachBtn) {
        try { attachBtn.click(); } catch(e) {}
        await workerTimeout(200);
        fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
      }
    }

    for (const input of fileInputs) {
      try {
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        attached = true;
        console.log("OmniAI Assistant: Assigned files to input[type=file]");
      } catch(e) {}
    }

    // Strategy 2: Synthetic Clipboard Paste Event on textarea
    if (!attached && targetElement) {
      try {
        const pasteEvent = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          composed: true,
          clipboardData: dt
        });
        targetElement.dispatchEvent(pasteEvent);
        attached = true;
        console.log("OmniAI Assistant: Dispatched paste event with files to", targetElement.tagName);
      } catch(e) {}
    }

    await workerTimeout(800);
    return attached;
  }

  async function waitForFileUploads(timeoutMs = 60000, expectedCount = 0, targetElement = null, files = null) {
    const startTime = Date.now();
    console.log(`OmniAI Assistant: Waiting for file uploads to complete (expected: ${expectedCount})...`);
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Waiting for file upload completion (${expectedCount} file(s))...` }); } catch(e) {}

    // Helper to count Qwen's rendered attachment cards
    function countQwenAttachments() {
      return document.querySelectorAll('.vision-item-container').length;
    }

    // Phase 1: If expectedCount > 0, wait for attachment cards to mount in Qwen's prompt area (NO re-dispatching)
    if (expectedCount > 0) {
      for (let i = 0; i < 15; i++) {
        await workerTimeout(500);
        if (countQwenAttachments() >= expectedCount) {
          console.log(`OmniAI Assistant: Detected ${countQwenAttachments()}/${expectedCount} attachment cards mounted.`);
          break;
        }
      }
    } else {
      await workerTimeout(1500);
    }

    // Phase 2: Settle time so upload spinners appear
    await workerTimeout(1500);

    // Phase 3: Wait until all upload spinners and notices are cleared
    while (Date.now() - startTime < timeoutMs) {
      let isUploading = false;

      if (isOnQwen) {
        // 1. Check Qwen vision spinners inside file-card-list or fileitem-btn
        const spinners = document.querySelectorAll('.circle-spinner, .vision-spinner, .spinner_ajPY, [class*="spinner"], .vision-item-container-uploading');
        if (spinners.length > 0) isUploading = true;

        // 2. Check Qwen error toast notice
        const errorMsg = document.querySelector('.qwen-message-content-text, .qwen-design-message-error, .ant-message-notice-error');
        if (errorMsg && errorMsg.innerText.toLowerCase().includes('files still uploading')) {
          isUploading = true;
        }

        // 3. Ensure expectedCount cards exist
        if (expectedCount > 0) {
          const containers = document.querySelectorAll('.vision-item-container');
          if (containers.length < expectedCount) {
            isUploading = true;
          }
        }
      } else if (isOnChatGPT) {
        const spinners = document.querySelectorAll('[aria-valuenow], .animate-spin');
        if (spinners.length > 0) isUploading = true;
      } else if (isOnClaude) {
        const uploading = document.querySelectorAll('[aria-label*="Uploading"], .uploading-progress');
        if (uploading.length > 0) isUploading = true;
      }

      if (!isUploading) {
        console.log("OmniAI Assistant: All file uploads complete!");
        break;
      }

      console.log("OmniAI Assistant: Files still uploading, waiting 1s...");
      await workerTimeout(1000);
    }

    await workerTimeout(500);
  }

  // ===== QWEN ERROR BUBBLES ("high demand", "content security warning", ...) =====
  //
  // Qwen does not always answer with a reply. Sometimes it paints a red bubble
  // instead of a message:
  //
  //   <div class="qwen-messsage-status qwen-alert">
  //     <div class="qwen-messsage-status-icon qwen-alert-icon">...</div>
  //     <div class="qwen-messsage-status-content qwen-alert-content">
  //       <div class="qwen-messsage-status-description qwen-alert-description">
  //         <div><div>Oops! There was an issue connecting to Qwen3.8-Max.</div>
  //              <div>... second line ...</div></div>
  //       </div>
  //     </div>
  //   </div>
  //
  // Two shapes were captured from Naf's live page:
  //   High demand      -> "The service is currently experiencing high demand. Please
  //                       try again later."   (this one also shows a Regenerate button)
  //   Content security -> "Content security warning: output text data may contain
  //                       inappropriate content!"   (NO Regenerate button at all)
  //
  // When that bubble appears the prompt was never answered, so the queue must NOT
  // move on. The previous code checked for an error only ~2s after the send — far
  // too early, Qwen has not failed yet at that point — so the error was always
  // missed and the prompt was silently lost. Detection now runs across the whole
  // reply window instead; see watchQwenReplyWindow().
  const QWEN_SEEN_ATTR = 'data-omniai-alert-seen';

  const QWEN_ERROR_PATTERNS = [
    { kind: 'high_demand',      label: 'High demand',              match: 'experiencing high demand' },
    { kind: 'content_security', label: 'Content security warning', match: 'content security warning' },
    { kind: 'connection',       label: 'Connection issue',         match: 'there was an issue connecting to' },
    { kind: 'empty_content',    label: 'Empty content',            match: 'the current content is empty' },
    { kind: 'regenerate',       label: 'Regenerate requested',     match: 'please regenerate' },
    { kind: 'try_again',        label: 'Try again later',          match: 'please try again later' }
  ];

  // Anything already on screen is old news. Called immediately BEFORE each send, so
  // any bubble that shows up afterwards must belong to the prompt we just fired.
  function markQwenAlertsSeen() {
    if (!isOnQwen) return;
    try {
      document.querySelectorAll('.qwen-alert, .qwen-messsage-status').forEach(el => {
        try { el.setAttribute(QWEN_SEEN_ATTR, '1'); } catch(e) {}
      });
    } catch(e) {}
  }

  // Only the outer bubble carries the exact class token "qwen-alert"; the inner
  // nodes are qwen-alert-icon / -content / -description, so CSS class matching
  // cannot accidentally land on those.
  function findUnseenQwenError() {
    if (!isOnQwen) return null;

    let nodes;
    try { nodes = document.querySelectorAll('.qwen-alert, .qwen-messsage-status'); }
    catch(e) { return null; }

    for (const el of nodes) {
      if (el.hasAttribute(QWEN_SEEN_ATTR)) continue;
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const lower = txt.toLowerCase();
      const hit = QWEN_ERROR_PATTERNS.find(p => lower.includes(p.match));
      if (!hit) continue;
      return { node: el, kind: hit.kind, label: hit.label, text: txt.slice(0, 200) };
    }
    return null;
  }

  function logOmni(level, msg) {
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level, msg }); } catch(e) {}
  }

  // ===== RE-SEND THE SAME PROMPT AFTER A QWEN ERROR =====
  // Deliberately mirrors the click + Enter + submit burst of the normal send path
  // rather than sharing it — the normal path is proven, and this one has to work on
  // a page that just re-rendered its composer to paint an error.
  async function resendAfterQwenError(ta, promptText, attachments, err, attempt) {
    const cooldownMs = Math.max(1, qwenErrorCooldownSec) * 1000;

    console.warn(`OmniAI Assistant: Qwen error [${err.label}] — "${err.text}". Cooling down ${qwenErrorCooldownSec}s, then re-sending (attempt ${attempt}/${qwenErrorMaxRetries}).`);
    logOmni('error', `Qwen error: ${err.label}. Waiting ${qwenErrorCooldownSec}s, then re-sending prompt #${cursor + 1} (attempt ${attempt}/${qwenErrorMaxRetries}).`);

    const cdStart = Date.now();
    while (running && Date.now() - cdStart < cooldownMs) {
      await workerTimeout(Math.min(1000, Math.max(50, cooldownMs - (Date.now() - cdStart))));
    }
    if (!running) return false;

    // Qwen re-renders its composer footer when it paints an error, so re-find it.
    const liveTa = findTextarea() || ta;
    if (!liveTa) {
      console.warn("OmniAI Assistant: Composer not found for re-send.");
      logOmni('error', 'Could not find Qwen\'s input box to re-send the prompt.');
      return false;
    }

    // Never stomp on something the user is typing. Give them up to a minute to
    // finish or clear it; if the box is still occupied, skip rather than overwrite.
    const composerText = () => ((liveTa.tagName === 'TEXTAREA' || liveTa.tagName === 'INPUT')
      ? (liveTa.value || '')
      : (liveTa.textContent || liveTa.innerText || '')).trim();

    const draftDeadline = Date.now() + 60000;
    while (running && composerText() && composerText() !== promptText.trim() && Date.now() < draftDeadline) {
      await workerTimeout(1500);
    }
    if (!running) return false;
    if (composerText() && composerText() !== promptText.trim()) {
      console.warn("OmniAI Assistant: Composer still holds your own text — skipping the re-send.");
      logOmni('error', `Composer is holding your own text, so prompt #${cursor + 1} was not re-sent.`);
      return false;
    }

    // The failed send discarded the attachments — put them back before the text.
    if (attachments && attachments.length > 0) {
      const files = attachments.map(att => dataURLtoFile(att.data, att.name, att.type)).filter(Boolean);
      if (files.length > 0) {
        await attachFilesToPage(files, liveTa);
        await waitForFileUploads(60000, files.length, liveTa, files);
      }
    }

    setNativeValue(liveTa, promptText);
    await workerTimeout(300);

    let cleared = false;
    for (let retry = 0; retry < 10 && running; retry++) {
      const btn = findSendButton();
      if (btn) {
        try {
          btn.removeAttribute('disabled');
          btn.disabled = false;
          btn.classList.remove('disabled');
          btn.setAttribute('aria-disabled', 'false');

          const innerBtn = btn.querySelector('button');
          if (innerBtn) {
            innerBtn.removeAttribute('disabled');
            innerBtn.disabled = false;
            innerBtn.classList.remove('disabled');
            innerBtn.setAttribute('aria-disabled', 'false');
          }
        } catch(e) {}
        triggerClick(btn);
      }

      triggerEnter(liveTa);

      try {
        const form = liveTa.form || liveTa.closest('form');
        if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
      } catch(e) {}

      await workerTimeout(1200);

      const now = (liveTa.tagName === 'TEXTAREA' || liveTa.tagName === 'INPUT')
        ? (liveTa.value || '')
        : (liveTa.textContent || liveTa.innerText || '');
      if (!now.trim()) { cleared = true; break; }
    }

    if (cleared) {
      console.log("OmniAI Assistant: Re-sent the failed prompt.");
      logOmni('activity', `Re-sent prompt #${cursor + 1} after the Qwen error.`);
      return true;
    }

    console.warn("OmniAI Assistant: Re-send failed to clear the input.");
    logOmni('error', `Re-send of prompt #${cursor + 1} did not go through.`);
    return false;
  }

  // ===== WATCH THE REPLY WINDOW AFTER A SEND (Qwen only) =====
  // Returns true when the queue may move on, false when the user stopped it.
  //
  // The rule this enforces: a send is not a delivery. Until Qwen either streams a
  // real reply or paints an error bubble, this prompt is still in flight — so the
  // cursor must not advance.
  async function watchQwenReplyWindow(ta, promptText, attachments) {
    const windowStart = Date.now();
    const hardCapMs   = 15 * 60 * 1000;  // one prompt may never stall the queue longer than this
    const noStartMs   = 150 * 1000;      // neither a reply nor an error appeared -> move on

    let attempts      = 0;
    let sawGenerating = false;
    let sentAt        = Date.now();

    while (running) {
      // 1. Did Qwen answer with an error bubble instead of a reply?
      const err = findUnseenQwenError();
      if (err) {
        // Deal with this bubble once. Without the stamp the next tick would find the
        // same one again and burn the retry budget on a single error. A failed
        // re-send paints its own NEW bubble, so real repeats are still caught.
        try { err.node.setAttribute(QWEN_SEEN_ATTR, '1'); } catch(e) {}

        if (attempts >= qwenErrorMaxRetries) {
          consecutiveQwenFailures++;
          console.warn(`OmniAI Assistant: Prompt #${cursor + 1} still failing after ${attempts} re-sends — skipping it.`);
          logOmni('error', `Gave up on prompt #${cursor + 1} after ${attempts} re-sends. Skipping it.`);

          // Circuit breaker: three prompts in a row failing means Qwen itself is
          // down, not that one prompt is unlucky. Stop rather than chew the queue.
          if (consecutiveQwenFailures >= 3) {
            console.warn("OmniAI Assistant: 3 prompts in a row failed on Qwen. Stopping the queue.");
            logOmni('error', '3 prompts in a row failed on Qwen. Queue stopped — resume when Qwen is healthy.');
            running = false;
            syncKeepAliveState();
            return false;
          }
          return true;
        }

        attempts++;
        const ok = await resendAfterQwenError(ta, promptText, attachments, err, attempts);
        if (!ok) {
          // A failed re-send is a failure. A Stop in the middle of one is not — do
          // not let the user's Stop count towards the circuit breaker.
          if (!running) return false;
          consecutiveQwenFailures++;
          return true;
        }
        sentAt = Date.now();
        sawGenerating = false;
        continue;
      }

      // 2. Still generating — keep waiting.
      if (isAIGenerating(findSendButton(), ta)) {
        sawGenerating = true;
        await workerTimeout(700);
        continue;
      }

      // 3. Generation just ended. Settle briefly first: Qwen sometimes paints the
      //    error bubble a moment AFTER the stream stops, which is exactly what the
      //    old fixed 2s-after-send check kept missing.
      if (sawGenerating) {
        await workerTimeout(2500);
        if (findUnseenQwenError()) continue; // loop back, branch 1 handles it
        consecutiveQwenFailures = 0;         // a real reply landed

        // The watcher now consumes the whole reply window, which is where the main
        // loop used to apply the Quiet Wait. Apply it here instead, or the setting
        // would silently stop working on Qwen.
        if (quietTimeSec > 0) {
          console.log(`OmniAI Assistant: Reply finished. Quiet-time ${quietTimeSec}s before next prompt...`);
          await workerTimeout(quietTimeSec * 1000);
        }
        return true;
      }

      // 4. Nothing yet — no reply and no error. Wait, but NEVER re-send from here:
      //    a blind re-send would duplicate a message Qwen may already be working on.
      if (Date.now() - sentAt > noStartMs || Date.now() - windowStart > hardCapMs) {
        console.warn("OmniAI Assistant: No reply and no error from Qwen — moving on.");
        logOmni('error', `No reply from Qwen for prompt #${cursor + 1} (no error shown either). Moving on.`);
        return true;
      }

      await workerTimeout(700);
    }

    return false; // user pressed Stop
  }

  // ===== MAIN AUTOMATION LOOP =====
  async function runAutomationLoop() {
    console.log("OmniAI Assistant: Automation loop started.");
    let wasGenerating = false;

    while(running) {
      try {
        if (cursor >= queue.length) {
          console.log("OmniAI Assistant: Queue finished.");
          running = false;
          break;
        }

        const ta = findTextarea();
        console.log(`[OmniAI Loop Tick] textarea found: ${!!ta}`);

        if (!ta) {
          console.log("OmniAI Assistant: Input element missing. Retrying...");
          await workerTimeout(1000);
          continue;
        }

        // Get the current queue prompt item
        const rawItem = queue[cursor];
        let promptText = "";
        let attachments = [];

        if (typeof rawItem === 'string') {
          promptText = rawItem;
        } else if (rawItem && typeof rawItem === 'object') {
          promptText = rawItem.text || "";
          attachments = rawItem.attachments || [];
        }

        // Check if user is typing custom text (do NOT pause if text matches the current prompt being injected)
        const isInputOrTextarea = ta.tagName === "TEXTAREA" || ta.tagName === "INPUT";
        const currentText = (isInputOrTextarea ? (ta.value || "") : (ta.textContent || ta.innerText || "")).trim();
        
        if (currentText.length > 0 && currentText !== promptText.trim()) {
          console.log("OmniAI Assistant: User typing custom text, pausing automation...");
          await workerTimeout(1500);
          continue;
        }

        // Check if AI is currently generating / responding
        const existingBtn = findSendButton();
        if (isAIGenerating(existingBtn, ta)) {
          wasGenerating = true;
          console.log(`[OmniAI Loop Tick] AI is generating, waiting...`);
          await workerTimeout(800);
          continue;
        }
        if (wasGenerating && quietTimeSec > 0) {
          wasGenerating = false;
          console.log(`OmniAI Assistant: Generation finished. Quiet-time ${quietTimeSec}s before next prompt...`);
          await workerTimeout(quietTimeSec * 1000);
          continue;
        }
        wasGenerating = false;

        // Stamp every error bubble already on screen as "old". Qwen cannot produce an
        // error for a message it has not received yet, so anything that appears from
        // here on belongs to the prompt we are about to send.
        if (isOnQwen) markQwenAlertsSeen();

        console.log(`OmniAI Assistant: Sending prompt [${cursor + 1}/${queue.length}]: "${promptText}" (${attachments.length} attachments)`);
        
        // Handle media attachments if present
        let files = [];
        if (attachments.length > 0) {
          files = attachments.map(att => dataURLtoFile(att.data, att.name, att.type)).filter(Boolean);
          if (files.length > 0) {
            await attachFilesToPage(files, ta);
            await waitForFileUploads(60000, files.length, ta, files);
          }
        }

        // Inject prompt text if not already present
        if (promptText && currentText !== promptText.trim()) {
          setNativeValue(ta, promptText);
          await workerTimeout(300);
        }

        // Click send button with auto-retry
        let maxSendRetries = 10;
        let cleared = false;

        for (let retry = 0; retry < maxSendRetries; retry++) {
          console.log(`[OmniAI Loop Tick] Attempting send (try ${retry + 1}/${maxSendRetries})...`);
          
          const btnToSend = findSendButton();
          if (btnToSend) {
            try {
              btnToSend.removeAttribute('disabled');
              btnToSend.disabled = false;
              btnToSend.classList.remove('disabled');
              btnToSend.setAttribute('aria-disabled', 'false');
              
              const innerBtn = btnToSend.querySelector('button');
              if (innerBtn) {
                innerBtn.removeAttribute('disabled');
                innerBtn.disabled = false;
                innerBtn.classList.remove('disabled');
                innerBtn.setAttribute('aria-disabled', 'false');
              }
            } catch(e) {}

            triggerClick(btnToSend);
          }

          // Trigger Enter on textarea as reliable primary/fallback
          triggerEnter(ta);

          // Headless form submit trigger if form element exists
          try {
            const form = ta.form || ta.closest('form');
            if (form && typeof form.requestSubmit === 'function') {
              form.requestSubmit();
            }
          } catch(e) {}

          // Pause to let page evaluate send & upload status
          await workerTimeout(1200);

          // Check if Qwen showed "files still uploading" notice
          let hasUploadError = false;
          if (isOnQwen) {
            const errorToast = document.querySelector('.qwen-message-content-text, .qwen-design-message-error, .ant-message-notice-error');
            if (errorToast && errorToast.innerText.toLowerCase().includes('files still uploading')) {
              hasUploadError = true;
            }
          }

          if (hasUploadError) {
            console.warn("OmniAI Assistant: Qwen reported 'files still uploading'. Waiting for upload completion before retrying send...");
            try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'error', msg: 'Qwen reported "files still uploading". Retrying send...' }); } catch(e) {}
            await waitForFileUploads(30000, files.length, ta, files);
            continue; // Loop back and click send again
          }

          // Check if input cleared
          const textAfterSend = (isInputOrTextarea ? (ta.value || "") : (ta.textContent || ta.innerText || "")).trim();
          if (textAfterSend.length === 0) {
            cleared = true;
            break;
          }
        }

        if (cleared) {
          // Save progress
          try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Successfully sent prompt #${cursor + 1} to AI.` }); } catch(e) {}

          // The send went out — but did Qwen actually answer it? Watch the whole reply
          // window. If Qwen paints an error bubble instead of a reply, the same prompt
          // is re-sent after a cooldown and the cursor stays put, so nothing is lost.
          if (isOnQwen) {
            const mayProceed = await watchQwenReplyWindow(ta, promptText, attachments);
            if (!mayProceed) break; // user stopped the queue
          }

          cursor += 1;
          const loopChatId = getChatId();
          const toSave = { [`queueCursor_${loopChatId}`]: cursor };
          if (tabId) {
            toSave[`queueCursor_${tabId}`] = cursor;
          }
          await chrome.storage.local.set(toSave);
          
          // Gap wait delay
          const gapMs = gapTimeSec * 1000;
          await workerTimeout(gapMs);
        } else {
          console.warn("OmniAI Assistant: Send failed to clear input, retrying...");
          await workerTimeout(2000);
        }

      } catch(err) {
        console.error("OmniAI Assistant Loop Error:", err);
        await workerTimeout(2000);
      }
    }

    console.log("OmniAI Assistant: Automation loop stopped.");
    // Clear loop status
    running = false;
    syncKeepAliveState();
  }

  // ===== MESSAGING LISTENERS =====
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      if (msg.type === "getStatus") {
        sendResponse({
          ok: true,
          running: running,
          cursor: cursor,
          total: queue.length,
          queue: queue,
          autoSendEnabled: autoSendEnabled
        });
        return;
      }
      
      if (msg.type === "start") {
        queue = msg.queue || [];
        cursor = msg.cursor || 0;
        quietTimeSec = msg.quietTime || 1;
        gapTimeSec = msg.gapTime || 1;
        if (msg.errorCooldownSec !== undefined) {
          const v = parseFloat(msg.errorCooldownSec);
          if (!isNaN(v) && v > 0) qwenErrorCooldownSec = v;
        }
        if (msg.errorMaxRetries !== undefined) {
          const v = parseInt(msg.errorMaxRetries, 10);
          if (!isNaN(v) && v >= 1) qwenErrorMaxRetries = v;
        }
        consecutiveQwenFailures = 0;
        
        // Save queue by chatId for crash recovery
        const startChatId = getChatId();
        chrome.storage.local.set({ 
          [`promptQueue_${startChatId}`]: queue,
          [`queueCursor_${startChatId}`]: cursor
        });

        if (!running) {
          running = true;
          syncKeepAliveState();
          runAutomationLoop();
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "getChatId") {
        sendResponse({ ok: true, chatId: getChatId() });
        return;
      }

      if (msg.type === "INSERT_DRAFT") {
        const ta = findTextarea() || currentTextarea;
        if (ta && msg.text) {
          setNativeValue(ta, msg.text);
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: "Prompt textarea not found" });
        }
        return;
      }

      if (msg.type === "stop") {
        running = false;
        syncKeepAliveState();
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "setCursor") {
        cursor = msg.cursor || 0;
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "updateQueue") {
        queue = msg.queue || [];
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "updatePacing") {
        quietTimeSec = msg.quietTime || 1;
        gapTimeSec = msg.gapTime || 1;
        if (msg.errorCooldownSec !== undefined) {
          const v = parseFloat(msg.errorCooldownSec);
          if (!isNaN(v) && v > 0) qwenErrorCooldownSec = v;
        }
        if (msg.errorMaxRetries !== undefined) {
          const v = parseInt(msg.errorMaxRetries, 10);
          if (!isNaN(v) && v >= 1) qwenErrorMaxRetries = v;
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "lazyCopy") {
        Promise.resolve()
          .then(() => performLazyCopy(msg.options || {}))
          .then((res) => {
            if (res && res.ok && res.text) {
              try {
                navigator.clipboard.writeText(res.text).catch(() => {});
              } catch(e) {}
            }
            try {
              sendResponse({
                ok: res?.ok,
                text: res?.text,
                title: res?.title || getChatTitle(),
                replyCount: res?.replyCount,
                trimmedCount: res?.trimmedCount,
                reasoningRemovedCount: res?.reasoningRemovedCount,
                error: res?.error
              });
            } catch(e) {}
          })
          .catch((err) => {
            try { sendResponse({ ok: false, error: err?.message || String(err) }); } catch(e) {}
          });
        return true;
      }

      if (msg.type === "applySettings") {
        qwenCounterEnabled = msg.qwenCounterEnabled;
        draftSaverEnabled = msg.draftSaverEnabled;
        if (msg.draftIgnoredKeywords !== undefined) {
          draftIgnoredKeywords = msg.draftIgnoredKeywords;
          pruneDrafts();
        }
        autoSendEnabled = msg.qwenAutoSendEnabled;
        scrollBottomEnabled = msg.scrollBottomEnabled;
        claudeEnterDisable = msg.claudeEnterDisable === true;
        const oldTheme = qwenThemeEnabled;
        qwenThemeEnabled = msg.qwenThemeEnabled;
        
        // If auto-send was just enabled, check immediately for text to send
        if (autoSendEnabled) {
          autoSendPending = true;
          runAutoSendCheck();
        } else {
          autoSendPending = false;
          autoSendWaiting = false;
        }
        syncKeepAliveState();
        
        if (isOnQwen) {
          if (qwenCounterEnabled) updateQwenCounter();
          else hideQwenCounter();

          toggleScrollButton(scrollBottomEnabled);
          
          chrome.storage.sync.get("qwenCustomColors", (storage) => {
            qwenCustomColors = storage.qwenCustomColors || [];
            updateDynamicBrandColors(qwenCustomColors);
            if (qwenThemeEnabled) {
              applyClassicThemeState(true, true);
            } else if (oldTheme !== qwenThemeEnabled) {
              applyClassicThemeState(false);
            }
            sendResponse({ ok: true });
          });
          return true; // Keep message channel open for async response
        } else {
          sendResponse({ ok: true });
          return;
        }
      }
    } catch(err) {
      sendResponse({ ok: false, error: err.message });
    }
  });

  // ===== SYSTEM MONITORING INITIALIZATION =====
  function startObservers() {
    try {
      // 1. Auto-Send mutation observer (all sites)
      let autoSendThrottle = null;
      const autoSendObserver = new MutationObserver(() => {
        if (autoSendThrottle) clearTimeout(autoSendThrottle);
        autoSendThrottle = setTimeout(runAutoSendCheck, 500);
      });
      autoSendObserver.observe(document.documentElement, {
        childList: true,
        subtree: true
      });

      // 3. Qwen-specific observer (Counter & Scroll Button)
      if (isOnQwen) {
        let throttleTimeout = null;
        qwenCounterObserver = new MutationObserver(() => {
          if (throttleTimeout) clearTimeout(throttleTimeout);
          throttleTimeout = setTimeout(() => {
            if (qwenCounterEnabled) updateQwenCounter();
            if (scrollBottomEnabled) {
              injectScrollButton();
              runInitialAutoScrollCheck();
            }
          }, 500);
        });
        qwenCounterObserver.observe(document.documentElement, {
          childList: true,
          subtree: true
        });
      }
    } catch(e) {
      console.warn("OmniAI Assistant Observer init failed:", e);
    }
  }

  function updateDynamicBrandColors(customColors) {
    let brandColor = "#5048c6"; // default classic purple
    if (customColors && customColors.length > 0) {
      const primaryMapping = customColors.find(c => c.from && c.from.trim().toLowerCase() === '#0a28f0');
      if (primaryMapping && primaryMapping.to) {
        brandColor = primaryMapping.to.trim();
      }
    }
    
    let styleEl = document.getElementById('omniai-dynamic-brand-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'omniai-dynamic-brand-style';
      document.head.appendChild(styleEl);
    }
    
    styleEl.textContent = `
      .omniai-classic-theme-active, 
      .omniai-classic-theme-active html, 
      .omniai-classic-theme-active body {
        --qwen-brand-color: ${brandColor} !important;
        --qwen-primary-color: ${brandColor} !important;
        --qwen-color-primary: ${brandColor} !important;
        --brand-color: ${brandColor} !important;
        --primary-color: ${brandColor} !important;
        --color-primary: ${brandColor} !important;
        --color-brand: ${brandColor} !important;
        --primary: ${brandColor} !important;
        --brand: ${brandColor} !important;
        --ant-primary-color: ${brandColor} !important;
        --ant-primary-6: ${brandColor} !important;
        
        --btn-brandprimary-fill: ${brandColor} !important;
        --btn-brandprimary-fill-hover: ${brandColor} !important;
        --btn-brandprimary-fill-clicked: ${brandColor} !important;
        --btn-brandprimary-border: ${brandColor} !important;
        --btn-brandprimary-border-hover: ${brandColor} !important;
        --btn-brandprimary-border-clicked: ${brandColor} !important;
        --border-brand: ${brandColor} !important;
        --border-brand-hover: ${brandColor} !important;
        --bg-brand: ${brandColor} !important;
        --bg-brand-hover: ${brandColor} !important;
        --text-brand: ${brandColor} !important;
        --text-brand-hover: ${brandColor} !important;
      }
    `;
  }

  function getQwenScrollContainer() {
    if (!isOnQwen) return window;

    // 1. Known Qwen main chat container selectors
    const mainSelectors = [
      '.chat-layout-content',
      '.chat-messages-container',
      '.chat-messages',
      '.chat-container',
      '[class*="chat-layout-content"]',
      '[class*="chat-messages"]',
      'main'
    ];

    for (const selector of mainSelectors) {
      const el = document.querySelector(selector);
      if (el && el.clientHeight > 200 && el.scrollHeight > el.clientHeight + 10) {
        const style = window.getComputedStyle(el);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflow === 'auto' || style.overflow === 'scroll') {
          return el;
        }
      }
    }

    // 2. Search parent chain of the input container (excluding sidebars & code blocks)
    const inputEl = document.querySelector('.chat-layout-input-container, .message-input-wrapper, #message-input-container');
    if (inputEl) {
      let parent = inputEl.parentElement;
      while (parent && parent !== document.body && parent !== document.documentElement) {
        if (!parent.closest('[class*="sidebar"], [class*="sidepanel"], pre, code') &&
            parent.clientHeight > 200 && parent.scrollHeight > parent.clientHeight + 10) {
          const style = window.getComputedStyle(parent);
          if (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflow === 'auto' || style.overflow === 'scroll') {
            return parent;
          }
        }
        parent = parent.parentElement;
      }
    }

    // 3. Fallback: Search any large scrollable div on page (ignoring sidebars and code blocks)
    const allDivs = document.querySelectorAll('main, div');
    for (const el of allDivs) {
      if (el.closest('pre, code, [class*="sidebar"], [class*="sidepanel"], [class*="code-block"]')) continue;
      if (el.clientHeight > 250 && el.scrollHeight > el.clientHeight + 20) {
        const style = window.getComputedStyle(el);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
          return el;
        }
      }
    }

    return window;
  }

  function scrollToBottomQwen() {
    // 1. Scroll last message element into view
    try {
      const messages = document.querySelectorAll('[class*="message-item"], [class*="chat-message"], [class*="message-wrapper"], [class*="markdown-body"]');
      if (messages && messages.length > 0) {
        const lastMsg = messages[messages.length - 1];
        lastMsg.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    } catch(e) {}

    // 2. Scroll container
    try {
      const container = getQwenScrollContainer();
      if (container && container !== window && typeof container.scrollTo === 'function') {
        container.scrollTo({ top: container.scrollHeight + 999999, behavior: 'smooth' });
        container.scrollTop = container.scrollHeight + 999999;
      }
    } catch(e) {}

    // 3. Scroll window
    try {
      window.scrollTo({ top: document.body.scrollHeight || document.documentElement.scrollHeight, behavior: 'smooth' });
    } catch(e) {}
  }

  function showOmniToast(text) {
    try {
      let toast = document.getElementById('omniai-toast-notice');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'omniai-toast-notice';
        toast.style.cssText = 'position:fixed;bottom:80px;right:20px;z-index:9999999;background:rgba(30,30,40,0.92);color:#fff;padding:8px 14px;border-radius:20px;font-size:12px;font-weight:500;box-shadow:0 4px 14px rgba(0,0,0,0.3);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);transition:opacity 0.25s ease, transform 0.25s ease;opacity:0;pointer-events:none;transform:translateY(10px);font-family:system-ui, -apple-system, sans-serif;';
        document.body.appendChild(toast);
      }
      toast.textContent = text;
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
      if (toast._timer) clearTimeout(toast._timer);
      toast._timer = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
      }, 1200);
    } catch(e) {}
  }

  function updateScrollButtonVisibility() {
    const btn = document.querySelector('#message-input-container .scroll-down-button, button.scroll-down-button') || document.getElementById('omniai-scroll-bottom');
    if (!btn) return;
    if (!scrollBottomEnabled || !isOnQwen) {
      btn.classList.remove('omniai-visible');
      btn.style.display = 'none';
      return;
    }

    // Dynamically align X-center right above Qwen's send button
    try {
      const sendBtn = document.querySelector('button.send-button, [class*="send-button"], .chat-prompt-send-button button, button[aria-label*="Send"], form button[type="submit"]') ||
                      document.querySelector('textarea, [contenteditable="true"]')?.closest('form, div[class*="input"], div[class*="wrapper"]')?.querySelector('button');
      if (sendBtn) {
        const sendRect = sendBtn.getBoundingClientRect();
        if (sendRect.width > 0 && sendRect.height > 0) {
          const rightOffset = window.innerWidth - sendRect.right;
          const centerX = rightOffset + (sendRect.width / 2) - 15;
          const bottomY = window.innerHeight - sendRect.top - 24;
          btn.style.position = 'fixed';
          btn.style.right = centerX + 'px';
          btn.style.bottom = bottomY + 'px';
          btn.style.left = 'auto';
          btn.style.transform = 'none';
        }
      }
    } catch(e) {}

    const container = getQwenScrollContainer();
    let isNearBottom = false;
    if (container === window) {
      const scrollPos = window.scrollY || document.documentElement.scrollTop;
      const maxScroll = (document.body.scrollHeight || document.documentElement.scrollHeight) - window.innerHeight;
      isNearBottom = (maxScroll - scrollPos) < 60;
    } else if (container) {
      const maxScroll = container.scrollHeight - container.clientHeight;
      isNearBottom = (maxScroll - container.scrollTop) < 60;
    }

    if (isNearBottom) {
      btn.classList.remove('omniai-visible');
    } else {
      btn.style.display = 'inline-flex';
      btn.classList.add('omniai-visible');
    }
  }

  function attachQwenScrollListener() {
    const container = getQwenScrollContainer();
    if (!container) return;
    
    if (container === window) {
      if (!window._omniaiScrollBound) {
        window._omniaiScrollBound = true;
        window.addEventListener('scroll', updateScrollButtonVisibility, { passive: true });
      }
    } else {
      if (!container.dataset.omniaiScrollBound) {
        container.dataset.omniaiScrollBound = 'true';
        container.addEventListener('scroll', updateScrollButtonVisibility, { passive: true });
      }
    }
  }

  function injectScrollButton() {
    if (!isOnQwen) return;
    
    // Remove legacy floating bottom button if present
    const oldFloating = document.getElementById('omniai-scroll-bottom');
    if (oldFloating) oldFloating.remove();

    if (!scrollBottomEnabled) {
      const injectedBtn = document.querySelector('.omniai-injected-scroll-btn');
      if (injectedBtn) injectedBtn.style.display = 'none';
      return;
    }

    // 1. Find or create Qwen's message-input-container div
    let container = document.getElementById('message-input-container') || document.querySelector('.chat-message-input-fixed-container');
    
    if (!container) {
      const targetWrapper = document.querySelector('.chat-message-input-fixed') ||
                            document.querySelector('.message-input-wrapper') ||
                            document.querySelector('.chat-layout-input-container') ||
                            findTextarea()?.closest('form, div[class*="input"], div[class*="wrapper"]');
      if (targetWrapper) {
        container = document.createElement('div');
        container.className = 'chat-message-input-fixed-container';
        container.id = 'message-input-container';
        targetWrapper.insertBefore(container, targetWrapper.firstChild);
      }
    }

    // 2. Check if Qwen's scroll-down-button or an injected button already exists
    let btn = document.querySelector('.scroll-down-button');
    if (!btn && container) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scroll-down-button omniai-injected-scroll-btn';
      btn.setAttribute('aria-label', 'Scroll down');
      btn.title = 'Scroll to bottom (Ctrl + Alt + S)';
      btn.innerHTML = `
        <span role="img" class="anticon scroll-down-button-icon">
          <svg width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false" class="">
            <use xlink:href="#icon-line-arrow-down"></use>
            <polyline points="6 9 12 15 18 9" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </span>
      `;
      container.appendChild(btn);
    }

    if (btn) {
      btn.title = 'Scroll to bottom (Ctrl + Alt + S)';
      if (!btn.dataset.omniaiListener) {
        btn.dataset.omniaiListener = 'true';
        btn.addEventListener('click', () => {
          scrollToBottomQwen();
        });
      }
    }

    attachQwenScrollListener();
    updateScrollButtonVisibility();
    runInitialAutoScrollCheck();
  }

  let initialAutoScrollDone = false;
  let initialAutoScrollAttempts = 0;

  function runInitialAutoScrollCheck() {
    if (initialAutoScrollDone || !scrollBottomEnabled || !isOnQwen) return;

    // Scroll-to-bottom is for CONVERSATIONS. A project folder (/p/{id}) is a list of
    // chats, and getQwenScrollContainer()'s last-resort "any large scrollable div"
    // scan happily returns that list — so this used to dump you at the oldest chats
    // on every project page. Never auto-scroll anywhere but a real chat.
    if (!isQwenConversationPage()) {
      initialAutoScrollDone = true;
      return;
    }

    // Wait until message elements are present in the DOM
    const messages = document.querySelectorAll('[class*="message-item"], [class*="chat-message"], [class*="message-wrapper"], [class*="markdown-body"]');
    if (messages.length === 0) {
      initialAutoScrollAttempts++;
      if (initialAutoScrollAttempts > 20) {
        initialAutoScrollDone = true; // Give up after 10 seconds if empty chat
      }
      return;
    }

    initialAutoScrollDone = true;
    
    const container = getQwenScrollContainer();
    let isNearBottom = false;
    if (container === window) {
      const scrollPos = window.scrollY || document.documentElement.scrollTop;
      const maxScroll = (document.body.scrollHeight || document.documentElement.scrollHeight) - window.innerHeight;
      isNearBottom = (maxScroll - scrollPos) < 60;
    } else if (container) {
      const maxScroll = container.scrollHeight - container.clientHeight;
      isNearBottom = (maxScroll - container.scrollTop) < 60;
    }

    if (!isNearBottom) {
      scrollToBottomQwen();
      // Second pass to ensure layout shifts from images/math rendering don't leave page partially scrolled
      setTimeout(scrollToBottomQwen, 350);
    }
  }

  function toggleScrollButton(show) {
    scrollBottomEnabled = show;
    if (show && isOnQwen) {
      injectScrollButton();
    } else {
      const btn = document.querySelector('.scroll-down-button') || document.getElementById('omniai-scroll-bottom');
      if (btn) btn.style.display = 'none';
    }
  }

  function initDraftForTextarea(textarea) {
    if (!textarea) return;
    currentTextarea = textarea;
    restoreDraft(textarea);
    initDraftSaver(textarea);
    let autoSendInputTimer = null;
    textarea.addEventListener('input', () => {
      if (autoSendEnabled) {
        if (autoSendInputTimer) clearTimeout(autoSendInputTimer);
        autoSendInputTimer = setTimeout(runAutoSendCheck, 400);
      }
    });
  }

  function watchForTextarea() {
    const observer = new MutationObserver(() => {
      const ta = findTextarea();
      if (ta) {
        initDraftForTextarea(ta);
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 15000);
  }

  function startTextareaWatcher() {
    const obs = new MutationObserver(() => {
      const ta = findTextarea();
      if (ta && ta !== currentTextarea) {
        initDraftForTextarea(ta);
      }
    });
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }

  // ===== QWEN TAB TITLE MANAGER =====
  // Why the old version failed: Qwen's SPA hydrates and then writes
  // document.title = "Qwen Chat" — which landed AFTER our one-shot attempts
  // (immediate + 2500ms) and wiped them. So we now resolve the name and then
  // HOLD it by suppressing the page's own document.title writes in the MAIN
  // world (interceptor.js), instead of fighting the DOM with observers.
  function getQwenPageInfo() {
    if (!isOnQwen) return null;
    const path = window.location.pathname;

    // Project chat: /p/{pid}/c/{cid}
    const projChatMatch = path.match(/^\/p\/([a-zA-Z0-9_-]+)\/c\/([a-zA-Z0-9_-]+)/);
    if (projChatMatch) {
      return { type: 'chat', id: projChatMatch[2], projectId: projChatMatch[1] };
    }

    // Standard chat: /c/{id}
    const chatMatch = path.match(/^\/c\/([a-zA-Z0-9_-]+)/);
    if (chatMatch) {
      return { type: 'chat', id: chatMatch[1] };
    }

    // Standard project: /p/{id}
    const projMatch = path.match(/^\/p\/([a-zA-Z0-9_-]+)/);
    if (projMatch) {
      return { type: 'project', id: projMatch[1] };
    }

    return null;
  }

  // Unique key per route, so a cached/locked title can never leak across pages
  function getQwenPageKey() {
    const info = getQwenPageInfo();
    if (!info) return null;
    if (info.type === 'chat' && info.projectId) return `pc:${info.projectId}:${info.id}`;
    return (info.type === 'chat' ? 'c:' : 'p:') + info.id;
  }

  // Qwen's `icon` field is EITHER an emoji ("icon=🎨") OR an SVG ref
  // ("icon=icon-line-folder-01&style=violet-500"). Only emoji belong in a tab title.
  function qwenIconToEmoji(raw) {
    const s = String(raw || '').trim().replace(/^icon\s*=\s*/i, '');
    if (!s) return '';
    if (/^icon-line-/i.test(s) || /&style=/i.test(s)) return '';
    try {
      return /\p{Extended_Pictographic}/u.test(s) ? s : '';
    } catch (e) {
      return /[\u2600-\u27BF\u2B00-\u2BFF]/.test(s) ? s : '';
    }
  }

  // "🍨" + "GHIBLI HOURS" -> "🍨GHIBLI HOURS"
  // Names that already start with their own emoji are left alone (no "🔖📌Verdnox…")
  function qwenBuildTitle(name, icon) {
    const clean = String(name || '').trim();
    if (!clean) return '';
    const emoji = qwenIconToEmoji(icon);
    if (!emoji) return clean;
    let nameHasEmoji = false;
    try {
      nameHasEmoji = /\p{Extended_Pictographic}/u.test(Array.from(clean)[0] || '');
    } catch (e) {}
    return nameHasEmoji ? clean : emoji + clean;
  }

  // Content scripts get their OWN Document.prototype (isolated world), so our
  // writes below are unaffected by the MAIN-world setter patch in interceptor.js.
  function qwenWriteTitle(value) {
    try { document.title = value; } catch (e) {}
  }

  // Tell the MAIN world to start/stop swallowing the page's document.title writes.
  function qwenArmTitleLock(title) {
    try { window.postMessage({ type: 'OMNIAI_TITLE_LOCK', title: title || null }, '*'); } catch (e) {}
  }

  // Claim the tab title for the current route and hold it.
  function setQwenTitle(pageKey, value) {
    if (!value || !pageKey) return;
    qwenTitleLockedKey = pageKey;
    qwenTitleLockedValue = value;
    qwenArmTitleLock(value);
    if (document.title !== value) qwenWriteTitle(value);
  }

  function releaseQwenTitleLock() {
    if (!qwenTitleLockedValue && !qwenTitleLockedKey) return;
    qwenTitleLockedValue = null;
    qwenTitleLockedKey = null;
    qwenArmTitleLock(null);
  }

  // GET /api/v2/projects/{id} -> data.name (+ data.icon)
  async function fetchQwenProjectTitle(projectId) {
    const urls = [`/api/v2/projects/${projectId}`, `/api/v1/projects/${projectId}`];
    for (const u of urls) {
      try {
        const res = await fetch(u, { credentials: 'include', headers: { Accept: 'application/json' } });
        if (!res || !res.ok) continue;
        const json = await res.json();
        const d = json && (json.data || json);
        const title = d && qwenBuildTitle(d.name, d.icon);
        if (title) return title;
      } catch (e) {}
    }
    // Last resort: the full project list (also rescues deleted/edge-case ids)
    try {
      const res = await fetch('/api/v2/projects/', { credentials: 'include', headers: { Accept: 'application/json' } });
      if (res && res.ok) {
        const json = await res.json();
        const list = (json && (json.data || json)) || [];
        const hit = Array.isArray(list) ? list.find(p => p && p.id === projectId) : null;
        const title = hit && qwenBuildTitle(hit.name, hit.icon);
        if (title) return title;
      }
    } catch (e) {}
    return '';
  }

  function cacheQwenTitle(pageKey, title) {
    qwenTitleCache.set(pageKey, title);
    try {
      chrome.storage.local.set({ ['qwenTitle2_' + pageKey]: { v: title, t: Date.now() } });
    } catch (e) {}
  }

  async function readCachedQwenTitle(pageKey) {
    try {
      const k = 'qwenTitle2_' + pageKey;
      const stored = await chrome.storage.local.get([k]);
      const rec = stored && stored[k];
      if (!rec) return '';
      const title = typeof rec === 'string' ? rec : rec.v;   // tolerate old shape
      const ts = typeof rec === 'string' ? 0 : (rec.t || 0);
      if (!title || !ts || (Date.now() - ts) > QWEN_TITLE_TTL_MS) return '';
      return title;
    } catch (e) { return ''; }
  }

  async function resolveQwenTitleOnce() {
    if (!isOnQwen || !qwenTabTitleEnabled) return;
    const pageInfo = getQwenPageInfo();
    if (!pageInfo) return;
    const pageKey = getQwenPageKey();
    const targetId = pageInfo.id;

    // 1. In-memory cache (0ms instant)
    if (qwenTitleCache.has(pageKey)) {
      setQwenTitle(pageKey, qwenTitleCache.get(pageKey));
      return;
    }

    // 2. Storage local cache (fast async, TTL-checked)
    const cached = await readCachedQwenTitle(pageKey);
    if (cached) {
      qwenTitleCache.set(pageKey, cached);
      setQwenTitle(pageKey, cached);
      return;
    }

    // 3. Network — exact endpoints from the user's Network tab:
    //    chat    /c/{id}         -> /api/v2/chats/{id}  -> data.title
    //    project /p/{id}         -> /api/v2/projects/{id} -> data.name + data.icon
    try {
      if (pageInfo.type === 'chat') {
        const urls = [
          `/api/v2/chats/${targetId}?direction=up&limit=6`,
          `/api/v2/chats/${targetId}?direction=up&limit=1`,
          `/api/v2/chats/${targetId}`,
          `/api/v1/chats/${targetId}`
        ];
        for (const u of urls) {
          try {
            const res = await fetch(u, { credentials: 'include', headers: { Accept: 'application/json' } });
            if (res && res.ok) {
              const json = await res.json();
              const title = (json?.data?.title || json?.title || '').trim();
              if (title) {
                cacheQwenTitle(pageKey, title);
                if (getQwenPageKey() === pageKey) setQwenTitle(pageKey, title);
                return;
              }
            }
          } catch (e) {}
        }
        // Project chat with no chat title yet -> fall back to the folder name
        if (pageInfo.projectId) {
          const projTitle = await fetchQwenProjectTitle(pageInfo.projectId);
          if (projTitle) {
            cacheQwenTitle(pageKey, projTitle);
            if (getQwenPageKey() === pageKey) setQwenTitle(pageKey, projTitle);
            return;
          }
        }
      } else {
        const title = await fetchQwenProjectTitle(targetId);
        if (title) {
          cacheQwenTitle(pageKey, title);
          if (getQwenPageKey() === pageKey) setQwenTitle(pageKey, title);
          return;
        }
      }
    } catch (e) {}
  }

  let qwenTitleInitDone = false;
  // Bounded retries: covers slow SPA hydration + the HTML parser writing the real
  // <title> after we ran at document_start. Stops completely after the last one.
  const QWEN_TITLE_RETRY_DELAYS = [0, 700, 1800, 3500, 6000];
  async function initQwenTitleOnce() {
    if (qwenTitleInitDone) return;
    qwenTitleInitDone = true;
    for (const delay of QWEN_TITLE_RETRY_DELAYS) {
      if (delay) await new Promise(r => setTimeout(r, delay));
      if (!qwenTabTitleEnabled) { releaseQwenTitleLock(); return; }
      // Resolves on the first pass, then just re-asserts (setQwenTitle re-writes
      // only if document.title drifted) — a handful of writes, then silence.
      await resolveQwenTitleOnce();
    }
  }


  let lastObservedPath = window.location.pathname;
  function startSpaUrlWatcher() {
    setInterval(() => {
      if (window.location.pathname !== lastObservedPath) {
        lastObservedPath = window.location.pathname;
        initialAutoScrollDone = false;
        initialAutoScrollAttempts = 0;
        // Route changed in-app -> re-claim the tab title for the new route
        if (isOnQwen) {
          releaseQwenTitleLock();
          if (qwenTabTitleEnabled) resolveQwenTitleOnce();
          // Landing on a project folder via in-app navigation -> land at the top too
          if (isQwenProjectFolder()) initQwenProjectScrollReset();
        }
        const ta = findTextarea();
        if (ta) {
          restoreDraft(ta);
        }
      }
    }, 1000);
  }

  // ==============================================================================
  // CHATGPT MODEL REVEAL IN DISCLAIMER FOOTER
  // ==============================================================================
  function initChatGPTModelDisclaimer() {
    if (!isOnChatGPT) return;

    // Default known official internal titles from ChatGPT catalog
    const chatgptOfficialTitles = {
      'gpt-5-6': 'GPT-5.6 Luna',
      'gpt-5.6-terra-wm': 'GPT-5.6 Terra',
      'gpt-5.6-luna-wm': 'GPT-5.6 Luna',
      'gpt-5-6-mini': 'GPT-5.6 Luna',
      'gpt-5-6-t-mini': 'GPT-5.6 Luna (Thinking)',
      'gpt-5-6-t-mini-mini': 'GPT-5.6 Luna (Mini)',
      'gpt-5-5': 'GPT-5.5',
      'gpt-5.5-wm': 'GPT-5.5',
      'gpt-5-4-t-mini': 'GPT-5.4 Thinking Mini',
      'gpt-5-3-mini': 'GPT-5.3 Mini',
      'gpt-4o': 'GPT-4o',
      'gpt-4o-mini': 'GPT-4o mini',
      'o1': 'o1',
      'o3': 'o3',
      'o3-mini': 'o3-mini'
    };

    let activeModelSlug = 'gpt-5-6'; // Default latest ChatGPT model
    let isThinkingActive = false;
    let lastCheckedPath = location.pathname;

    // Restore last known model slug for this conversation or session if available
    try {
      const saved = sessionStorage.getItem(`omniai_chatgpt_model_${location.pathname}`) ||
                    sessionStorage.getItem('omniai_chatgpt_last_model');
      if (saved && saved !== 'auto') activeModelSlug = saved;
    } catch(e) {}

    function getActiveTitle() {
      if (isThinkingActive && (activeModelSlug === 'gpt-5-6' || activeModelSlug === 'gpt-5-6-t-mini' || activeModelSlug === 'auto')) {
        return 'GPT-5.6 Luna (Thinking)';
      }
      if (activeModelSlug === 'gpt-5-6-t-mini') {
        return 'GPT-5.6 Luna (Thinking)';
      }
      if (activeModelSlug === 'auto') {
        return isThinkingActive ? 'GPT-5.6 Luna (Thinking)' : 'GPT-5.6 Luna';
      }
      return chatgptOfficialTitles[activeModelSlug] || activeModelSlug;
    }

    function checkThinkButtonInDom() {
      const btns = document.querySelectorAll('button');
      for (const btn of btns) {
        const txt = (btn.textContent || '').trim();
        if (txt.includes('Think')) {
          const ariaPressed = btn.getAttribute('aria-pressed');
          if (ariaPressed === 'true') return true;
          if (ariaPressed === 'false') return false;
          const dataState = btn.getAttribute('data-state');
          if (dataState === 'on' || dataState === 'active') return true;
          if (dataState === 'off') return false;
          const cls = btn.className || '';
          if (cls.includes('bg-token-main-surface-secondary') || cls.includes('text-token-text-primary')) {
            return true;
          }
        }
      }
      return null;
    }

    // Instant click detection for the Think pill in the composer
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn && (btn.textContent || '').includes('Think')) {
        setTimeout(() => {
          const domState = checkThinkButtonInDom();
          if (domState !== null) {
            isThinkingActive = domState;
          } else {
            isThinkingActive = !isThinkingActive;
          }
          if (isThinkingActive && activeModelSlug === 'gpt-5-6') {
            activeModelSlug = 'gpt-5-6-t-mini';
          } else if (!isThinkingActive && activeModelSlug === 'gpt-5-6-t-mini') {
            activeModelSlug = 'gpt-5-6';
          }
          applyDisclaimerUpdate();
        }, 50);
      }
    }, true);

    // Listen for model messages from interceptor.js (catalog & active model updates)
    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'OMNIAI_CHATGPT_MODEL_DATA') {
        if (event.data.action === 'catalog' && event.data.models) {
          delete event.data.models['auto']; // Never import "Auto"
          Object.assign(chatgptOfficialTitles, event.data.models);
          applyDisclaimerUpdate();
        } else if (event.data.action === 'active_model' && event.data.modelSlug) {
          if (event.data.modelSlug !== 'auto') {
            activeModelSlug = event.data.modelSlug;
          }
          if (typeof event.data.isThinking === 'boolean') {
            isThinkingActive = event.data.isThinking;
          }
          if (activeModelSlug === 'gpt-5-6-t-mini') {
            isThinkingActive = true;
          }
          try {
            sessionStorage.setItem(`omniai_chatgpt_model_${location.pathname}`, activeModelSlug);
            sessionStorage.setItem('omniai_chatgpt_last_model', activeModelSlug);
          } catch(e) {}
          applyDisclaimerUpdate();
        }
      }
    });

    function applyDisclaimerUpdate() {
      if (location.pathname !== lastCheckedPath) {
        lastCheckedPath = location.pathname;
        try {
          const saved = sessionStorage.getItem(`omniai_chatgpt_model_${location.pathname}`);
          if (saved && saved !== 'auto') activeModelSlug = saved;
        } catch(e) {}
      }

      // Check DOM Think button state if available
      const domThink = checkThinkButtonInDom();
      if (domThink !== null) {
        isThinkingActive = domThink;
      }

      const disclaimer = document.querySelector('[data-testid="thread-disclaimer"]');
      if (!disclaimer) return;

      const title = getActiveTitle();
      if (!title || title.toLowerCase() === 'auto') return;

      const walker = document.createTreeWalker(disclaimer, NodeFilter.SHOW_TEXT, null, false);
      let node;
      while ((node = walker.nextNode())) {
        const val = node.nodeValue;
        if (val && val.includes('can make mistakes')) {
          const updated = val.replace(/^(?:ChatGPT|Auto|[\w\.\-\s\(\)]+?)\s+(can make mistakes.*)$/i, `${title} $1`);
          if (node.nodeValue !== updated) {
            node.nodeValue = updated;
          }
          disclaimer.setAttribute('title', `Active Model: ${title} (${activeModelSlug})`);
          break;
        }
      }
    }

    // Observe footer/disclaimer re-renders by React
    const observer = new MutationObserver(() => {
      applyDisclaimerUpdate();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });

    applyDisclaimerUpdate();

    window.addEventListener('popstate', () => {
      setTimeout(applyDisclaimerUpdate, 300);
    });
  }

  function initDOM() {
    chrome.runtime.sendMessage({ action: "getTabId" }, (response) => {
      if (response && response.tabId) {
        tabId = response.tabId;
      }
      
      // Read synced settings
      chrome.storage.sync.get({
        qwenCounterEnabled: true,
        qwenTabTitleEnabled: true,
        draftSaverEnabled: true,
        draftIgnoredKeywords: "Ready?, veo, ok, hi, hello",
        qwenThemeEnabled: true,
        scrollBottomEnabled: true,
        claudeEnterDisable: true,
        qwenCustomColors: [
          { from: '#0a28f0', to: '#5048c6' },
          { from: '#0025e6', to: '#3e37ad' }
        ]
      }, async (settings) => {
        qwenCounterEnabled = settings.qwenCounterEnabled;
        qwenTabTitleEnabled = settings.qwenTabTitleEnabled !== false;
        draftSaverEnabled = settings.draftSaverEnabled;
        draftIgnoredKeywords = settings.draftIgnoredKeywords || "Ready?, veo, ok, hi, hello";
        qwenThemeEnabled = settings.qwenThemeEnabled;
        scrollBottomEnabled = settings.scrollBottomEnabled;
        claudeEnterDisable = settings.claudeEnterDisable === true;
        qwenCustomColors = settings.qwenCustomColors;

        if (isOnQwen) {
          initQwenTitleOnce();
        }
        if (isOnChatGPT) {
          initChatGPTModelDisclaimer();
        }
        
        // Load Auto-Send dynamically per tab, default to false
        autoSendEnabled = settings.qwenAutoSendEnabled === true;
        if (tabId) {
          const local = await chrome.storage.local.get(`autoSend_${tabId}`);
          if (local[`autoSend_${tabId}`] !== undefined) {
            autoSendEnabled = local[`autoSend_${tabId}`];
          }
        }
      
      const textarea = findTextarea();
      if (textarea) {
        initDraftForTextarea(textarea);
      } else {
        watchForTextarea();
      }
      startTextareaWatcher();
      startSpaUrlWatcher();
      setupGlobalSendDraftHandlers();
      if (!ctrlEnterRegistered) {
        ctrlEnterRegistered = true;
        document.addEventListener('keydown', (e) => {
          if (e.isTrusted === false) return;
          if (!claudeEnterDisable) return;
          if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey) return;
          const ta = findTextarea();
          if (!ta) return;
          try {
            if (!(ta === e.target || ta.contains(e.target))) return;
          } catch (err) { return; }
          e.preventDefault();
          e.stopImmediatePropagation();
          // v4.20.3 used execCommand('insertLineBreak') first. It reports
          // success but drops a raw "\n" text node that ProseMirror parses
          // as a plain space, so Enter looked like a spacebar. Native
          // Shift+Enter is proven to make a real break (see backend-api
          // payloads with "im good\nwhat about you?"), so replay the
          // keystroke as a synthetic Shift+Enter FIRST and only fall back
          // to insertText if no break appeared.
          const target = e.target;
          const snapEditor = ta;
          const snapBefore = (() => {
            try {
              return snapEditor.querySelectorAll('p, br').length + '|' + (snapEditor.innerText || '').length;
            } catch (err) { return ''; }
          })();
          try {
            const synth = new KeyboardEvent('keydown', {
              key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
              shiftKey: true, bubbles: true, cancelable: true
            });
            target.dispatchEvent(synth);
          } catch (err) {}
          setTimeout(() => {
            try {
              const after = snapEditor.querySelectorAll('p, br').length + '|' + (snapEditor.innerText || '').length;
              if (after !== snapBefore) return; // break landed, done
              // Synthetic was ignored: insert a newline through the input
              // pipeline. ProseMirror splits the block on "\n", giving a
              // real visible line gap (same as pasting multi-line text).
              try {
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0 && snapEditor.contains(sel.anchorNode)) {
                  document.execCommand('insertText', false, '\n');
                } else {
                  snapEditor.focus();
                  document.execCommand('insertText', false, '\n');
                }
              } catch (err2) {}
            } catch (err) {}
          }, 100);
        }, { capture: true });
        document.addEventListener('keydown', (e) => {
          if (e.isTrusted === false) return;
          if (!claudeEnterDisable) return;
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          const ta = findTextarea();
          if (!ta || !ta.contains(e.target)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          handleSendAction('claudeEnterDisable_ctrl_enter');
          const sendBtn = siteType === 'deepseek'
            ? document.querySelector('div.ds-button--primary[role="button"]')
            : (document.querySelector(SELECTORS[siteType]?.sendButton || '') || findSendButton());
          if (sendBtn) sendBtn.click();
        }, { capture: true });
      }

      // Global shortcut: Ctrl + Alt + S to scroll to bottom on Qwen
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS')) {
          if (isOnQwen && scrollBottomEnabled) {
            e.preventDefault();
            scrollToBottomQwen();
            showOmniToast("Scrolled to bottom");
          }
        }
      }, { capture: true });
      
      startObservers();
      setupTokenAnalyticsTracker();
      
      if (isOnQwen) {
        updateDynamicBrandColors(settings.qwenCustomColors);
        applyClassicThemeState(qwenThemeEnabled);
        
        injectScrollButton();

        if (qwenCounterEnabled) {
          updateQwenCounter();
          if (textarea) {
            textarea.addEventListener('input', updateQwenCounter);
          }
        }
      }
    });
  });
}

  // ===== REAL-TIME TOKEN ANALYTICS TRACKER =====
  function setupTokenAnalyticsTracker() {
    if (siteType === 'unknown') return;

    let currentPromptText = '';
    let currentPromptTokens = 0;

    const recordPromptTokens = () => {
      const ta = findTextarea();
      if (ta) {
        const text = ta.value || ta.innerText || ta.textContent || '';
        if (text.trim().length > 0) {
          currentPromptText = text.trim();
          currentPromptTokens = Math.ceil(currentPromptText.length / 4);
          captureResponseAndRecordTokens(currentPromptText, currentPromptTokens);
        }
      }
    };

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const ta = findTextarea();
      if (!ta || (!ta.contains(e.target) && ta !== e.target)) return;

      if (claudeEnterDisable) {
        if (e.ctrlKey || e.metaKey) {
          recordPromptTokens();
        }
      } else {
        if (!e.shiftKey) {
          recordPromptTokens();
        }
      }
    }, true);

    document.addEventListener('click', (e) => {
      const sendBtnSelector = SELECTORS[siteType]?.sendButton;
      let isSendBtn = false;
      if (sendBtnSelector && (e.target.closest(sendBtnSelector) || (e.target.matches && e.target.matches(sendBtnSelector)))) {
        isSendBtn = true;
      } else {
        const btn = e.target.closest && e.target.closest('button, [role="button"], div.ds-button--primary');
        if (btn) {
          const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
          const testId = (btn.getAttribute('data-testid') || '').toLowerCase();
          if (aria.includes('send') || aria.includes('submit') || aria.includes('发送') || testId.includes('send')) {
            isSendBtn = true;
          }
        }
      }
      if (isSendBtn) {
        recordPromptTokens();
      }
    }, true);
  }

  function captureResponseAndRecordTokens(promptText, promptTokens) {
    const modelNames = {
      claude: 'Claude 3.5 Sonnet',
      chatgpt: 'ChatGPT GPT-4o',
      deepseek: 'DeepSeek R1',
      gemini: 'Gemini 1.5 Pro',
      qwen: 'Qwen 2.5'
    };

    const startTime = Date.now();

    // Check DOM after response finishes generating
    const checkInterval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      let isGenerating = false;

      if (siteType === 'claude') {
        isGenerating = !!document.querySelector('.is-generating, [data-is-streaming="true"]');
      } else if (siteType === 'chatgpt') {
        isGenerating = !!document.querySelector('button[aria-label="Stop generating"], .result-streaming');
      } else if (siteType === 'deepseek') {
        isGenerating = !!document.querySelector('.ds-icon--stop, [class*="stop"]');
      } else if (siteType === 'gemini') {
        isGenerating = !!document.querySelector('mat-icon[fonticon="stop"]');
      }

      if (!isGenerating || elapsed > 60000) {
        clearInterval(checkInterval);
        
        let responseText = '';
        if (siteType === 'claude') {
          const els = document.querySelectorAll('.font-claude-message, [data-is-streaming]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'chatgpt') {
          const els = document.querySelectorAll('.markdown, [data-message-author-role="assistant"]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'deepseek') {
          const els = document.querySelectorAll('.ds-markdown, .ds-message-content');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'gemini') {
          const els = document.querySelectorAll('message-content, .model-response-text');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else {
          const els = document.querySelectorAll('.markdown, [class*="response"], [class*="message"]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        }

        const responseTokens = Math.ceil((responseText.length || 200) / 4);

        chrome.runtime.sendMessage({
          type: 'RECORD_TOKEN_USAGE',
          data: {
            model: siteType,
            modelName: modelNames[siteType] || siteType,
            promptChars: promptText.length,
            responseChars: responseText.length || 200,
            inputTokens: promptTokens,
            outputTokens: responseTokens
          }
        }).catch(() => {});
      }
    }, 1500);
  }

  // Wait for DOM
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDOM);
  } else {
    initDOM();
  }

})();
