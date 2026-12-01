(function() {
  if (window.__fishCharCounterInjected) return;
  window.__fishCharCounterInjected = true;

  let enabled = true;

  chrome.storage.sync.get({ fishAudioEnabled: true }, (r) => {
    enabled = r.fishAudioEnabled;
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.fishAudioEnabled) enabled = changes.fishAudioEnabled.newValue;
  });

  const badge = document.createElement('div');
  badge.id = '__fish-char-counter';
  badge.style.cssText = `
    position: fixed;
    bottom: 20px;
    left: 90px;
    z-index: 2147483647;
    background: rgba(0, 0, 0, 0.65);
    color: #fff;
    padding: 2px 8px;
    border-radius: 10px;
    font-size: 12px;
    font-family: system-ui, -apple-system, sans-serif;
    line-height: 1.4;
    pointer-events: none;
    user-select: none;
    opacity: 0;
    transition: opacity 0.15s ease;
    box-shadow: 0 1px 4px rgba(0,0,0,0.2);
  `;
  document.body.appendChild(badge);

  function update() {
    if (!enabled) { badge.style.opacity = '0'; return; }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      badge.style.opacity = '0';
      return;
    }
    const count = sel.toString().length;
    badge.textContent = count === 1 ? `${count} char` : `${count} chars`;
    badge.style.opacity = '1';
  }

  document.addEventListener('selectionchange', update);
  document.addEventListener('mouseup', update);
  update();
})();
