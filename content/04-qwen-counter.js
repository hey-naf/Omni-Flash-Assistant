// OmniAI Assistant - Qwen token counter (split from content.js v4.20.5; loads as content/04-qwen-counter.js).
'use strict';
  // ===== TOKEN COUNTER SYSTEM (Qwen Only) =====
  let qwenCounterEl = null;

  function estimateTokens(text) {
    if (!text) return 0;
    const chars = text.length;
    const words = text.split(/\s+/).filter(w => w.length > 0).length;
    return Math.round((chars / 4) + (words * 0.3));
  }

  function getQwenMessagesText() {
    const textBlocks = [];
    const elements = deepQueryAll('*');
    elements.forEach(el => {
      if (el.offsetParent === null) return;
      if (['BUTTON', 'INPUT', 'TEXTAREA', 'ICON', 'SVG', 'STYLE', 'SCRIPT'].includes(el.tagName)) return;
      if (el.closest('[class*="button"], [class*="icon"], [class*="meta"]')) return;
      
      const txt = (el.innerText || "").trim();
      if (!txt || txt.length < 10) return;
      
      // Ignore Qwen default layout UI
      if (txt.includes('Thinking completed') || txt.includes('How can I help') || txt.includes('Auto') || txt.includes('Subscribe')) {
        return;
      }
      
      if (!textBlocks.includes(txt)) {
        textBlocks.push(txt);
      }
    });
    return textBlocks;
  }

  function updateQwenCounter() {
    if (!isOnQwen || !qwenCounterEnabled) {
      hideQwenCounter();
      return;
    }

    try {
      const texts = getQwenMessagesText();
      let totalTokens = 0;
      texts.forEach(txt => {
        totalTokens += estimateTokens(txt);
      });

      // Count input textarea
      const ta = findTextarea();
      if (ta) {
        totalTokens += estimateTokens(ta.value || ta.textContent || "");
      }

      renderQwenCounter(totalTokens);
    } catch(e) {}
  }

  function renderQwenCounter(count) {
    if (!qwenCounterEl) {
      qwenCounterEl = document.createElement('div');
      qwenCounterEl.className = 'fc-qwen-counter-root';
      qwenCounterEl.dataset.qwenClassic = "ui";
      qwenCounterEl.innerHTML = `
        <div class="fc-counter-header">
          <span class="fc-counter-count">0</span>
          <span class="fc-counter-limit">/ 1M</span>
        </div>
        <div class="fc-counter-track">
          <div class="fc-counter-fill"></div>
        </div>
      `;
      document.body.appendChild(qwenCounterEl);
    }

    qwenCounterEl.style.display = 'flex';
    
    const limit = 1000000; // 1M Limit
    const pct = Math.min(1, count / limit);

    const fill = qwenCounterEl.querySelector('.fc-counter-fill');
    const countEl = qwenCounterEl.querySelector('.fc-counter-count');

    if (countEl) countEl.textContent = count.toLocaleString();
    
    if (fill) {
      fill.style.width = (pct * 100) + '%';
      fill.className = 'fc-counter-fill';
      if (pct >= 0.9) fill.classList.add('crit');
      else if (pct >= 0.75) fill.classList.add('warn');
    }
  }

  function hideQwenCounter() {
    if (qwenCounterEl) {
      qwenCounterEl.style.display = 'none';
    }
  }

