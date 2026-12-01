// OmniAI Assistant - "/" focuses the site's search box, the way YouTube does.
//
// One file, one table. Adding a site is a single entry in SITES, not a new
// content script plus a manifest edit. Runs everywhere but does nothing at all
// unless the host matches, and nothing is touched until "/" is pressed.
//
// Two shapes of search box exist in the wild:
//   - already in the header (pixabay.com)  -> focus it
//   - hidden behind a magnifier (fitgirl-repacks.site) -> click the toggle, then
//     focus. A hidden box cannot be focused, so `open` is not optional there.

(function () {
  'use strict';

  // Top frame only: an ad iframe must never answer for the page.
  if (window.top !== window.self) return;

  // ---- pure core (sliced verbatim by tests/keyboard-shortcuts.mjs) ----
  const SITES = [
    {
      name: 'pixabay',
      host: /(^|\.)pixabay\.com$/i,
      // Measured 27 Oct 2026:
      //   <input type="search" name="search" role="searchbox"
      //          inputmode="search" placeholder="Search Pixabay">
      box: 'input[type="search"],input[role="searchbox"],input[name="search"],input[name="q"],input[placeholder*="search" i]',
      open: ''
    },
    {
      name: 'fitgirl',
      host: /(^|\.)fitgirl-repacks\.site$/i,
      // Measured 27 Oct 2026: WordPress search toggle. The field lives inside
      // #search-container, which carries class "hide" until the magnifier is
      // clicked - so focusing it directly is impossible.
      //   <div class="search-toggle"><a href="#search-container">Search</a></div>
      //   <div id="search-container" class="search-box-wrapper hide">
      //     <input type="search" class="search-field" name="s" placeholder="Search …">
      box: '#search-container input[type="search"],form.search-form input[type="search"]',
      open: '.search-toggle a,.search-toggle button'
    }
  ];

  const DIALOG_SEL = '[role="dialog"],[aria-modal="true"],dialog[open]';

  function siteFor(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return null;
    for (const site of SITES) {
      if (site.host.test(host)) return site;
    }
    return null;
  }

  function isTypingTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  // Higher score = better candidate. -1 means unusable.
  function scoreSearchBox(el) {
    if (!el) return -1;
    const tag = (el.tagName || '').toLowerCase();
    if (tag !== 'input') return -1;
    if (el.disabled || el.readOnly) return -1;
    const type = (el.type || 'text').toLowerCase();
    if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'file') return -1;

    let score = 1;
    if (type === 'search') score += 4;
    if ((el.name || '').toLowerCase() === 'q') score += 4;
    if ((el.name || '').toLowerCase() === 'search') score += 4;
    if (/search/i.test(el.placeholder || '')) score += 2;
    if ((el.getAttribute ? el.getAttribute('role') : el.role) === 'searchbox') score += 3;
    if ((el.inputMode || '') === 'search') score += 2;

    let inHeader = false;
    try { inHeader = !!(el.closest && el.closest('header,nav')); } catch (e) { inHeader = false; }
    if (inHeader) score += 3;

    let inSearchForm = false;
    try { inSearchForm = !!(el.closest && el.closest('form[role="search"],form[action*="/search"],form.search-form')); } catch (e) { inSearchForm = false; }
    if (inSearchForm) score += 3;

    return score;
  }

  function pickSearchBox(list) {
    let best = null;
    let bestScore = 0;
    for (const el of list || []) {
      const s = scoreSearchBox(el);
      if (s > bestScore) { bestScore = s; best = el; }
    }
    return best;
  }

  // A dialog only owns the keyboard while it is actually on screen. Pixabay
  // keeps hidden dialog nodes mounted, so presence alone must never block.
  function anyVisible(list, visibleFn) {
    for (const el of list || []) {
      if (visibleFn(el)) return true;
    }
    return false;
  }

  // What should "/" do here? Keeping this decision pure is what stops the
  // handler from swallowing the key on a page where it has nothing to do.
  function decideAction(site, hasVisibleBox, hasTrigger) {
    if (!site) return 'none';
    if (hasVisibleBox) return 'focus';
    if (site.open && hasTrigger) return 'open';
    return 'none';
  }

  // Deliberately NOT a visibility test. FitGirl's toggle is
  //   <a href="#search-container" class="screen-reader-text">Search</a>
  // - 1x1 px and clipped, so it can never pass a size check, yet it is exactly
  // the element that opens the box. Requiring it to be visible made "/" a no-op.
  function isUsableTrigger(el) {
    if (!el) return false;
    if (el.disabled) return false;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
    return true;
  }
  // ---- end pure core ----

  // The box may animate open, or the theme may swap it in on the next frame.
  // Try a few times instead of betting the whole shortcut on one delay.
  const OPEN_RETRY_MS = [0, 120, 300, 600];

  function focusAfterOpen(site, i) {
    const opened = pickSearchBox(visibleBoxes(site));
    if (opened) { focusBox(opened); return true; }
    if (i + 1 >= OPEN_RETRY_MS.length) return false;
    setTimeout(() => focusAfterOpen(site, i + 1), OPEN_RETRY_MS[i + 1]);
    return false;
  }

  function isVisible(el) {
    if (!el || el.isConnected === false) return false;
    let rect;
    try { rect = el.getBoundingClientRect(); } catch (e) { return false; }
    if (!rect || rect.width < 40 || rect.height < 12) return false;
    let cs;
    try { cs = getComputedStyle(el); } catch (e) { return false; }
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.opacity || '1') < 0.05) return false;
    return true;
  }

  function focusBox(box) {
    try { box.focus(); } catch (e) { return false; }
    try {
      const len = (box.value || '').length;
      box.setSelectionRange(len, len);
    } catch (e) {}
    return true;
  }

  function visibleBoxes(site) {
    let list;
    try { list = Array.from(document.querySelectorAll(site.box)); } catch (e) { return []; }
    return list.filter(isVisible);
  }

  // A real .click() on FitGirl's toggle would also follow href="#search-container"
  // and yank the page to the anchor. A dispatched MouseEvent runs the theme's
  // own handler without performing that default navigation.
  function clickTrigger(trigger) {
    try {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return true;
    } catch (err) {
      try { trigger.click(); return true; } catch (err2) { return false; }
    }
  }

  function onKeydown(e) {
    if (!e || e.defaultPrevented) return;
    if (e.key !== '/') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.isComposing) return;
    if (isTypingTarget(e.target)) return;

    const site = siteFor(location.hostname);
    if (!site) return;

    // A dialog that is really on screen owns the keyboard; a hidden one does not.
    let dialogUp = false;
    try { dialogUp = anyVisible(document.querySelectorAll(DIALOG_SEL), isVisible); } catch (err) { dialogUp = false; }
    if (dialogUp) return;

    const box = pickSearchBox(visibleBoxes(site));

    // Some sites keep the field behind a magnifier. That trigger is only worth
    // finding when there is no visible box to focus.
    let trigger = null;
    if (!box && site.open) {
      try { trigger = document.querySelector(site.open); } catch (err) { trigger = null; }
      if (!isUsableTrigger(trigger)) trigger = null;
    }

    const action = decideAction(site, !!box, !!trigger);
    if (action === 'none') return;

    e.preventDefault();
    e.stopImmediatePropagation();

    if (action === 'focus') {
      focusBox(box);
      return;
    }

    try { clickTrigger(trigger); } catch (err) { return; }
    focusAfterOpen(site, 0);
  }

  try {
    // window + capture is the earliest phase there is, so a site's own "/"
    // handler (which usually sits on document or a React root) cannot beat us
    // to the key. Only reached on the hosts in SITES.
    window.addEventListener('keydown', onKeydown, true);
  } catch (e) {}
})();
