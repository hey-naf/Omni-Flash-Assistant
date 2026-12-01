(function() {
  if (window.__omniaiInterceptorInjected) return;
  window.__omniaiInterceptorInjected = true;

  // ==============================================================================
  // 1. UNIVERSAL STREAM & FILE UPLOAD INTERCEPTOR (FOR TRUE BACKGROUND EXECUTION)
  // ==============================================================================
  window.__omniaiIsGenerating = false;
  window.__omniaiLastStreamDone = 0;

  let streamWatchdogTimer = null;

  function notifyStreamState(isGenerating, url, details = {}) {
    window.__omniaiIsGenerating = !!isGenerating;
    if (streamWatchdogTimer) {
      clearTimeout(streamWatchdogTimer);
      streamWatchdogTimer = null;
    }
    if (!isGenerating) {
      window.__omniaiLastStreamDone = Date.now();
    } else {
      // Inactivity watchdog: auto-release if no stream completion received within 30s
      streamWatchdogTimer = setTimeout(() => {
        if (window.__omniaiIsGenerating) {
          notifyStreamState(false, url, { phase: 'stream_watchdog_timeout' });
        }
      }, 30000);
    }
    try {
      window.postMessage({
        type: 'OMNIAI_AI_STREAM_STATE',
        isGenerating: !!isGenerating,
        url: url || '',
        timestamp: Date.now(),
        ...details
      }, '*');
    } catch(e) {}
  }

  function notifyFileUploadComplete(url, status) {
    try {
      window.postMessage({
        type: 'OMNIAI_FILE_UPLOAD_COMPLETE',
        url: url || '',
        status: status || 200,
        timestamp: Date.now()
      }, '*');
    } catch(e) {}
  }

  if (window.fetch) {
    const origFetch = window.fetch;
    window.fetch = async function(...args) {
      const input = args[0];
      const init = args[1] || {};
      const urlStr = typeof input === 'string' ? input : (input?.url || input?.href || (input && input.toString ? input.toString() : ''));
      const method = ((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase();

      const isUploadRequest = (method === 'POST' || method === 'PUT') && (
        urlStr.includes('/upload') ||
        urlStr.includes('/file') ||
        urlStr.includes('/attachment') ||
        urlStr.includes('/media') ||
        urlStr.includes('oss-') ||
        urlStr.includes('aliyuncs') ||
        urlStr.includes('s3')
      );

      // Track ChatGPT prepare & conversation requests (Thinking toggle / system_hints)
      if (location.hostname.includes('chatgpt.com') && method === 'POST') {
        if (urlStr.includes('/backend-api/f/conversation/prepare') || urlStr.includes('/backend-api/f/conversation')) {
          try {
            const postBody = (init && init.body) || (args[1] && args[1].body) || '';
            const bodyStr = typeof postBody === 'string' ? postBody : '';
            if (bodyStr) {
              const hasReason = bodyStr.includes('"reason"');
              let reqModel = null;
              const modelMatch = bodyStr.match(/"model":\s*"([^"]+)"/);
              if (modelMatch && modelMatch[1] && modelMatch[1] !== 'auto') {
                reqModel = modelMatch[1];
              } else {
                reqModel = 'gpt-6';
              }
              window.postMessage({
                type: 'OMNIAI_CHATGPT_MODEL_DATA',
                action: 'active_model',
                modelSlug: reqModel,
                isThinking: hasReason,
                source: 'request'
              }, '*');
            }
          } catch(e) {}
        }
      }

      try {
        const response = await origFetch.apply(this, args);

        // Track file upload completion
        if (isUploadRequest && response.ok) {
          notifyFileUploadComplete(urlStr, response.status);
        }

        // -------------------------------------------------------------
        // ChatGPT Model & Version Interceptor
        // -------------------------------------------------------------
        if (location.hostname.includes('chatgpt.com')) {
          // 1. Models catalog endpoint
          if (urlStr.includes('/backend-api/models')) {
            try {
              response.clone().json().then(data => {
                if (data && data.models) {
                  const modelsMap = {};
                  data.models.forEach(m => {
                    if (m && m.slug && m.title && m.slug !== 'auto') {
                      modelsMap[m.slug] = m.title;
                    }
                  });
                  window.postMessage({
                    type: 'OMNIAI_CHATGPT_MODEL_DATA',
                    action: 'catalog',
                    models: modelsMap,
                    defaultModel: 'gpt-6'
                  }, '*');
                }
              }).catch(() => {});
            } catch(e) {}
          }

          // 2. Existing conversation thread messages (GET)
          if (urlStr.includes('/backend-api/conversations/') && method === 'GET') {
            try {
              response.clone().json().then(data => {
                let lastSlug = null;
                if (data && Array.isArray(data.messages)) {
                  for (let i = data.messages.length - 1; i >= 0; i--) {
                    const msg = data.messages[i];
                    if (msg && msg.author && msg.author.role === 'assistant') {
                      lastSlug = msg.metadata && msg.metadata.model_slug;
                      if (lastSlug) break;
                    }
                  }
                }
                if (lastSlug && lastSlug !== 'auto') {
                  window.postMessage({
                    type: 'OMNIAI_CHATGPT_MODEL_DATA',
                    action: 'active_model',
                    modelSlug: lastSlug,
                    isThinking: /t-mini(?!-mini)|thinking/i.test(lastSlug),
                    source: 'conversation'
                  }, '*');
                }
              }).catch(() => {});
            } catch(e) {}
          }

          // 3. Conversation init endpoint
          if (urlStr.includes('/backend-api/conversation/init')) {
            try {
              response.clone().json().then(data => {
                const rawSlug = (data.model_limits && data.model_limits[0] && data.model_limits[0].model_slug) || data.default_model_slug;
                const slug = (rawSlug && rawSlug !== 'auto') ? rawSlug : 'gpt-6';
                window.postMessage({
                  type: 'OMNIAI_CHATGPT_MODEL_DATA',
                  action: 'active_model',
                  modelSlug: slug,
                  isThinking: /t-mini(?!-mini)|thinking/i.test(slug),
                  source: 'init'
                }, '*');
              }).catch(() => {});
            } catch(e) {}
          }
        }

        const contentType = (response.headers && response.headers.get('content-type')) || '';
        const isEventStream = contentType.includes('text/event-stream') ||
                              contentType.includes('application/x-ndjson');

        // ONLY trigger stream state for actual Server-Sent Events (SSE) streaming responses!
        if (isEventStream && response.body && typeof response.body.getReader === 'function') {
          notifyStreamState(true, urlStr, { phase: 'stream_started' });

          const origGetReader = response.body.getReader.bind(response.body);
          response.body.getReader = function(...rArgs) {
            const reader = origGetReader(...rArgs);
            const origRead = reader.read.bind(reader);
            let sseChunkDecoder = null;

            reader.read = async function() {
              try {
                const res = await origRead();
                if (res && res.done) {
                  notifyStreamState(false, urlStr, { phase: 'stream_done' });
                } else if (res && res.value && location.hostname.includes('chatgpt.com') && urlStr.includes('/conversation')) {
                  try {
                    if (!sseChunkDecoder) sseChunkDecoder = new TextDecoder();
                    const text = sseChunkDecoder.decode(res.value, { stream: true });
                    const match = text.match(/"model_slug":"([^"]+)"/);
                    if (match && match[1] && match[1] !== 'auto') {
                      window.postMessage({
                        type: 'OMNIAI_CHATGPT_MODEL_DATA',
                        action: 'active_model',
                        modelSlug: match[1],
                        isThinking: /t-mini(?!-mini)|thinking/i.test(match[1]),
                        source: 'stream'
                      }, '*');
                    }
                  } catch(e) {}
                }
                return res;
              } catch(err) {
                notifyStreamState(false, urlStr, { phase: 'stream_error', error: err.message });
                throw err;
              }
            };

            if (typeof reader.cancel === 'function') {
              const origCancel = reader.cancel.bind(reader);
              reader.cancel = async function(...cArgs) {
                notifyStreamState(false, urlStr, { phase: 'stream_cancelled' });
                return origCancel(...cArgs);
              };
            }

            return reader;
          };
        }

        return response;
      } catch(fetchErr) {
        throw fetchErr;
      }
    };
  }

  // 6b. XHR hooks removed — no per-request scanning (was the scroll flicker cost)

  // 7. WEBSOCKET MONITORING (FALLBACK FOR WEBSOCKET-BASED PLATFORMS)
  try {
    if (window.WebSocket) {
      const OrigWS = window.WebSocket;
      window.WebSocket = function(...wsArgs) {
        const ws = new OrigWS(...wsArgs);
        try {
          const wsUrl = wsArgs[0] || '';
          if (typeof wsUrl === 'string' && (wsUrl.includes('chat') || wsUrl.includes('conversation') || wsUrl.includes('stream'))) {
            ws.addEventListener('message', function(evt) {
              const dataStr = typeof evt.data === 'string' ? evt.data : '';
              if (dataStr.includes('"finish"') || dataStr.includes('"done":true') || dataStr.includes('[DONE]')) {
                notifyStreamState(false, wsUrl, { phase: 'ws_done' });
              } else if (dataStr.includes('content') || dataStr.includes('text') || dataStr.includes('delta')) {
                notifyStreamState(true, wsUrl, { phase: 'ws_streaming' });
              }
            });
            ws.addEventListener('close', function() {
              notifyStreamState(false, wsUrl, { phase: 'ws_closed' });
            });
            ws.addEventListener('error', function() {
              notifyStreamState(false, wsUrl, { phase: 'ws_error' });
            });
          }
        } catch(e) {}
        return ws;
      };
      window.WebSocket.prototype = OrigWS.prototype;
      Object.assign(window.WebSocket, OrigWS);
    }
  } catch(e) {}

  // 8. QWEN DROP-TO-ATTACH (MAIN world) — Qwen only.
  //     Qwen's pages accept a dragged file visually (they paint a "Create file in
  //     <project>" overlay) but the drop never completes: zero network requests.
  //     Confirmed by A/B test — it is Qwen's bug, not ours.
  //
  //     Facts established the hard way. DO NOT RE-DERIVE THESE:
  //       - Qwen DOES have a hidden file input, `#filesUpload`, inside its "+"
  //         container. It only appears in the DOM once that container renders, which
  //         is why an Elements search for type="file" returns 0 of 0 on a fresh page.
  //       - It does NOT use showOpenFilePicker (Sources global search: no matches).
  //       - **An input is only usable if QWEN ITSELF just opened it.** Dispatching
  //         `change` on `#filesUpload` found by querySelector is ignored — silently,
  //         with no error. This is what broke v4.12.2 after v4.12.1 worked. Never
  //         inject into an input we merely found; only into one captured via the
  //         input.click() / showPicker() hook below.
  //       - A detached input's `change` never reaches React (it delegates at its
  //         container), so we re-attach the input before dispatching.
  //
  //     Strategy, in order of preference:
  //       1. Reuse an input Qwen opened earlier on this page — no menu, no dialog.
  //       2. Otherwise drive Qwen's own "+" -> "Upload attachment" path: click the
  //          menu, then the item, and inject our files the moment Qwen calls
  //          input.click(). The native dialog is suppressed, so the user never sees
  //          a picker — and the menu is hidden with CSS for the ~300ms it is open,
  //          so they never see that either.
  //
  //     Guarded: with nothing to drive, the drop event is left COMPLETELY untouched.
  //
  //     SCOPE — project FOLDER pages only (/p/{id}, no chat segment).
  //     Qwen's drop handler is broken THERE ("Create file in <project>", zero requests).
  //     On chat-style pages (/c/{id} and /p/{pid}/c/{cid}) Qwen's own drop WORKS, and
  //     interfering with it left the screen stuck on Qwen's blurred drop overlay with
  //     no way out (v4.12.4 bug). Only touch the page that is actually broken.
  //
  //     WE DO NOT stopPropagation. Qwen's overlay is a state machine: dragenter shows
  //     it, drop hides it. Swallowing the event meant Qwen never hid its own overlay,
  //     which is what produced the stuck white screen. We only preventDefault (to stop
  //     the browser navigating to the file) and let Qwen's handler run as normal.
  (function installQwenDropAttach() {
    if (!location.hostname.includes('qwen.ai')) return;

    // Project folder page only: /p/<id> with no /c/ segment after it.
    function isProjectFolderPage() {
      try { return /^\/p\/[^/]+\/?$/.test(location.pathname); } catch (e) { return false; }
    }
    if (!isProjectFolderPage()) return;

    const TAG = '[OmniAI drop]';
    try { console.log(TAG, 'armed (v4.12.5)'); } catch (e) {}

    let fileInput = null;
    let fileInputParent = null;
    let pendingDrop = null;        // files from a drop, waiting for Qwen to ask
    let pendingTimer = null;
    let busy = false;

    function log() {
      try { console.log.apply(console, [TAG].concat(Array.prototype.slice.call(arguments))); } catch (e) {}
    }
    function looksLikeFileInput(el) {
      return !!el && el.tagName === 'INPUT' && String(el.type).toLowerCase() === 'file';
    }
    function remember(el) {
      if (!looksLikeFileInput(el)) return;
      if (fileInput !== el) {
        fileInput = el;
        fileInputParent = el.parentElement || null;
        log('remembered Qwen file input');
      }
    }
    function textOf(el) {
      return String((el && (el.innerText || el.textContent)) || '').trim().toLowerCase();
    }

    // ---- the menu must never be seen ----
    const BUSY_CLASS = 'omniai-drop-busy';
    const BUSY_CSS =
      'html.' + BUSY_CLASS + ' [role="menu"],' +
      'html.' + BUSY_CLASS + ' [role="listbox"],' +
      'html.' + BUSY_CLASS + ' [role="dialog"],' +
      'html.' + BUSY_CLASS + ' [class*="popover" i],' +
      'html.' + BUSY_CLASS + ' [class*="dropdown" i],' +
      'html.' + BUSY_CLASS + ' [class*="popup" i],' +
      'html.' + BUSY_CLASS + ' [class*="menu" i],' +
      'html.' + BUSY_CLASS + ' [class*="overlay" i] { opacity: 0 !important; }';

    function ensureBusyCss() {
      try {
        if (document.getElementById('omniai-drop-busy-css')) return;
        const s = document.createElement('style');
        s.id = 'omniai-drop-busy-css';
        s.textContent = BUSY_CSS;
        (document.head || document.documentElement).appendChild(s);
      } catch (e) {}
    }
    function setBusy(on) {
      busy = !!on;
      try { document.documentElement.classList.toggle(BUSY_CLASS, !!on); } catch (e) {}
    }

    // ---- finding Qwen's controls ----
    // ---------------------------------------------------------------------
    // EXACT HOOKS — copied from Qwen's live DOM on 2026-09-19. Prefer these over
    // any guess. The heuristics below are kept only as a fallback in case Qwen
    // renames things; if they ever fail, re-inspect and update THIS block.
    //
    // The "+" container looks like this (trimmed):
    //   <div class="mode-select">
    //     <div class="qwen-chat-v2-dropdown-menu mode-select-dropdown">
    //       <div class="qwen-chat-v2-dropdown-menu-trigger">
    //         <div class="mode-select-open" role="button" aria-label="Select Mode">
    //           ... <svg><use xlink:href="#qwpcicon-addBold"></use></svg>
    //         </div>
    //       </div>
    //     </div>
    //     <input id="filesUpload" multiple aria-label="Upload files" type="file"
    //            style="display: none;">
    //   </div>
    //
    // So the hidden file input lives INSIDE the "+" container. It only appears in
    // the DOM once that container is rendered — which is why an earlier Elements
    // search for type="file" found 0 of 0, and why we sometimes must open the menu
    // before there is anything to inject into.
    //
    // The menu item looks like this (trimmed):
    //   <div role="menuitem" class="qwen-chat-v2-dropdown-menu-item ...">
    //     ... <span class="mode-select-dropdown-item-name">Upload attachment</span>
    //     ... <svg><use xlink:href="#qwpcicon-upload"></use></svg>
    //   </div>
    // ---------------------------------------------------------------------
    const SEL = {
      // The hidden input Qwen renders inside the "+" container. NOTE: we deliberately
      // do NOT inject into this found-by-selector. It exists, but Qwen has not opened
      // it, so a dispatched `change` on it is ignored — silently. Kept here only so a
      // future fix knows it is there and where to look.
      fileInput: '#filesUpload, input[type="file"]',
      plus: '.mode-select-open, [aria-label="Select Mode"]',
      menuItem: '[role="menuitem"]',
      menuItemName: '.mode-select-dropdown-item-name'
    };

    function findByText(re) {
      // Prefer a real menu item, so we never match stray page text.
      let scoped = [];
      try { scoped = Array.prototype.slice.call(document.querySelectorAll(SEL.menuItem)); } catch (e) {}
      if (scoped.length) {
        for (const el of scoped) {
          const nameEl = el.querySelector ? el.querySelector(SEL.menuItemName) : null;
          const t = String((nameEl && nameEl.textContent) || '').trim().toLowerCase();
          if (re.test(t)) return el;
        }
        // A menuitem whose own text matches still counts.
        for (const el of scoped) {
          const t = textOf(el);
          if (t && t.length <= 60 && re.test(t)) return el;
        }
      }
      // Fallback: scan broadly, shortest match wins (most specific).
      let best = null, bestLen = Infinity;
      let nodes;
      try { nodes = document.querySelectorAll('button, [role="menuitem"], li, span, div, a'); } catch (e) { return null; }
      for (const el of nodes) {
        const t = textOf(el);
        if (!t || t.length > 60 || !re.test(t)) continue;
        if (t.length < bestLen) { best = el; bestLen = t.length; }
      }
      return best;
    }

    function isBtn(el) {
      if (!el || !el.tagName) return false;
      if (el.tagName === 'BUTTON') return true;
      try { return el.getAttribute && el.getAttribute('role') === 'button'; } catch (e) { return false; }
    }
    function attrOf(el, name) {
      try { return (el && el.getAttribute && el.getAttribute(name)) || ''; } catch (e) { return ''; }
    }
    // NEVER click these. v4.12.0 clicked a microphone because a positional guess
    // went wrong, and Chrome popped a permission prompt at the user. Unacceptable.
    function isDangerous(el) {
      const hay = (attrOf(el, 'aria-label') + ' ' + attrOf(el, 'title') + ' ' + textOf(el)).toLowerCase();
      return /mic|voice|record|speech|audio|speak|send|submit|stop|cancel|close|delete|remove|trash/i.test(hay);
    }
    function isIconOnly(el) {
      return isBtn(el) && !textOf(el) && !!(el.querySelector && el.querySelector('svg'));
    }

    function findPlusButton() {
      // 1. The exact trigger, straight from Qwen's DOM. role="button" with
      //    aria-label="Select Mode" — note it is NOT a <button>, which is exactly
      //    what made the old "leftmost <button>" fallback walk onto the microphone.
      try {
        const exact = document.querySelector(SEL.plus);
        if (exact && !isDangerous(exact)) return exact;
      } catch (e) {}

      // 2. An explicit accessible name, as a second opinion.
      try {
        const byLabel = document.querySelector(
          'button[aria-label*="attach" i], button[aria-label*="upload" i],' +
          'button[aria-label*="add" i], button[aria-label*="more" i],' +
          '[role="button"][aria-label*="attach" i], [role="button"][aria-label*="upload" i],' +
          '[role="button"][aria-label*="add" i], [role="button"][aria-label*="more" i]'
        );
        if (byLabel && !isDangerous(byLabel)) return byLabel;
      } catch (e) {}

      // 3. Last resort: the control sitting immediately BEFORE the composer input in
      //    DOM order (Qwen puts "+" to its left). Never guesses by screen position.
      let ta = null;
      try { ta = document.querySelector('textarea, [contenteditable="true"]'); } catch (e) {}
      if (!ta) return null;

      let node = ta;
      for (let hops = 0; hops < 40 && node; hops++) {
        let prev = node.previousElementSibling;
        while (prev) {
          if (isIconOnly(prev) && !isDangerous(prev)) return prev;
          let inner = [];
          try {
            inner = Array.prototype.slice.call(prev.querySelectorAll('button, [role="button"]'))
              .filter(b => isIconOnly(b) && !isDangerous(b));
          } catch (e) {}
          if (inner.length) return inner[inner.length - 1];   // nearest to the input
          prev = prev.previousElementSibling;
        }
        node = node.parentElement;
      }
      // Nothing safe found. Returning null means the drop passes through untouched,
      // which is the correct outcome — far better than clicking something at random.
      return null;
    }

    function clearPending(reason) {
      if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
      if (pendingDrop) log('gave up: ' + reason);
      pendingDrop = null;
    }

    // ---- inject the dropped files the moment Qwen asks for them ----
    function inject(input) {
      const files = pendingDrop;
      clearPending('injected');
      if (!files || !files.length) return false;
      let reattached = false;
      const host = (fileInputParent && fileInputParent.isConnected)
        ? fileInputParent
        : (document.getElementById('root') || document.body);
      if (!input.isConnected && host) {
        try { host.appendChild(input); reattached = true; } catch (e) {}
      }
      try {
        const dt = new DataTransfer();
        for (let i = 0; i < files.length; i++) dt.items.add(files[i]);
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        log('handed ' + files.length + ' file(s) to Qwen (reattached=' + reattached + ')');
      } catch (e) {
        console.warn('OmniAI: drop-to-attach failed', e);
        return false;
      }
      if (reattached) setTimeout(() => { try { input.remove(); } catch (e) {} }, 3000);
      return true;
    }

    // Qwen opens its picker with .click() or .showPicker(); hook both.
    try {
      const proto = HTMLInputElement.prototype;
      const origClick = proto.click;
      proto.click = function (...args) {
        remember(this);
        // Only hijack while a drop is waiting — a real user click must still work.
        if (looksLikeFileInput(this) && pendingDrop && pendingDrop.length) {
          if (inject(this)) return;      // swallow the click => no file dialog
        }
        return origClick.apply(this, args);
      };
      if (typeof proto.showPicker === 'function') {
        const origShow = proto.showPicker;
        proto.showPicker = function (...args) {
          remember(this);
          if (looksLikeFileInput(this) && pendingDrop && pendingDrop.length) {
            if (inject(this)) return;
          }
          return origShow.apply(this, args);
        };
      }
    } catch (e) {}

    // ---- drive Qwen's own attach flow ----
    function driveQwenAttach(directItem, plus) {
      // Best case: the menu item is already in the DOM (hidden) — click it directly,
      // so the menu never opens and there is nothing to hide.
      if (directItem) {
        log('found attach item without opening the menu');
        try { directItem.click(); return true; } catch (e) { return false; }
      }
      if (!plus) return false;

      ensureBusyCss();
      setBusy(true);
      try { plus.click(); } catch (e) { setBusy(false); return false; }

      const deadline = Date.now() + 1200;
      const step = () => {
        const item = findByText(/upload attachment/);
        if (item) {
          try { item.click(); } catch (e) {}
          setBusy(false);
          log('clicked "Upload attachment" via the menu');
          return;
        }
        if (Date.now() > deadline) {
          setBusy(false);
          clearPending('the attach menu item never appeared');
          return;
        }
        setTimeout(step, 40);
      };
      setTimeout(step, 40);
      return true;
    }

    document.addEventListener('drop', function (evt) {
      let files = null;
      try { files = evt.dataTransfer && evt.dataTransfer.files; } catch (e) {}
      if (!files || !files.length) return;
      if (pendingDrop || busy) return;            // already handling one

      // Use ONLY an input that Qwen itself opened earlier on this page (we captured
      // it by hooking input.click()).
      //
      // DO NOT go hunting for #filesUpload in the DOM instead. It IS there, and it
      // looks identical — but it is not "warmed": dispatching `change` on an input
      // Qwen has not just opened does nothing at all, silently. That is exactly what
      // broke v4.12.2: the drop was swallowed, the injection reported success, and
      // the menu path never ran. v4.12.1 worked because it always drove the menu.
      const target = looksLikeFileInput(fileInput) ? fileInput : null;

      // Work out whether we can actually DO anything BEFORE swallowing the event.
      // If we cannot, the drop must pass through untouched — a page we can't help
      // must behave exactly as it did before this feature existed.
      let directItem = null, plus = null;
      if (!target) {
        directItem = findByText(/^upload attachment/);
        if (!directItem) plus = findPlusButton();
        // Need EITHER a ready menu item OR a plus button to open. Both missing = bail.
        if (!directItem && !plus) {
          log('no attach control found — leaving the drop alone');
          return;
        }
      }

      // Stop the browser from navigating to the dropped file. But deliberately do NOT
      // stopPropagation / stopImmediatePropagation: Qwen's own drop handler must still
      // run, because that is what hides its drop overlay. Swallowing the event is what
      // caused the stuck white screen in v4.12.4.
      evt.preventDefault();

      pendingDrop = Array.prototype.slice.call(files);
      // Safety net: never leave a stale payload that could hijack a later real click.
      pendingTimer = setTimeout(() => clearPending('timed out waiting for Qwen'), 5000);

      // Fast path: reuse the input Qwen opened a moment ago. No menu, no dialog.
      if (target && inject(target)) {
        log('reused the input Qwen opened earlier (no menu needed)');
        return;
      }
      if (!driveQwenAttach(directItem, plus)) clearPending('could not drive the attach flow');
    }, true);   // capture phase — runs before Qwen's own (broken) handler
  })();

  // 9. TAB TITLE LOCK (MAIN world) — Qwen only.
  //    (No history/pushState hooks here on purpose: in-app navigation re-locks the
  //    title from content.js's existing 1s path watcher instead.)
  //    Qwen's SPA writes document.title = "Qwen Chat" during hydration and again
  //    on scroll re-renders. Fighting that from the DOM caused the 4.7.0 tab-title
  //    flip-flop (restore -> overwrite -> restore) and the 4.8.0 scroll flicker.
  //    Instead we neutralise the writes at the source: while a title is locked,
  //    the page's own document.title assignment becomes a no-op, so the DOM never
  //    changes, nothing re-renders, and there is nothing left to flicker.
  //    Cost: one boolean check per document.title write. No observers, no timers.
  //
  //    Content scripts run in an isolated world with their OWN Document.prototype,
  //    so content.js can still set the title normally — only the page is blocked.
  (function installQwenTitleLock() {
    if (!location.hostname.includes('qwen.ai')) return;
    let nativeSet = null;
    try {
      // `title` lives on Document.prototype in Chrome; HTMLDocument is a legacy fallback.
      let proto = Document.prototype;
      let desc = Object.getOwnPropertyDescriptor(proto, 'title');
      if (!desc && typeof HTMLDocument !== 'undefined') {
        proto = HTMLDocument.prototype;
        desc = Object.getOwnPropertyDescriptor(proto, 'title');
      }
      if (!desc || typeof desc.set !== 'function' || typeof desc.get !== 'function') return;
      nativeSet = desc.set;
      const nativeGet = desc.get;
      window.__omniaiTitleLocked = false;
      // Internal: apply a title bypassing the lock (null = release the lock)
      window.__omniaiApplyTitle = function (value) {
        window.__omniaiTitleLocked = !!value;
        if (value) {
          try { nativeSet.call(document, value); } catch(e) {}
        }
      };
      Object.defineProperty(proto, 'title', {
        configurable: true,
        enumerable: desc.enumerable,
        get: function () { return nativeGet.call(this); },
        set: function (value) {
          if (window.__omniaiTitleLocked) return; // swallow the page's write
          return nativeSet.call(this, value);
        }
      });
    } catch(e) { return; }

    window.addEventListener('message', function (evt) {
      if (evt.source !== window || !evt.data) return;
      if (evt.data.type === 'OMNIAI_TITLE_LOCK') {
        try { window.__omniaiApplyTitle(evt.data.title || null); } catch(e) {}
      }
    });
  })();
})();
