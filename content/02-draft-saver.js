// OmniAI Assistant - Draft save and restore (split from content.js v4.20.5; loads as content/02-draft-saver.js).
'use strict';
  // ===== DRAFT SAVER SYSTEM =====
  const MAX_DRAFTS = 30;
  let isSendingDraftSuppression = false;
  let draftSuppressionTimer = null;

  // Text this script wrote into a composer itself (restoreDraft). `setNativeValue()`
  // dispatches a synthetic `input` to wake the site's React state, and the draft
  // saver listens to `input` — so a restored draft used to be written straight back
  // as a NEW draft for whatever chat was open. That is how one stale message became
  // a draft in every conversation of the tab, and why it survived being sent.
  let lastProgrammaticText = '';

  // Texts this tab has already sent, per chat. A draft whose text matches a send
  // from the same chat is a leftover, not an unsent message. sessionStorage: it
  // survives a reload, dies with the tab, and never syncs anywhere.
  const SENT_GUARD_KEY = 'omniai_sent_drafts';

  function draftTextHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return hash.toString(36);
  }

  function readSentGuards() {
    try { return JSON.parse(sessionStorage.getItem(SENT_GUARD_KEY) || '{}') || {}; } catch(e) { return {}; }
  }

  function rememberSentText(chatId, text) {
    try {
      const trimmed = (text || '').trim();
      if (!chatId || !trimmed) return;
      const guards = readSentGuards();
      guards[chatId] = { h: draftTextHash(trimmed), at: Date.now() };
      const ids = Object.keys(guards);
      if (ids.length > 20) ids.slice(0, ids.length - 20).forEach(k => delete guards[k]);
      sessionStorage.setItem(SENT_GUARD_KEY, JSON.stringify(guards));
    } catch(e) {}
  }

  function wasSentInThisTab(chatId, text) {
    try {
      const guard = readSentGuards()[chatId];
      return !!(guard && guard.h === draftTextHash((text || '').trim()));
    } catch(e) { return false; }
  }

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

  async function saveDraft(text, ev) {
    if (!draftSaverEnabled) return;
    try {
      const chatId = getChatId();
      const key = `${siteType}Draft_${chatId}`;
      const trimmed = (text || "").trim();
      if (!trimmed || isIgnoredDraftKeyword(trimmed)) {
        // Clearing is always allowed, whoever emptied the box: an empty composer
        // holds no unsent message.
        await chrome.storage.local.remove(key);
        return;
      }
      if (isSendingDraftSuppression) return;
      // A synthetic `input` that only echoes the text we just restored is not
      // typing, and must not become a draft for this chat.
      if (trimmed === lastProgrammaticText && !(ev && ev.isTrusted === true)) return;
      await chrome.storage.local.set({ [key]: text });
      pruneDrafts();
    } catch(e) {}
  }

  async function restoreDraft(textarea) {
    if (!draftSaverEnabled || !textarea || isSendingDraftSuppression) return;
    try {
      const chatId = getChatId();
      const key = `${siteType}Draft_${chatId}`;
      // Only the draft that belongs to THIS chat. The old lookup fell back to
      // `${siteType}Draft_default` and `${siteType}Draft_default_<tabId>`, so a
      // message typed once on the site's home page was painted into every
      // conversation opened in that tab — including a brand-new chat, which is
      // exactly the "already sent text is back in the composer" report.
      const result = await chrome.storage.local.get(key);
      const raw = result[key];
      const val = (typeof raw === 'string' ? raw : (raw?.text || '')) || '';
      if (!val.trim()) return;
      if ((textarea.value || textarea.textContent || "").trim() !== "") return;
      if (wasSentInThisTab(chatId, val)) {
        await chrome.storage.local.remove(key);
        return;
      }
      lastProgrammaticText = val.trim();
      setNativeValue(textarea, val);
      console.log("OmniAI Assistant: Restored draft for chat session:", chatId);
    } catch(e) {}
  }

  async function clearDraft(targetId) {
    try {
      const chatId = targetId || getChatId();
      // Only this chat. The old version also deleted `${siteType}Draft_default`
      // and the tab-wide key, which threw away a genuinely unsent draft left on
      // the site's home page because you sent something in a conversation.
      const keysToRemove = [`${siteType}Draft_${chatId}`].filter(Boolean);

      await chrome.storage.local.remove(keysToRemove);
      console.log("OmniAI Assistant: Cleared draft for chat session:", chatId, keysToRemove);
    } catch(e) {}
  }

  function handleSendAction(source = 'send') {
    // One physical send fires several of our listeners (Ctrl+Enter hits two
    // keydown handlers, and our own programmatic send-button click hits the
    // click handler). Collapse them: same send = one clear, one log.
    const nowMs = Date.now();
    if (nowMs - lastSendActionAt < 800) return;
    lastSendActionAt = nowMs;
    const currentId = getChatId();
    const composer = currentTextarea || findTextarea();
    const sentText = getElementText(composer).trim();
    console.log(`OmniAI Assistant: Send action detected (${source}), clearing draft for session:`, currentId);
    // Remember what left this chat. If a copy of it ever turns up as a stored
    // draft, restoreDraft() refuses it instead of putting a sent message back.
    if (sentText) rememberSentText(currentId, sentText);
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

  // One textarea gets one set of listeners for the life of the page. Qwen and
  // Gemini re-render composers and the observer can hand us the same node again;
  // adding a second set makes one keystroke save the same draft several times.
  const draftSaverWired = new WeakSet();
  function initDraftSaver(textarea) {
    if (!textarea || draftSaverWired.has(textarea)) return;
    draftSaverWired.add(textarea);
    
    const updateDraft = (ev) => {
      if (isSendingDraftSuppression) return;
      const text = getElementText(textarea);
      saveDraft(text, ev);
    };

    // Save draft on input, keyup, and change
    textarea.addEventListener('input', updateDraft);
    textarea.addEventListener('keyup', updateDraft);
    textarea.addEventListener('change', updateDraft);

    // On paste, delay slightly so rich text editors (ProseMirror/React/Vue) finish DOM updates
    textarea.addEventListener('paste', (ev) => {
      setTimeout(() => updateDraft(ev), 50);
      setTimeout(() => updateDraft(ev), 200);
      setTimeout(() => updateDraft(ev), 500);
    });
  }

  let globalSendListenersRegistered = false;
  let lastSendActionAt = 0;
  // Set by 11-enter-keys.js before its programmatic send-button click so the
  // click listeners below (and the token tracker's) ignore our own click.
  // Real user clicks are trusted events seconds apart; this window is 1.5 s.
  let suppressSendButtonClickUntil = 0;
  function setupGlobalSendDraftHandlers() {
    if (globalSendListenersRegistered) return;
    globalSendListenersRegistered = true;

    // 1. Keyboard Send Listener (Capture Phase)
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      // An IME commit (Chinese/Japanese input) fires Enter without sending. Treating
      // that as a send threw the draft away mid-sentence.
      if (e.isComposing || e.keyCode === 229) return;
      // 4.23.2: match the composer that owns the caret. findTextarea() returns
      // the first visible match, and a long chat can hold several.
      const ta = composerFor(e.target);
      if (!ta) return;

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
      // Ignore the click our own Ctrl+Enter handler makes programmatically.
      if (Date.now() < suppressSendButtonClickUntil) return;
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
        // 4.23.0: ChatGPT's first send control in DOM order is a hidden, disabled
        // legacy button. findSendButton() skips it on visibility, but the click on
        // the real one then never matched here, so the draft was never cleared.
        const activeBtn = resolveSendButton();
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

