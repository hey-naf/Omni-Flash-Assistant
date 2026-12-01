// OmniAI Assistant - Master init (calls registerEnterKeyHandlers) (split from content.js v4.20.5; loads as content/12-init.js).
'use strict';
  function initDOM() {
    chrome.runtime.sendMessage({ action: "getTabId" }, (response) => {
      if (response && response.tabId) {
        tabId = response.tabId;
      }
      
      // Read synced settings
      chrome.storage.sync.get({
        qwenCounterEnabled: true,
        qwenTabTitleEnabled: true,
        draftSaverEnabled: true,
        draftIgnoredKeywords: "Ready?, veo, ok, hi, hello",
        qwenThemeEnabled: true,
        scrollBottomEnabled: true,
        claudeEnterDisable: true,
        qwenCustomColors: [
          { from: '#0a28f0', to: '#5048c6' },
          { from: '#0025e6', to: '#3e37ad' }
        ]
      }, async (settings) => {
        qwenCounterEnabled = settings.qwenCounterEnabled;
        qwenTabTitleEnabled = settings.qwenTabTitleEnabled !== false;
        draftSaverEnabled = settings.draftSaverEnabled;
        draftIgnoredKeywords = settings.draftIgnoredKeywords || "Ready?, veo, ok, hi, hello";
        qwenThemeEnabled = settings.qwenThemeEnabled;
        scrollBottomEnabled = settings.scrollBottomEnabled;
        claudeEnterDisable = settings.claudeEnterDisable === true;
        qwenCustomColors = settings.qwenCustomColors;

        if (isOnQwen) {
          initQwenTitleOnce();
        }
        if (isOnChatGPT) {
          initChatGPTModelDisclaimer();
        }
        
        // Load Auto-Send dynamically per tab, default to false
        autoSendEnabled = settings.qwenAutoSendEnabled === true;
        if (tabId) {
          const local = await chrome.storage.local.get(`autoSend_${tabId}`);
          if (local[`autoSend_${tabId}`] !== undefined) {
            autoSendEnabled = local[`autoSend_${tabId}`];
          }
        }
      
      const textarea = findTextarea();
      if (textarea) {
        initDraftForTextarea(textarea);
      } else {
        watchForTextarea();
      }
      startTextareaWatcher();
      startSpaUrlWatcher();
      setupGlobalSendDraftHandlers();
      registerEnterKeyHandlers();

      // Global shortcut: Ctrl + Alt + S to scroll to bottom on Qwen
      document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS')) {
          if (isOnQwen && scrollBottomEnabled) {
            e.preventDefault();
            scrollToBottomQwen();
            showOmniToast("Scrolled to bottom");
          }
        }
      }, { capture: true });
      
      startObservers();
      setupTokenAnalyticsTracker();
      
      if (isOnQwen) {
        updateDynamicBrandColors(settings.qwenCustomColors);
        applyClassicThemeState(qwenThemeEnabled);
        
        injectScrollButton();

        if (qwenCounterEnabled) {
          updateQwenCounter();
          if (textarea) {
            textarea.addEventListener('input', updateQwenCounter);
          }
        }
      }
    });
  });
}

