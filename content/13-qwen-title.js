// OmniAI Assistant - Qwen tab title manager (split from content.js v4.20.5; loads as content/13-qwen-title.js).
'use strict';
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

