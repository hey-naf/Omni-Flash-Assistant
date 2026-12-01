// OmniAI Assistant - ChatGPT model names (split from content.js v4.20.5; loads as content/14-chatgpt-models.js).
'use strict';
  // ==============================================================================
  // CHATGPT MODEL REVEAL IN DISCLAIMER FOOTER
  // ==============================================================================
  function initChatGPTModelDisclaimer() {
    if (!isOnChatGPT) return;

    // Default known official internal titles from ChatGPT catalog
    const chatgptOfficialTitles = {
      'gpt-5-6': 'GPT-5.6 Luna',
      'gpt-5.6-terra-wm': 'GPT-5.6 Luna',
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
      'o3-mini': 'o3-mini',
      'gpt-6': 'GPT-6 Luna',
      'gpt-6-mini': 'GPT-6 Luna'
    };

    // Our overrides win over the live catalog. OpenAI's own catalog titles
    // gpt-6 as plain "GPT-6" (proven Oct 2026), but the free tier runs Luna,
    // so we display the family name. Re-applied after every catalog merge.
    const chatgptTitleOverrides = {
      'gpt-6': 'GPT-6 Luna',
      'gpt-6-mini': 'GPT-6 Luna'
    };

    // Slugs arrive in variant spellings (case, underscores, stray spaces).
    // Normalize before every map lookup so a variant never misses the map
    // and falls through to the prettifier with a wrong name.
    function normChatGPTSlug(slug) {
      return String(slug || '').trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-');
    }

    // Safety net for model slugs we have never seen: build a readable name
    // instead of echoing the raw slug in the footer.
    function prettyChatGPTSlug(slug) {
      let s = normChatGPTSlug(slug);
      let thinking = false;
      let mini = false;
      if (/t-mini-mini/i.test(s)) {
        mini = true;
      } else if (/t-mini/i.test(s) || /thinking/i.test(s)) {
        thinking = true;
      } else if (/mini/i.test(s)) {
        mini = true;
      }
      s = s.replace(/-wm$/i, '')
           .replace(/-?t-mini-mini/i, '')
           .replace(/-?t-mini/i, '')
           .replace(/-?mini/i, '')
           .replace(/thinking/i, '');
      const vm = s.match(/gpt-(\d+)(?:[.-](\d+))?/i);
      let name = vm ? (vm[2] ? `GPT-${vm[1]}.${vm[2]}` : `GPT-${vm[1]}`) : s;
      const fam = s.match(/luna|astra|sol|terra/i);
      if (fam) name += ' ' + fam[0][0].toUpperCase() + fam[0].slice(1).toLowerCase();
      if (thinking) name += ' (Thinking)';
      else if (mini) name += ' (Mini)';
      return name;
    }

    let activeModelSlug = 'gpt-6'; // Current default ChatGPT model
    let isThinkingActive = false;
    let lastCheckedPath = location.pathname;
    // Cached disclaimer node. Found by text, not by label, because ChatGPT
    // keeps renaming the element (the old [data-testid="thread-disclaimer"]
    // is gone as of Oct 2026). Reused while connected so the constantly
    // firing observer stays cheap; re-scanned once after navigation.
    let cachedDisclaimer = null;

    function findDisclaimerEl() {
      if (cachedDisclaimer && cachedDisclaimer.isConnected) {
        const t = (cachedDisclaimer.textContent || '').toLowerCase();
        if (t.includes('can make mistakes')) return cachedDisclaimer;
      }
      cachedDisclaimer = null;
      const byTestId = document.querySelector('[data-testid="thread-disclaimer"]');
      if (byTestId) {
        cachedDisclaimer = byTestId;
        return byTestId;
      }
      // Slow path: the smallest element whose whole text is basically the
      // disclaimer line. Ancestor containers hold the whole thread (long),
      // so the shortest match is the leaf disclaimer itself.
      let best = null;
      let bestLen = Infinity;
      const els = document.querySelectorAll('div, p, span, footer, small');
      for (const el of els) {
        const t = (el.textContent || '').trim();
        if (t.length >= 10 && t.length < 120 && t.toLowerCase().includes('can make mistakes') && t.length < bestLen) {
          best = el;
          bestLen = t.length;
        }
      }
      cachedDisclaimer = best;
      return best;
    }

    // Restore last known model slug for this conversation or session if available
    try {
      const saved = sessionStorage.getItem(`omniai_chatgpt_model_${location.pathname}`) ||
                    sessionStorage.getItem('omniai_chatgpt_last_model');
      if (saved && normChatGPTSlug(saved) !== 'auto') activeModelSlug = normChatGPTSlug(saved);
    } catch(e) {}

    function getActiveTitle() {
      const slug = normChatGPTSlug(activeModelSlug);
      let base = chatgptOfficialTitles[slug] || prettyChatGPTSlug(slug);
      if (!base || base.toLowerCase() === 'auto') {
        return isThinkingActive ? 'GPT-6 Luna (Thinking)' : 'GPT-6 Luna';
      }
      if (isThinkingActive && !/thinking/i.test(base)) {
        // Thinking wins over Mini: one suffix only, never "(Mini) (Thinking)".
        base = base.replace(/\s*\(Mini\)\s*/i, '').trim() + ' (Thinking)';
      }
      return base;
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

    // Instant click detection for the Think pill in the composer.
    // Thinking display derives from the isThinkingActive flag (read from the
    // DOM on every update), so no slug guessing here.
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
          applyDisclaimerUpdate();
        }, 50);
      }
    }, true);

    // Listen for model messages from interceptor.js (catalog & active model updates)
    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'OMNIAI_CHATGPT_MODEL_DATA') {
        if (event.data.action === 'catalog' && event.data.models) {
          const clean = {};
          for (const [k, v] of Object.entries(event.data.models)) {
            if (normChatGPTSlug(k) !== 'auto') clean[normChatGPTSlug(k)] = v;
          }
          Object.assign(chatgptOfficialTitles, clean);
          Object.assign(chatgptOfficialTitles, chatgptTitleOverrides);
          applyDisclaimerUpdate();
        } else if (event.data.action === 'active_model' && event.data.modelSlug) {
          if (normChatGPTSlug(event.data.modelSlug) !== 'auto') {
            activeModelSlug = normChatGPTSlug(event.data.modelSlug);
          }
          if (typeof event.data.isThinking === 'boolean') {
            isThinkingActive = event.data.isThinking;
          }
          if (/t-mini(?!-mini)|thinking/i.test(activeModelSlug)) {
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
          if (saved && normChatGPTSlug(saved) !== 'auto') activeModelSlug = normChatGPTSlug(saved);
        } catch(e) {}
      }

      // Check DOM Think button state if available
      const domThink = checkThinkButtonInDom();
      if (domThink !== null) {
        isThinkingActive = domThink;
      }

      const disclaimer = findDisclaimerEl();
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

