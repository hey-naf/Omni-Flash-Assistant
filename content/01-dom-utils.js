// OmniAI Assistant - Selectors, finders, text helpers, triggers (split from content.js v4.20.5; loads as content/01-dom-utils.js).
'use strict';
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

  // ===== WHICH COMPOSER OWNS THIS KEYSTROKE =====
  // Measured 2 Nov 2026 on the one long chat that refused Ctrl+Enter: FOUR
  // elements matched the composer selector, `findTextarea()` returned the
  // first visible one (index 1), and the caret sat in a different one. The
  // keydown guards were written as `!ta.contains(e.target)`, so every
  // Ctrl+Enter returned early: nothing sent, nothing swallowed, nothing
  // logged. A fresh chat holds a single composer, which is why only that
  // conversation was broken.
  //
  // Always resolve from the event target. A composer the user is not typing
  // in must never own the keystroke, and must never be the node that decides
  // what happens to it.
  function composerFor(target) {
    try {
      let el = target;
      while (el && el !== document.body) {
        const ce = el.getAttribute ? el.getAttribute('contenteditable') : null;
        if (ce !== null && ce !== 'false') return el;
        const tag = el.tagName;
        if (tag === 'TEXTAREA' || tag === 'INPUT') return el;
        el = el.parentElement;
      }
    } catch (e) {}

    // Site-selector fallback, but only when that node really owns the target.
    let ta = null;
    try { ta = findTextarea(); } catch (e) { ta = null; }
    try {
      if (ta && target && (ta === target || ta.contains(target))) return ta;
    } catch (e) {}
    return null;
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

  // ===== RESOLVE THE SEND CONTROL =====
  // "A control you can actually press": visible, sized, not disabled.
  // Measured 26 Oct 2026 on chatgpt.com: the ONLY element matching the send
  // selector was a legacy `button[aria-label="Send"]` sitting EARLIER in the
  // DOM than the real composer button, and it is both hidden and disabled.
  // `querySelector` returned it, the click landed on nothing, and Ctrl+Enter
  // looked dead while the text sat in the composer. `findSendButton()` would
  // have skipped it (it filters offsetParent), but the `||` in the old call
  // meant it never ran once querySelector found anything at all.
  function isUsableSendControl(el) {
    try {
      if (!el) return false;
      if (el.disabled === true) return false;
      if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
      if (el.offsetParent === null) return false;
      const r = el.getBoundingClientRect();
      return r.width > 10 && r.height > 10;
    } catch (e) { return false; }
  }

  function resolveSendButton(composer) {
    const ta = composer || findTextarea();
    let form = null;
    try { form = (ta && ta.closest) ? ta.closest('form') : null; } catch (e) { form = null; }

    // 1. The site's own selector, filtered to pressable matches only.
    const selector = siteType === 'deepseek'
      ? "div.ds-button--primary[role='button']"
      : (sel.sendButton || '');
    if (selector) {
      let matches = [];
      try { matches = deepQueryAll(selector).filter(isUsableSendControl); } catch (e) { matches = []; }
      if (matches.length) {
        // The composer's own form beats any other send control on the page.
        if (form) {
          const inForm = matches.find(el => {
            try { return form.contains(el); } catch (e) { return false; }
          });
          if (inForm) return inForm;
        }
        return matches[0];
      }
    }

    // 2. A submit button inside the composer's form. This is what ChatGPT's
    //    real send control is now; it carries no legacy aria-label.
    if (form) {
      let submit = [];
      try { submit = [...form.querySelectorAll('button[type="submit"]')].filter(isUsableSendControl); } catch (e) { submit = []; }
      if (submit.length) return submit[submit.length - 1];
    }

    // 3. The older finder, which already filters visibility and walks
    //    fallbacks for every other site.
    const found = findSendButton();
    if (isUsableSendControl(found)) return found;

    return null;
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

