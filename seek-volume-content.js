(function() {
  let masterEnabled = true;
  let seekVolumeSites = [
    { id: 'site_yt', url: 'youtube.com', enabled: true },
    { id: 'site_rido', url: 'https://ridomovies.su/', enabled: true }
  ];

  function cleanUrl(rawUrl) {
    if (!rawUrl) return '';
    let cleaned = rawUrl.toLowerCase().trim();
    cleaned = cleaned.replace(/^https?:\/\//i, '');
    cleaned = cleaned.replace(/^www\./i, '');
    cleaned = cleaned.replace(/\/.*$/, '');
    cleaned = cleaned.replace(/\*$/, '');
    return cleaned;
  }

  function isCurrentSiteEnabled() {
    if (!masterEnabled) return false;
    if (!Array.isArray(seekVolumeSites) || seekVolumeSites.length === 0) return false;

    const candidates = [];

    // 1. Current window host and URL
    if (window.location.hostname) {
      candidates.push(window.location.hostname.toLowerCase());
      candidates.push(window.location.href.toLowerCase());
    }

    // 2. Document referrer (very common for player iframes)
    if (document.referrer) {
      candidates.push(document.referrer.toLowerCase());
    }

    // 3. Ancestor origins (Chromium browser frame security hierarchy)
    if (window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0) {
      for (let i = 0; i < window.location.ancestorOrigins.length; i++) {
        candidates.push(window.location.ancestorOrigins[i].toLowerCase());
      }
    }

    // 4. Try window.top location if same-origin
    try {
      if (window.top && window.top.location && window.top.location.href) {
        candidates.push(window.top.location.href.toLowerCase());
        candidates.push(window.top.location.hostname.toLowerCase());
      }
    } catch (e) {}

    return seekVolumeSites.some(site => {
      if (!site || site.enabled === false || !site.url) return false;
      const target = cleanUrl(site.url);
      if (!target) return false;
      return candidates.some(c => c.includes(target));
    });
  }

  // Load configuration from sync storage
  chrome.storage.sync.get({ ytShortcutsEnabled: true, seekVolumeSites: null }, (r) => {
    masterEnabled = r.ytShortcutsEnabled;
    if (Array.isArray(r.seekVolumeSites)) {
      seekVolumeSites = r.seekVolumeSites;
    }
  });

  // Listen for real-time toggle or site updates from sidepanel
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'updateYtToggle' || msg.type === 'updateSeekVolumeToggle') {
      masterEnabled = msg.enabled;
    } else if (msg.type === 'updateSeekVolumeSites') {
      if (Array.isArray(msg.sites)) {
        seekVolumeSites = msg.sites;
      }
    }
  });

  // Key mappings according to rule:
  // W = volume up (ArrowUp)
  // S = volume down (ArrowDown)
  // Q / A = left arrow (ArrowLeft - seek backward)
  // E / D = right arrow (ArrowRight - seek forward)
  const KEY_ACTION_MAP = {
    'w': 'ArrowUp',
    'W': 'ArrowUp',
    's': 'ArrowDown',
    'S': 'ArrowDown',
    'q': 'ArrowLeft',
    'Q': 'ArrowLeft',
    'a': 'ArrowLeft',
    'A': 'ArrowLeft',
    'e': 'ArrowRight',
    'E': 'ArrowRight',
    'd': 'ArrowRight',
    'D': 'ArrowRight'
  };

  const KEY_EVENT_DETAILS = {
    'ArrowUp': { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    'ArrowDown': { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    'ArrowRight': { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    'ArrowLeft': { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 }
  };

  function isYouTube() {
    const host = (window.location.hostname || '').toLowerCase();
    return host.includes('youtube.com') || host.includes('youtube-nocookie.com') || host.includes('youtu.be') || !!document.getElementById('movie_player');
  }

  function executeSeekVolumeAction(actionKey) {
    let handled = false;
    const isYt = isYouTube();

    if (isYt) {
      // YouTube native player (#movie_player) handles ArrowLeft/ArrowRight (5-sec seek)
      // and ArrowUp/ArrowDown (volume 5%) with native HUD indicators, DASH audio sync, and telemetry.
      // Direct HTML5 <video> manipulation MUST NOT be run here because combining direct currentTime
      // manipulation (+5s) with YouTube's native key handler (+5s) causes a double-seek of 10 seconds.
      const ytPlayer = document.getElementById('movie_player') || document.getElementById('shorts-player') || document.querySelector('.html5-video-player');
      const target = ytPlayer || document.querySelector('video') || document;
      const details = KEY_EVENT_DETAILS[actionKey];

      if (details) {
        const evOpts = {
          key: details.key,
          code: details.code,
          keyCode: details.keyCode,
          which: details.keyCode,
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window
        };

        try {
          target.dispatchEvent(new KeyboardEvent('keydown', evOpts));
          target.dispatchEvent(new KeyboardEvent('keyup', evOpts));
          handled = true;
        } catch (e) {}
      }
    } else {
      // 1. Direct HTML5 video manipulation across the current frame (e.g. RidoMovies, custom players)
      const videos = Array.from(document.querySelectorAll('video'));
      videos.forEach(v => {
        if (!v) return;
        try {
          if (actionKey === 'ArrowUp') {
            v.muted = false;
            v.volume = Math.min(1, Math.round((v.volume + 0.1) * 100) / 100);
            handled = true;
          } else if (actionKey === 'ArrowDown') {
            v.volume = Math.max(0, Math.round((v.volume - 0.1) * 100) / 100);
            handled = true;
          } else if (actionKey === 'ArrowRight') {
            if (!isNaN(v.duration) && isFinite(v.duration)) {
              v.currentTime = Math.min(v.duration, v.currentTime + 5);
            } else {
              v.currentTime += 5;
            }
            handled = true;
          } else if (actionKey === 'ArrowLeft') {
            v.currentTime = Math.max(0, v.currentTime - 5);
            handled = true;
          }
        } catch (err) {}
      });

      // 2. Dispatch synthetic KeyboardEvent for custom site JS wrappers (VideoJS, JWPlayer, etc.)
      const target = document.querySelector('video') || document.activeElement || document;
      const details = KEY_EVENT_DETAILS[actionKey];

      if (details) {
        const evOpts = {
          key: details.key,
          code: details.code,
          keyCode: details.keyCode,
          which: details.keyCode,
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window
        };

        try {
          target.dispatchEvent(new KeyboardEvent('keydown', evOpts));
          target.dispatchEvent(new KeyboardEvent('keyup', evOpts));
        } catch (e) {}
      }
    }

    // 3. If in main window and video was NOT handled locally, forward to child iframes (for iframe embeds)
    if (window.self === window.top && !handled) {
      const iframes = document.querySelectorAll('iframe');
      iframes.forEach(iframe => {
        try {
          iframe.contentWindow.postMessage({ type: 'OMNI_SEEK_VOLUME_ACTION', actionKey }, '*');
        } catch (e) {}
      });
    }

    return handled;
  }

  // Listen for cross-frame messages from parent frame
  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'OMNI_SEEK_VOLUME_ACTION' && e.data.actionKey) {
      if (isCurrentSiteEnabled()) {
        executeSeekVolumeAction(e.data.actionKey);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!isCurrentSiteEnabled()) return;

    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;

    const actionKey = KEY_ACTION_MAP[e.key];
    if (!actionKey) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    executeSeekVolumeAction(actionKey);
  }, { capture: true });
})();
