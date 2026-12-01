(function() {
  let zoomEnabled = true;
  let zoomSpeed = 0.15;
  let isHolding = false;
  let currentZoom = 1;
  let lastZoomTime = 0;
  let suppressCtrlAltClick = false;
  let suppressCtrlAltTarget = null;

  chrome.storage.sync.get({ scrollZoomEnabled: true, scrollZoomSpeed: 0.15 }, (r) => {
    zoomEnabled = r.scrollZoomEnabled;
    zoomSpeed = r.scrollZoomSpeed;
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.scrollZoomEnabled) zoomEnabled = changes.scrollZoomEnabled.newValue;
    if (changes.scrollZoomSpeed) zoomSpeed = changes.scrollZoomSpeed.newValue;
  });

  document.addEventListener('contextmenu', (e) => {
    if (Date.now() - lastZoomTime < 600) e.preventDefault();
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (zoomEnabled && e.button === 2) {
      isHolding = true;
      try {
        chrome.runtime.sendMessage({ action: 'getZoom' }, (res) => {
          if (chrome.runtime.lastError) return;
          if (res && typeof res.zoomFactor === 'number') {
            currentZoom = res.zoomFactor;
          }
        });
      } catch (err) {}
    }
  }, true);

  document.addEventListener('mouseup', (e) => {
    if (e.button === 2) isHolding = false;
  }, true);

  // Safety net: if the right button is released outside the browser window (or the
  // native context menu steals the mouse-up), the 'mouseup' above never arrives and
  // isHolding would stay true forever, permanently blocking the scroll wheel.
  function releaseZoomHold() {
    isHolding = false;
  }
  document.addEventListener('pointercancel', releaseZoomHold, true);
  document.addEventListener('mouseleave', releaseZoomHold, true);
  window.addEventListener('blur', releaseZoomHold);

  document.addEventListener('wheel', (e) => {
    if (!zoomEnabled || !isHolding) return;
    e.preventDefault();

    const delta = e.deltaY > 0 ? -zoomSpeed : zoomSpeed;
    currentZoom = Math.max(0.25, Math.min(5.0, Math.round((currentZoom + delta) * 100) / 100));

    try {
      chrome.runtime.sendMessage({ action: 'setZoom', zoomFactor: currentZoom }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch (err) {}

    lastZoomTime = Date.now();
  }, { passive: false, capture: true });

  function sendOpenBackgroundTab(url) {
    try {
      chrome.runtime.sendMessage({ type: 'OPEN_BACKGROUND_TAB', url }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch (err) {}
  }

  function isEditableTarget(target) {
    const element = target && target.nodeType === 1 ? target : target && target.parentElement;
    if (!element) return false;
    const tag = (element.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || element.isContentEditable === true;
  }

  function getCtrlAltClickUrl(target) {
    if (!target || typeof target.closest !== 'function') return '';
    const anchor = target.closest('a[href]');
    let raw = anchor ? anchor.getAttribute('href') : '';
    if (!raw || raw.trim() === '#' || raw.trim().startsWith('#')) {
      const holder = target.closest('[data-href], [data-url], [data-link], [data-to], [data-route]');
      if (holder) {
        raw = holder.getAttribute('data-href') ||
          holder.getAttribute('data-url') ||
          holder.getAttribute('data-link') ||
          holder.getAttribute('data-to') ||
          holder.getAttribute('data-route') ||
          '';
      }
    }
    raw = (raw || '').trim();
    if (!raw || /^(javascript|mailto|tel):/i.test(raw)) return '';
    try {
      const url = new URL(raw, location.href);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      return url.href;
    } catch (e) {
      return '';
    }
  }

  function isSamePageUrl(url) {
    try {
      const target = new URL(url);
      const current = new URL(location.href);
      return target.origin === current.origin && target.pathname === current.pathname && target.search === current.search;
    } catch (e) {
      return false;
    }
  }

  function isSpaFallbackHost() {
    return location.hostname === 'chat.qwen.ai' || location.hostname === 'classroom.google.com';
  }

  function normalizeReplayText(value) {
    return (value || '').replace(/\s+/g, ' ').trim();
  }

  function getReplayText(element) {
    let current = element;
    let fallback = '';
    for (let depth = 0; current && depth < 6; depth++) {
      const text = normalizeReplayText(current.innerText || current.textContent || '');
      if (!fallback && text) fallback = text;
      if (text.length >= 3 && text.length <= 300) return text;
      current = current.parentElement;
    }
    return fallback.length >= 3 && fallback.length <= 300 ? fallback : '';
  }

  function escapeCssValue(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, ch => `\\${ch}`);
  }

  function getReplaySelector(element) {
    if (!element || typeof document.querySelectorAll !== 'function') return '';
    const id = element.getAttribute && element.getAttribute('id');
    if (id) {
      const selector = `#${escapeCssValue(id)}`;
      try {
        if (document.querySelectorAll(selector).length === 1) return selector;
      } catch (e) {}
    }
    const parts = [];
    let current = element;
    while (current && current.nodeType === 1 && current !== document.documentElement) {
      let part = current.tagName.toLowerCase();
      const parent = current.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(child => child.tagName === current.tagName);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
      parts.unshift(part);
      current = parent;
    }
    return parts.join(' > ');
  }

  function getClickSignature(target) {
    const element = target && target.nodeType === 1 ? target : target && target.parentElement;
    if (!element) return null;
    const text = getReplayText(element);
    if (!text) return null;
    return {
      selector: getReplaySelector(element),
      text,
      tagName: element.tagName.toLowerCase(),
      role: element.getAttribute('role') || ''
    };
  }

  function isVisibleReplayTarget(element) {
    if (!element || element.disabled) return false;
    if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0 && element.offsetWidth === 0 && element.offsetHeight === 0) return false;
    if (window.getComputedStyle) {
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    }
    return true;
  }

  function findReplayTarget(signature) {
    if (!signature || !signature.text) return null;
    const expected = normalizeReplayText(signature.text);
    const textOf = element => normalizeReplayText(element && (element.textContent || ''));
    const matchesText = element => {
      const text = textOf(element);
      return text === expected || text.includes(expected);
    };
    if (signature.selector) {
      try {
        const selected = document.querySelector(signature.selector);
        if (selected && isVisibleReplayTarget(selected) && matchesText(selected)) return selected;
      } catch (e) {}
    }
    const tagName = typeof signature.tagName === 'string' && /^[a-z][a-z0-9-]*$/i.test(signature.tagName) ? signature.tagName.toLowerCase() : '';
    if (!tagName) return null;
    const exact = [];
    const contains = [];
    try {
      document.querySelectorAll(tagName).forEach(element => {
        if (signature.role && element.getAttribute('role') !== signature.role) return;
        const text = textOf(element);
        if (text === expected) exact.push({ element, length: text.length });
        else if (text.includes(expected)) contains.push({ element, length: text.length });
      });
    } catch (e) {}
    exact.sort((a, b) => a.length - b.length);
    contains.sort((a, b) => a.length - b.length);
    for (const candidate of exact.concat(contains).slice(0, 8)) {
      if (isVisibleReplayTarget(candidate.element)) return candidate.element;
    }
    return null;
  }

  function dispatchNormalClick(element) {
    if (!element) return;
    try {
      if (typeof element.click === 'function') {
        element.click();
        return;
      }
    } catch (e) {}
    if (typeof element.dispatchEvent !== 'function') return;
    try {
      const view = window;
      if (typeof PointerEvent === 'function') {
        element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, view, button: 0 }));
        element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, view, button: 0 }));
      }
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view, button: 0 }));
      element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view, button: 0 }));
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view, button: 0 }));
    } catch (e) {}
  }

  function replayBackgroundClick(signature) {
    const startedAt = Date.now();
    const attempt = () => {
      const target = findReplayTarget(signature);
      if (target) {
        dispatchNormalClick(target);
        return;
      }
      if (Date.now() - startedAt < 6000) setTimeout(attempt, 500);
    };
    attempt();
  }

  function sendOpenSpaBackgroundTab(signature) {
    try {
      chrome.runtime.sendMessage({ type: 'OPEN_SPA_BACKGROUND_TAB', url: location.href, signature }, () => {
        if (chrome.runtime.lastError) {}
      });
    } catch (err) {}
  }

  function clearClickSuppression() {
    suppressCtrlAltClick = false;
    suppressCtrlAltTarget = null;
  }

  function armClickSuppression(target) {
    suppressCtrlAltClick = true;
    suppressCtrlAltTarget = target && target.nodeType === 1 ? target : target && target.parentElement;
  }

  function isRelatedClickTarget(target) {
    const element = target && target.nodeType === 1 ? target : target && target.parentElement;
    if (!suppressCtrlAltTarget || !element) return true;
    if (element === suppressCtrlAltTarget) return true;
    try {
      if (typeof suppressCtrlAltTarget.contains === 'function' && suppressCtrlAltTarget.contains(element)) return true;
    } catch (e) {}
    try {
      if (typeof element.contains === 'function' && element.contains(suppressCtrlAltTarget)) return true;
    } catch (e) {}
    return false;
  }

  document.addEventListener('mousedown', (e) => {
    const isCombo = e.button === 0 && e.ctrlKey && e.altKey;
    if (!isCombo) {
      clearClickSuppression();
      return;
    }
    if (isEditableTarget(e.target)) {
      clearClickSuppression();
      return;
    }
    const url = getCtrlAltClickUrl(e.target);
    if (!url || (isSpaFallbackHost() && isSamePageUrl(url))) {
      if (!isSpaFallbackHost()) {
        clearClickSuppression();
        return;
      }
      const signature = getClickSignature(e.target);
      if (!signature) {
        clearClickSuppression();
        return;
      }
      armClickSuppression(e.target);
      e.preventDefault();
      e.stopPropagation();
      sendOpenSpaBackgroundTab(signature);
      return;
    }
    armClickSuppression(e.target);
    e.preventDefault();
    e.stopPropagation();
    sendOpenBackgroundTab(url);
  }, true);

  document.addEventListener('click', (e) => {
    if (!suppressCtrlAltClick) return;
    if (!isRelatedClickTarget(e.target)) {
      clearClickSuppression();
      return;
    }
    clearClickSuppression();
    e.preventDefault();
    e.stopPropagation();
  }, true);

  window.addEventListener('blur', clearClickSuppression);

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === 'REPLAY_CLICK_IN_BACKGROUND_TAB') {
      replayBackgroundClick(message.signature || {});
    }
  });

  try {
    chrome.runtime.sendMessage({ type: 'BACKGROUND_TAB_READY', url: location.href }, () => {
      if (chrome.runtime.lastError) {}
    });
  } catch (e) {}

  // ===== GLOBAL KEYBINDINGS (Ctrl+Alt+D: Duplicate Tab in Background) =====
  let hotkeyDuplicateEnabled = true;

  chrome.storage.sync.get({ hotkeyDuplicateEnabled: true }, (r) => {
    if (r.hotkeyDuplicateEnabled !== undefined) hotkeyDuplicateEnabled = r.hotkeyDuplicateEnabled;
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.hotkeyDuplicateEnabled) hotkeyDuplicateEnabled = changes.hotkeyDuplicateEnabled.newValue !== false;
  });

  document.addEventListener('keydown', (e) => {
    if (!hotkeyDuplicateEnabled) return;
    if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 'd' || e.key === 'D' || e.code === 'KeyD')) {
      e.preventDefault();
      e.stopPropagation();
      try {
        chrome.runtime.sendMessage({ type: 'DUPLICATE_TAB' }, () => {
          if (chrome.runtime.lastError) {}
        });
      } catch (err) {}
    }
  }, { capture: true });
})();
