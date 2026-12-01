// OmniAI Assistant - Pixabay helpers.
//
// 1) Promo popups. Pixabay throws two of them over the page after a download:
//    the "Nice one!" thank-you card (Donate / Follow) and the Canva ad banner
//    stacked under it. Both are dismissed the way a human dismisses them: by
//    pressing Escape. We replay the key, then - only if the dialog is still
//    standing - click its own close button.
//
//    The gate matters. Pixabay's image lightbox is also a dialog, and closing
//    that under the user would be hostile, so nothing is touched unless the
//    dialog's text matches one of the promo fingerprints below.
//
// The "/" search shortcut used to live here. It now belongs to
// keyboard-shortcuts.js, which owns the key for every site in one table - two
// listeners competing for the same key is exactly how a shortcut ends up
// firing twice or not at all.
//
// Loads on pixabay.com only, top frame only (see manifest.json).

(function () {
  'use strict';

  // manifest.json does not set all_frames, so this is belt and braces: an ad
  // iframe on the page must never run this.
  if (window.top !== window.self) return;

  // ---- pure core (sliced verbatim by tests/pixabay.mjs) ----
  const PROMO_TEXT_RE = [
    /nice one!/i,
    /this helps keep the creative spirit going/i,
    /try canva pro/i,
    /effortlessly create/i,
    /\bcanva\b/i
  ];

  const DIALOG_SEL = '[role="dialog"],[aria-modal="true"],dialog[open]';
  const DIALOG_LOOSE_SEL = '[class*="modal" i],[class*="overlay" i],[class*="popup" i],[class*="dialog" i],[id*="modal" i],[id*="popup" i]';
  const CLOSE_SEL = '[aria-label*="close" i],[title*="close" i],button[class*="close" i],[class*="modal__close" i]';

  const ESC_INIT = {
    key: 'Escape', code: 'Escape', keyCode: 27, which: 27,
    bubbles: true, cancelable: true, composed: true
  };

  function isPromoText(text) {
    if (!text) return false;
    return PROMO_TEXT_RE.some(re => re.test(text));
  }
  // ---- end pure core ----

  // ---- dismiss core (sliced verbatim by tests/pixabay.mjs) ----
  const TRIES_ATTR = 'data-omniai-esc-tries';
  const MAX_TRIES = 3;
  const CLOSE_DELAY_MS = 700;

  function dismiss(node) {
    const tries = parseInt(node.getAttribute(TRIES_ATTR), 10) || 0;
    if (tries >= MAX_TRIES) return false;
    node.setAttribute(TRIES_ATTR, String(tries + 1));

    pressEscape(node);

    // The page may need a frame or two to unmount the dialog. Only reach for
    // the close button once Escape has visibly failed.
    setTimeout(() => {
      if (!isVisible(node)) return;
      clickClose(node);
    }, CLOSE_DELAY_MS);

    return true;
  }
  // ---- end dismiss core ----

  function isVisible(el) {
    if (!el || el.isConnected === false) return false;
    let rect;
    try { rect = el.getBoundingClientRect(); } catch (e) { return false; }
    if (!rect || rect.width < 40 || rect.height < 30) return false;
    let cs;
    try { cs = getComputedStyle(el); } catch (e) { return false; }
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (parseFloat(cs.opacity || '1') < 0.05) return false;
    return true;
  }

  function pressEscape(node) {
    const targets = [];
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) targets.push(active);
    if (node) targets.push(node);
    // React listens on its own root container, not on document, so the key has
    // to be replayed on several nodes to cover plain listeners, React roots and
    // anything watching the window.
    targets.push(document.body, document.documentElement, document, window);

    for (const t of targets) {
      if (!t) continue;
      try { t.dispatchEvent(new KeyboardEvent('keydown', ESC_INIT)); } catch (e) {}
      try { t.dispatchEvent(new KeyboardEvent('keyup', ESC_INIT)); } catch (e) {}
    }
  }

  function clickClose(node) {
    let btn = null;
    try { btn = node.querySelector(CLOSE_SEL); } catch (e) { btn = null; }
    if (!btn || !isVisible(btn)) return false;
    try { btn.click(); return true; } catch (e) { return false; }
  }

  // ---- detection ----
  function strictDialogs() {
    const out = [];
    let nodes;
    try { nodes = document.querySelectorAll(DIALOG_SEL); } catch (e) { return out; }
    for (const node of nodes) {
      if (!isVisible(node)) continue;
      if (!isPromoText(node.innerText || '')) continue;
      out.push(node);
    }
    return out;
  }

  // Only used when a mutation looked promo-ish, because this selector is broad.
  function looseDialogs() {
    const out = [];
    let nodes;
    try { nodes = document.querySelectorAll(DIALOG_LOOSE_SEL); } catch (e) { return out; }
    for (const node of nodes) {
      if (out.some(seen => seen.contains(node))) continue;
      if (!isVisible(node)) continue;
      // A result card that happens to mention Canva is not an overlay. Only
      // take nodes the page has lifted out of the flow.
      let cs;
      try { cs = getComputedStyle(node); } catch (e) { continue; }
      if (!cs || (cs.position !== 'fixed' && cs.position !== 'absolute' && cs.position !== 'sticky')) continue;
      const text = (node.innerText || '').slice(0, 4000);
      if (!isPromoText(text)) continue;
      out.push(node);
    }
    return out;
  }

  let scanTimer = 0;
  let promoHint = false;

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      scan();
    }, 350);
  }

  function scan() {
    if (!document.body) return;
    const found = strictDialogs();
    if (promoHint) {
      promoHint = false;
      for (const node of looseDialogs()) {
        if (!found.includes(node)) found.push(node);
      }
    }
    for (const node of found) dismiss(node);
  }

  function looksPromoish(node) {
    if (!node || node.nodeType !== 1) return false;
    const label = (node.id || '') + ' ' + (typeof node.className === 'string' ? node.className : '');
    if (/modal|overlay|popup|dialog|promo|advert|sponsor|canva|donate/i.test(label)) return true;
    try { if (node.matches && node.matches(DIALOG_SEL)) return true; } catch (e) {}
    const text = node.textContent || '';
    if (text.length > 0 && text.length < 4000 && isPromoText(text)) return true;
    return false;
  }

  function startObserver() {
    const root = document.documentElement;
    if (!root || typeof MutationObserver !== 'function') return;
    const mo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node && node.nodeType === 1 && looksPromoish(node)) {
            promoHint = true;
            scheduleScan();
            return;
          }
        }
      }
    });
    try { mo.observe(root, { childList: true, subtree: true }); } catch (e) {}
  }

  // ---- boot ----
  try {
    // The popup can already be on screen when we start (or arrive with the
    // first paint), so the very first scan is allowed the broad selector too.
    promoHint = true;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => { promoHint = true; scan(); startObserver(); }, { once: true });
    } else {
      scan();
      startObserver();
    }
    // Pixabay is a SPA: a soft navigation can mount the page after our first scan.
    window.addEventListener('load', () => { promoHint = true; scheduleScan(); }, { once: true });
  } catch (e) {}
})();
