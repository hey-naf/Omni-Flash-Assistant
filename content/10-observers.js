// OmniAI Assistant - Observers, scroll infra, draft watchers (split from content.js v4.20.5; loads as content/10-observers.js).
'use strict';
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

  const autoSendWatchers = new WeakSet();
  const autoSendInputTimers = new WeakMap();

  function initDraftForTextarea(textarea) {
    if (!textarea) return;
    if (currentTextarea && currentTextarea !== textarea) {
      const oldTimer = autoSendInputTimers.get(currentTextarea);
      if (oldTimer) clearTimeout(oldTimer);
      autoSendInputTimers.delete(currentTextarea);
    }
    currentTextarea = textarea;
    restoreDraft(textarea);
    initDraftSaver(textarea);
    if (autoSendWatchers.has(textarea)) return;
    autoSendWatchers.add(textarea);
    textarea.addEventListener('input', () => {
      if (autoSendEnabled) {
        const existing = autoSendInputTimers.get(textarea);
        if (existing) clearTimeout(existing);
        autoSendInputTimers.set(textarea, setTimeout(runAutoSendCheck, 400));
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

