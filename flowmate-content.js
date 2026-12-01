(function() {
  let lastUrl = location.href;
  const clickTracker = new Map(); // key -> { count: number, lastTime: number, firstSeen: number }
  const MAX_CLICK_ATTEMPTS = 50;
  let autoClickGateReady = false;
  let autoClickPaused = true;
  let autoClickGateRevision = -1;
  let autoClickLoadWatchdogTimer = null;
  let autoClickLoadWatchdogStartedAt = 0;

  function getRetryInterval(count) {
    if (count === 1) return 3000; // 3s wait before 2nd click
    if (count === 2) return 2000; // 2s wait before 3rd click
    return 1000;                  // 1s wait for 4th click and on and on
  }

  let pollStop = null, pageObs;
  let isReloading = false;
  let isRedirecting = false;

  function matchRedirect(currentUrl, sourceUrl, destUrl) {
    if (!currentUrl || !sourceUrl || !destUrl) return false;
    const curr = currentUrl.trim();
    const src = sourceUrl.trim();
    let dst = destUrl.trim();
    if (!/^https?:\/\//i.test(dst)) dst = 'https://' + dst;

    // Never redirect if already on destination or subpath of destination
    if (curr === dst || curr.startsWith(dst) || (dst.endsWith('/') && curr === dst.slice(0, -1))) {
      return false;
    }

    // Never redirect auth callbacks / accounts endpoints (unless rule explicitly targets auth error or auth endpoint)
    const isAuthError = curr.includes('/fx/api/auth/error') || src.includes('/fx/api/auth/error');
    if (!isAuthError && (curr.includes('/fx/api/auth') || curr.includes('accounts.google.com') || curr.includes('/oauth'))) {
      return false;
    }

    try {
      const parsedCurr = new URL(curr);
      const currHost = parsedCurr.hostname.replace(/^www\./i, '').toLowerCase();
      const currPath = parsedCurr.pathname.replace(/\/+$/, '').toLowerCase();

      let srcHost = '';
      let srcPath = '';
      if (src.includes('://')) {
        const parsedSrc = new URL(src);
        srcHost = parsedSrc.hostname.replace(/^www\./i, '').toLowerCase();
        srcPath = parsedSrc.pathname.replace(/\/+$/, '').toLowerCase();
      } else {
        let cleanSrc = src.replace(/^www\./i, '').toLowerCase();
        if (cleanSrc.includes('/')) {
          const parts = cleanSrc.split('/');
          srcHost = parts[0];
          srcPath = '/' + parts.slice(1).join('/').replace(/\/+$/, '');
        } else {
          srcHost = cleanSrc.replace(/\/+$/, '');
          srcPath = '';
        }
      }

      if (currHost !== srcHost) return false;

      // Legacy labs.google root & fx landing (kept for old-bookmark redirect fallback)
      if (currHost === 'labs.google' && (srcPath === '' || srcPath === '/' || srcPath === '/fx' || srcPath === '/fx/tools/flow')) {
        return currPath === '' || currPath === '/fx' || currPath === '/fx/tools/flow';
      }

      if (srcPath === '' || srcPath === '/') {
        return currPath === '' || currPath === '/';
      }

      return currPath === srcPath;
    } catch (e) {
      return false;
    }
  }

  async function checkInPageRedirect() {
    if (isRedirecting) return true;
    try {
      const { redirectRules = [], redirectEnabled = true } = await chrome.storage.local.get(['redirectRules', 'redirectEnabled']);
      if (redirectEnabled === false || !redirectRules.length) return false;
      for (const r of redirectRules) {
        if (r.enabled && r.sourceUrl && r.destUrl) {
          if (matchRedirect(location.href, r.sourceUrl, r.destUrl)) {
            isRedirecting = true;
            let dst = r.destUrl.trim();
            if (!/^https?:\/\//i.test(dst)) dst = 'https://' + dst;
            try {
              chrome.runtime.sendMessage({
                type: 'ADD_LOG',
                level: 'activity',
                msg: `In-page fallback redirecting ${location.href} -> ${dst}`
              }).catch(() => {});
            } catch (e) {}
            location.replace(dst);
            return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  function isClickable(el) {
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.offsetWidth === 0 && el.offsetHeight === 0 && el.getClientRects().length === 0) {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    return true;
  }

  function matchText(el, label) {
    if (!label) return true;
    const cleanLabel = label.trim().toLowerCase();
    if (!cleanLabel) return true;

    const textContent = (el.textContent || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (textContent.includes(cleanLabel)) return true;

    const innerText = (el.innerText || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (innerText && innerText.includes(cleanLabel)) return true;

    const ariaLabel = (el.getAttribute('aria-label') || '').trim().toLowerCase();
    if (ariaLabel && (ariaLabel.includes(cleanLabel) || (cleanLabel.includes(ariaLabel) && ariaLabel.length >= 4))) return true;

    const title = (el.getAttribute('title') || '').trim().toLowerCase();
    if (title.includes(cleanLabel)) return true;

    const value = (el.getAttribute('value') || '').trim().toLowerCase();
    if (value.includes(cleanLabel)) return true;

    return false;
  }

  function matchUrlPattern(pattern, url) {
    if (!pattern || !pattern.trim()) return true;
    const p = pattern.trim();
    if (p.includes('*')) {
      const regexPattern = '^' + p.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
      try {
        return new RegExp(regexPattern).test(url);
      } catch(e) {}
    }
    const cleanP = p.replace(/\/+$/, '').toLowerCase();
    const cleanUrl = url.replace(/\/+$/, '').toLowerCase();
    return cleanUrl === cleanP || cleanUrl.startsWith(cleanP + '/') || cleanUrl.startsWith(cleanP + '?') || cleanUrl.startsWith(cleanP + '#');
  }

  function simulateClick(el) {
    if (!el) return;
    try {
      const opts = { bubbles: true, cancelable: true, view: window, composed: true };
      const pointerOpts = { bubbles: true, cancelable: true, view: window, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true };

      try { el.focus(); } catch(e) {}
      try { el.dispatchEvent(new PointerEvent('pointerover', pointerOpts)); } catch(e) {}
      try { el.dispatchEvent(new PointerEvent('pointerenter', pointerOpts)); } catch(e) {}
      try { el.dispatchEvent(new MouseEvent('mouseover', opts)); } catch(e) {}
      try { el.dispatchEvent(new PointerEvent('pointerdown', pointerOpts)); } catch(e) {}
      try { el.dispatchEvent(new MouseEvent('mousedown', opts)); } catch(e) {}
      try { el.dispatchEvent(new PointerEvent('pointerup', pointerOpts)); } catch(e) {}
      try { el.dispatchEvent(new MouseEvent('mouseup', opts)); } catch(e) {}
      try { el.click(); } catch(e) {}
    } catch (e) {
      try { el.click(); } catch(e2) {}
    }
  }

  function detectClientSideCrash() {
    if (!location.hostname.includes('labs.google') && !location.hostname.includes('flow.google.com')) return false;

    // 1. Check h2 headings
    const h2Elements = document.querySelectorAll('h2');
    for (const h2 of h2Elements) {
      const txt = (h2.textContent || '').trim().toLowerCase();
      if (txt.includes('application error: a client-side exception has occurred') ||
          (txt.includes('application error') && txt.includes('client-side exception'))) {
        return true;
      }
    }

    // 2. Check full document text
    const docText = (document.body ? document.body.innerText || document.body.textContent : '') || '';
    if (docText.includes('Application error: a client-side exception has occurred') ||
        (docText.includes('Application error:') && (docText.includes('client-side exception has occurred while loading labs.google') || docText.includes('client-side exception has occurred while loading flow.google')))) {
      return true;
    }

    // 3. Check page title
    const docTitle = (document.title || '').toLowerCase();
    if (docTitle.includes('application error') && docTitle.includes('client-side')) {
      return true;
    }

    return false;
  }

  function handleAutoRefreshOnCrash(autoRefreshCrash) {
    if (autoRefreshCrash === false || isReloading) return;
    if (!detectClientSideCrash()) return;

    isReloading = true;
    const CRASH_RELOAD_KEY = '__omni_flow_crash_reloads';
    let crashCount = 0;
    try {
      crashCount = parseInt(sessionStorage.getItem(CRASH_RELOAD_KEY) || '0', 10);
      sessionStorage.setItem(CRASH_RELOAD_KEY, (crashCount + 1).toString());
    } catch (e) {}

    const reloadDelay = crashCount > 5 ? 5000 : 400;

    try {
      chrome.runtime.sendMessage({
        type: 'ADD_LOG',
        level: 'activity',
        msg: `Auto-refreshing ${location.hostname} due to client-side exception (attempt ${crashCount + 1}).`
      }).catch(() => {});
    } catch(e) {}

    setTimeout(() => {
      location.reload();
    }, reloadDelay);
  }

  function startThrottleSafeInterval(fn, ms) {
    const t = setInterval(fn, ms);
    const onWake = () => { try { fn(); } catch (e) {} };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }

  async function run() {
    // Check in-page redirect first before loading anything
    if (await checkInPageRedirect()) return;

    // If DOM is still loading, wait for DOMContentLoaded for UI interactions
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', run, { once: true });
      return;
    }

    let rules = [];
    let autoRefreshCrash = true;
    try {
      const d = await chrome.storage.local.get(['autoClickRules', 'autoClickEnabled', 'autoRefreshCrash']);
      if (d.autoRefreshCrash !== undefined) {
        autoRefreshCrash = d.autoRefreshCrash;
      }
      if (d.autoClickEnabled !== false) {
        rules = (d.autoClickRules || []).filter(r => r.enabled && (r.selector || r.label));
      }
    } catch {}

    // Check immediately for crash page
    handleAutoRefreshOnCrash(autoRefreshCrash);
    if (isReloading) return;

    if (pollStop) { pollStop(); pollStop = null; }
    if (pageObs) pageObs.disconnect();

    const go = () => {
      handleAutoRefreshOnCrash(autoRefreshCrash);
      if (isReloading) return;
      if (!autoClickGateReady || autoClickPaused) return;

      if (!rules.length) return;

      const now = Date.now();

      rules.forEach(rule => {
        if (!rule.enabled) return;
        const k = `${rule.id}:${location.href}`;
        const tracker = clickTracker.get(k) || { count: 0, lastTime: 0, firstSeen: 0 };

        // `once: true` rules click a single time per URL instead of climbing the
        // retry ladder. Flow's retention dialog is why: pressing Cancel is a
        // decision, so one click closes it and a second click on the same page
        // would only fight a deliberate manual opt-in. A new page (project, home)
        // is a new URL, so it still gets its own single attempt.
        const maxAttempts = rule.once === true ? 1 : MAX_CLICK_ATTEMPTS;
        if (tracker.count >= maxAttempts) return;
        if (tracker.count > 0 && now - tracker.lastTime < getRetryInterval(tracker.count)) return;

        if (rule.urlPattern && !matchUrlPattern(rule.urlPattern, location.href)) return;

        let target = null;

        if (rule.selector) {
          try {
            const all = document.querySelectorAll(rule.selector);
            for (const el of all) {
              if (isClickable(el) && matchText(el, rule.label)) {
                target = el;
                break;
              }
            }
          } catch(e) {
            console.warn("OmniAI AutoClick: invalid selector", rule.selector, e);
          }
        }

        if (!target && rule.label) {
          const q = document.querySelectorAll('button, [role="button"], a, input[type="button"], input[type="submit"], div[role="button"], span[role="button"]');
          for (const el of q) {
            if (isClickable(el) && matchText(el, rule.label)) {
              target = el;
              break;
            }
          }
        }

        if (target) {
          const isDelayEnabled = rule.delayEnabled === true || (rule.delayEnabled === undefined && rule.label && rule.label.toLowerCase().includes('new project'));
          const delaySec = rule.delay !== undefined ? Number(rule.delay) : (isDelayEnabled ? 1 : 0);
          const delayMs = isDelayEnabled && delaySec > 0 ? delaySec * 1000 : 0;

          if (tracker.count === 0 && delayMs > 0) {
            if (!tracker.firstSeen) {
              tracker.firstSeen = now;
              clickTracker.set(k, tracker);
              return;
            }
            if (now - tracker.firstSeen < delayMs) {
              return;
            }
          }

          simulateClick(target);
          clickTracker.set(k, { count: tracker.count + 1, lastTime: now, firstSeen: tracker.firstSeen || now });
          if (tracker.count === 0) {
            try {
              const delayNote = (isDelayEnabled && delaySec > 0) ? ` (after ${delaySec}s delay)` : '';
              chrome.runtime.sendMessage({
                type: 'ADD_LOG',
                level: 'activity',
                msg: `Auto-clicked "${rule.label || rule.selector}" on ${location.hostname}${delayNote}`
              }).catch(() => {});
            } catch(e) {}
          }
        }
      });
    };

    go();
    pollStop = startThrottleSafeInterval(go, 400);
    const targetNode = document.body || document.documentElement;
    if (targetNode) {
      pageObs = new MutationObserver(go);
      pageObs.observe(targetNode, { childList: true, subtree: true });
    }

    // Clear reload attempt counter after 6s of stable running
    setTimeout(() => {
      if (!isReloading && !detectClientSideCrash()) {
        try {
          sessionStorage.removeItem('__omni_flow_crash_reloads');
          sessionStorage.removeItem('__omni_labs_crash_reloads'); // legacy key cleanup
        } catch(e) {}
      }
    }, 6000);
  }

  function scheduleAutoClickLoadWatchdogCheck() {
    if (autoClickLoadWatchdogTimer) clearTimeout(autoClickLoadWatchdogTimer);
    autoClickLoadWatchdogStartedAt = Date.now();
    if (document.readyState !== 'loading') return;
    autoClickLoadWatchdogTimer = setTimeout(() => {
      autoClickLoadWatchdogTimer = null;
      try {
        chrome.runtime.sendMessage({
          type: 'autoClickLoadWatchdogTimer',
          url: location.href,
          startedAt: autoClickLoadWatchdogStartedAt
        }).catch(() => {});
      } catch (e) {}
    }, 20000);
  }

  function cancelAutoClickLoadWatchdogCheck() {
    if (autoClickLoadWatchdogTimer) {
      clearTimeout(autoClickLoadWatchdogTimer);
      autoClickLoadWatchdogTimer = null;
    }
    autoClickLoadWatchdogStartedAt = 0;
  }

  function applyAutoClickGateState(state) {
    if (!state) return;
    const revision = Number(state.revision);
    if (Number.isFinite(revision) && revision >= 0) {
      if (revision < autoClickGateRevision) return;
      autoClickGateRevision = revision;
    }
    autoClickGateReady = true;
    autoClickPaused = state.paused === true;
    run();
  }

  function requestAutoClickGateState() {
    try {
      chrome.runtime.sendMessage({ type: 'getAutoClickGateState' })
        .then(applyAutoClickGateState)
        .catch(() => {});
    } catch (e) {}
  }

  // The master gate has to bite on the click that flipped it, not on the next
  // message from the background (a sleeping worker can delay that). Storage is
  // what both sides already agree on, so read it directly.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (!changes.autoClickEnabled && !changes.autoClickRules) return;
    clickTracker.clear();
    run();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === 'autoClickGateChanged') {
      applyAutoClickGateState(message);
      return;
    }
    if (message && message.type === 'rulesUpdated') {
      clickTracker.clear();
      run();
    }
  });

  (function wn() {
    const c = () => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        clickTracker.clear();
        autoClickGateReady = false;
        run();
        requestAutoClickGateState();
      }
    };
    history.pushState = new Proxy(history.pushState, { apply: (t, _, a) => (t.apply(history, a), c()) });
    history.replaceState = new Proxy(history.replaceState, { apply: (t, _, a) => (t.apply(history, a), c()) });
    window.addEventListener('popstate', c);
  })();

  window.addEventListener('load', cancelAutoClickLoadWatchdogCheck);
  scheduleAutoClickLoadWatchdogCheck();
  run();
  requestAutoClickGateState();
})();
