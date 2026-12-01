// OmniAI Assistant - Panel-page messaging (split from content.js v4.20.5; loads as content/09-messaging.js).
'use strict';
  // ===== MESSAGING LISTENERS =====
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      if (msg.type === "getStatus") {
        sendResponse({
          ok: true,
          running: running,
          cursor: cursor,
          total: queue.length,
          queue: queue,
          autoSendEnabled: autoSendEnabled
        });
        return;
      }
      
      if (msg.type === "start") {
        queue = msg.queue || [];
        cursor = msg.cursor || 0;
        quietTimeSec = msg.quietTime || 1;
        gapTimeSec = msg.gapTime || 1;
        if (msg.errorCooldownSec !== undefined) {
          const v = parseFloat(msg.errorCooldownSec);
          if (!isNaN(v) && v > 0) qwenErrorCooldownSec = v;
        }
        if (msg.errorMaxRetries !== undefined) {
          const v = parseInt(msg.errorMaxRetries, 10);
          if (!isNaN(v) && v >= 1) qwenErrorMaxRetries = v;
        }
        consecutiveQwenFailures = 0;
        
        // Save queue by chatId for crash recovery
        const startChatId = getChatId();
        chrome.storage.local.set({ 
          [`promptQueue_${startChatId}`]: queue,
          [`queueCursor_${startChatId}`]: cursor
        });

        if (!running) {
          running = true;
          syncKeepAliveState();
          runAutomationLoop();
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "getChatId") {
        sendResponse({ ok: true, chatId: getChatId() });
        return;
      }

      if (msg.type === "INSERT_DRAFT") {
        const ta = findTextarea() || currentTextarea;
        if (ta && msg.text) {
          setNativeValue(ta, msg.text);
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: "Prompt textarea not found" });
        }
        return;
      }

      if (msg.type === "stop") {
        running = false;
        syncKeepAliveState();
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "setCursor") {
        cursor = msg.cursor || 0;
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "updateQueue") {
        queue = msg.queue || [];
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "updatePacing") {
        quietTimeSec = msg.quietTime || 1;
        gapTimeSec = msg.gapTime || 1;
        if (msg.errorCooldownSec !== undefined) {
          const v = parseFloat(msg.errorCooldownSec);
          if (!isNaN(v) && v > 0) qwenErrorCooldownSec = v;
        }
        if (msg.errorMaxRetries !== undefined) {
          const v = parseInt(msg.errorMaxRetries, 10);
          if (!isNaN(v) && v >= 1) qwenErrorMaxRetries = v;
        }
        sendResponse({ ok: true });
        return;
      }

      if (msg.type === "lazyCopy") {
        Promise.resolve()
          .then(() => performLazyCopy(msg.options || {}))
          .then((res) => {
            if (res && res.ok && res.text) {
              try {
                navigator.clipboard.writeText(res.text).catch(() => {});
              } catch(e) {}
            }
            try {
              sendResponse({
                ok: res?.ok,
                text: res?.text,
                title: res?.title || getChatTitle(),
                replyCount: res?.replyCount,
                trimmedCount: res?.trimmedCount,
                reasoningRemovedCount: res?.reasoningRemovedCount,
                error: res?.error
              });
            } catch(e) {}
          })
          .catch((err) => {
            try { sendResponse({ ok: false, error: err?.message || String(err) }); } catch(e) {}
          });
        return true;
      }

      if (msg.type === "applySettings") {
        qwenCounterEnabled = msg.qwenCounterEnabled;
        draftSaverEnabled = msg.draftSaverEnabled;
        if (msg.draftIgnoredKeywords !== undefined) {
          draftIgnoredKeywords = msg.draftIgnoredKeywords;
          pruneDrafts();
        }
        autoSendEnabled = msg.qwenAutoSendEnabled;
        scrollBottomEnabled = msg.scrollBottomEnabled;
        claudeEnterDisable = msg.claudeEnterDisable === true;
        const oldTheme = qwenThemeEnabled;
        qwenThemeEnabled = msg.qwenThemeEnabled;
        
        // If auto-send was just enabled, check immediately for text to send
        if (autoSendEnabled) {
          autoSendPending = true;
          runAutoSendCheck();
        } else {
          autoSendPending = false;
          autoSendWaiting = false;
        }
        syncKeepAliveState();
        
        if (isOnQwen) {
          if (qwenCounterEnabled) updateQwenCounter();
          else hideQwenCounter();

          toggleScrollButton(scrollBottomEnabled);
          
          chrome.storage.sync.get("qwenCustomColors", (storage) => {
            qwenCustomColors = storage.qwenCustomColors || [];
            updateDynamicBrandColors(qwenCustomColors);
            if (qwenThemeEnabled) {
              applyClassicThemeState(true, true);
            } else if (oldTheme !== qwenThemeEnabled) {
              applyClassicThemeState(false);
            }
            sendResponse({ ok: true });
          });
          return true; // Keep message channel open for async response
        } else {
          sendResponse({ ok: true });
          return;
        }
      }
    } catch(err) {
      sendResponse({ ok: false, error: err.message });
    }
  });

