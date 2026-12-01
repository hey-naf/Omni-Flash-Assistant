// OmniAI Assistant - Token analytics tracker (split from content.js v4.20.5; loads as content/15-token-analytics.js).
'use strict';
  // ===== REAL-TIME TOKEN ANALYTICS TRACKER =====
  function setupTokenAnalyticsTracker() {
    if (siteType === 'unknown') return;

    let currentPromptText = '';
    let currentPromptTokens = 0;

    const recordPromptTokens = () => {
      const ta = findTextarea();
      if (ta) {
        const text = ta.value || ta.innerText || ta.textContent || '';
        if (text.trim().length > 0) {
          currentPromptText = text.trim();
          currentPromptTokens = Math.ceil(currentPromptText.length / 4);
          captureResponseAndRecordTokens(currentPromptText, currentPromptTokens);
        }
      }
    };

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const ta = findTextarea();
      if (!ta || (!ta.contains(e.target) && ta !== e.target)) return;

      if (claudeEnterDisable) {
        if (e.ctrlKey || e.metaKey) {
          recordPromptTokens();
        }
      } else {
        if (!e.shiftKey) {
          recordPromptTokens();
        }
      }
    }, true);

    document.addEventListener('click', (e) => {
      // Skip our own programmatic send-button click (see 11-enter-keys.js),
      // or every Ctrl+Enter records token usage twice.
      try { if (Date.now() < suppressSendButtonClickUntil) return; } catch (err) {}
      const sendBtnSelector = SELECTORS[siteType]?.sendButton;
      let isSendBtn = false;
      if (sendBtnSelector && (e.target.closest(sendBtnSelector) || (e.target.matches && e.target.matches(sendBtnSelector)))) {
        isSendBtn = true;
      } else {
        const btn = e.target.closest && e.target.closest('button, [role="button"], div.ds-button--primary');
        if (btn) {
          const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
          const testId = (btn.getAttribute('data-testid') || '').toLowerCase();
          if (aria.includes('send') || aria.includes('submit') || aria.includes('发送') || testId.includes('send')) {
            isSendBtn = true;
          }
        }
      }
      if (isSendBtn) {
        recordPromptTokens();
      }
    }, true);
  }

  function captureResponseAndRecordTokens(promptText, promptTokens) {
    const modelNames = {
      claude: 'Claude 3.5 Sonnet',
      chatgpt: 'ChatGPT GPT-4o',
      deepseek: 'DeepSeek R1',
      gemini: 'Gemini 1.5 Pro',
      qwen: 'Qwen 2.5'
    };

    const startTime = Date.now();

    // Check DOM after response finishes generating
    const checkInterval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      let isGenerating = false;

      if (siteType === 'claude') {
        isGenerating = !!document.querySelector('.is-generating, [data-is-streaming="true"]');
      } else if (siteType === 'chatgpt') {
        isGenerating = !!document.querySelector('button[aria-label="Stop generating"], .result-streaming');
      } else if (siteType === 'deepseek') {
        isGenerating = !!document.querySelector('.ds-icon--stop, [class*="stop"]');
      } else if (siteType === 'gemini') {
        isGenerating = !!document.querySelector('mat-icon[fonticon="stop"]');
      }

      if (!isGenerating || elapsed > 60000) {
        clearInterval(checkInterval);
        
        let responseText = '';
        if (siteType === 'claude') {
          const els = document.querySelectorAll('.font-claude-message, [data-is-streaming]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'chatgpt') {
          const els = document.querySelectorAll('.markdown, [data-message-author-role="assistant"]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'deepseek') {
          const els = document.querySelectorAll('.ds-markdown, .ds-message-content');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else if (siteType === 'gemini') {
          const els = document.querySelectorAll('message-content, .model-response-text');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        } else {
          const els = document.querySelectorAll('.markdown, [class*="response"], [class*="message"]');
          if (els.length > 0) responseText = els[els.length - 1].innerText || '';
        }

        const responseTokens = Math.ceil((responseText.length || 200) / 4);

        chrome.runtime.sendMessage({
          type: 'RECORD_TOKEN_USAGE',
          data: {
            model: siteType,
            modelName: modelNames[siteType] || siteType,
            promptChars: promptText.length,
            responseChars: responseText.length || 200,
            inputTokens: promptTokens,
            outputTokens: responseTokens
          }
        }).catch(() => {});
      }
    }, 1500);
  }

  // Wait for DOM
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDOM);
  } else {
    initDOM();
  }

