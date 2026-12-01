let activeTabId = null;
let currentQueue = [];
let cursor = 0;
let lastRenderedCursor = -1;
let isRunning = false;
let draggedIndex = null;
let editingIndex = null;
let chatId = null;
let pendingAttachments = [];
let selectedPickerMediaIds = new Set();

const tabBtns = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

const promptInput = document.getElementById('prompt-input');
const btnInclude = document.getElementById('btn-include');
const btnAutoChunk = document.getElementById('btn-auto-chunk');
const queueCard = document.getElementById('queue-card');
const queueList = document.getElementById('queue-list');

const btnStart = document.getElementById('btn-start');
const btnReset = document.getElementById('btn-reset');
const btnClearAll = document.getElementById('btn-clear-all');
const btnExport = document.getElementById('btn-export');

const quietTimeInput = document.getElementById('quiet-time');
const gapTimeInput = document.getElementById('gap-time');
const errorCooldownInput = document.getElementById('error-cooldown');
const errorRetriesInput = document.getElementById('error-retries');
const btnImport = document.getElementById('btn-import');
const importInput = document.getElementById('import-input');

const statusDot = document.getElementById('status-dot');
const statusLabel = document.getElementById('status-label');
const statusText = document.getElementById('status-text');

const btnLazyCopy = document.getElementById('btn-lazycopy');
const btnLazyDownload = document.getElementById('btn-lazydownload');
const btnQueueLazyCopy = document.getElementById('btn-queue-lazycopy');
const btnQueueLazyDownload = document.getElementById('btn-queue-lazydownload');
const copySkip = document.getElementById('copy-skip');
const copyTrim = document.getElementById('copy-trim');
const copyGaps = document.getElementById('copy-gaps');
const copyIncludeUser = document.getElementById('copy-include-user');
const copyAutoDownload = document.getElementById('copy-auto-download');
const copyCount = document.getElementById('copy-count');
const copyDirection = document.getElementById('copy-direction');
const queueCopyCount = document.getElementById('queue-copy-count');
const queueCopyDirection = document.getElementById('queue-copy-direction');
const copyStatus = document.getElementById('copy-status');
const queueCopyStatus = document.getElementById('queue-copy-status');

const settingQwenCounter = document.getElementById('setting-qwen-counter');
const settingDraftSaver = document.getElementById('setting-draft-saver');
const settingDraftIgnoredKeywords = document.getElementById('setting-draft-ignored-keywords');
const settingQwenTheme = document.getElementById('setting-qwen-theme');
const settingScrollBottom = document.getElementById('setting-scroll-bottom');
const settingQwenTabTitle = document.getElementById('setting-qwen-tab-title');
const settingCtrlEnterSend = document.getElementById('setting-ctrl-enter-send');
const settingQwenAutoSend = document.getElementById('setting-qwen-autosend');
const btnWipeData = document.getElementById('btn-wipe-data');
const settingYtShortcuts = document.getElementById('setting-yt-shortcuts');
const seekSiteInput = document.getElementById('seek-site-input');
const btnAddSeekSite = document.getElementById('btn-add-seek-site');
const seekSiteList = document.getElementById('seek-site-list');
const settingScrollZoom = document.getElementById('setting-scroll-zoom');
const settingScrollZoomSpeed = document.getElementById('setting-scroll-zoom-speed');
const zoomSpeedVal = document.getElementById('zoom-speed-val');
const settingFishAudio = document.getElementById('setting-fish-audio');
const settingHotkeyDuplicate = document.getElementById('setting-hotkey-duplicate');
const btnClearAllDrafts = document.getElementById('btn-clear-all-drafts');

const DEFAULT_SEEK_VOLUME_SITES = [
  { id: 'site_yt', url: 'youtube.com', enabled: true },
  { id: 'site_rido', url: 'https://ridomovies.su/', enabled: true }
];

async function renderSeekVolumeSites(sites) {
  if (!seekSiteList) return;
  seekSiteList.innerHTML = '';

  const list = Array.isArray(sites) && sites.length > 0 ? sites : DEFAULT_SEEK_VOLUME_SITES;

  list.forEach(site => {
    const item = document.createElement('div');
    item.className = 'queue-item';
    item.style.cssText = 'justify-content:space-between; padding:6px 10px; font-size:12px;';

    const urlSpan = document.createElement('span');
    urlSpan.style.cssText = 'font-size:12px; word-break:break-all; flex:1; color:var(--text-main); font-family:monospace; margin-right:8px;';
    urlSpan.textContent = site.url;

    const rightControls = document.createElement('div');
    rightControls.style.cssText = 'display:flex; align-items:center; gap:8px;';

    const switchLabel = document.createElement('label');
    switchLabel.className = 'switch';
    switchLabel.style.margin = '0';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'site-toggle';
    checkbox.checked = site.enabled !== false;
    checkbox.addEventListener('change', async () => {
      site.enabled = checkbox.checked;
      await chrome.storage.sync.set({ seekVolumeSites: list });
      broadcastSeekVolumeSites(list);
      autoSaveUniversalSettings();
    });

    const slider = document.createElement('span');
    slider.className = 'slider';

    switchLabel.appendChild(checkbox);
    switchLabel.appendChild(slider);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-del-site';
    delBtn.style.cssText = 'background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:16px; padding:2px 4px; line-height:1; transition:color 0.15s;';
    delBtn.title = 'Remove website';
    delBtn.textContent = '✕';
    delBtn.addEventListener('mouseenter', () => delBtn.style.color = 'var(--color-danger)');
    delBtn.addEventListener('mouseleave', () => delBtn.style.color = 'var(--text-muted)');
    delBtn.addEventListener('click', async () => {
      const updated = list.filter(s => s.id !== site.id);
      await chrome.storage.sync.set({ seekVolumeSites: updated });
      renderSeekVolumeSites(updated);
      broadcastSeekVolumeSites(updated);
      autoSaveUniversalSettings();
    });

    rightControls.appendChild(switchLabel);
    rightControls.appendChild(delBtn);

    item.appendChild(urlSpan);
    item.appendChild(rightControls);

    seekSiteList.appendChild(item);
  });
}

function broadcastSeekVolumeSites(sites) {
  chrome.tabs.query({}, tabs => {
    tabs.forEach(t => chrome.tabs.sendMessage(t.id, { type: 'updateSeekVolumeSites', sites }).catch(() => {}));
  });
}

async function addSeekVolumeSite() {
  if (!seekSiteInput) return;
  const rawVal = seekSiteInput.value.trim();
  if (!rawVal) return;

  const { seekVolumeSites } = await chrome.storage.sync.get({ seekVolumeSites: DEFAULT_SEEK_VOLUME_SITES });
  const currentList = Array.isArray(seekVolumeSites) ? seekVolumeSites : [...DEFAULT_SEEK_VOLUME_SITES];

  const exists = currentList.some(s => s.url.toLowerCase() === rawVal.toLowerCase());
  if (!exists) {
    currentList.push({
      id: 'site_' + Date.now(),
      url: rawVal,
      enabled: true
    });
    await chrome.storage.sync.set({ seekVolumeSites: currentList });
    renderSeekVolumeSites(currentList);
    broadcastSeekVolumeSites(currentList);
    autoSaveUniversalSettings();
  }
  seekSiteInput.value = '';
}

const settingAutoFetchUniversal = document.getElementById('setting-auto-fetch-universal');
const btnSaveUniversalFile = document.getElementById('btn-save-universal-file');
const btnFetchUniversalNow = document.getElementById('btn-fetch-universal-now');
const btnLinkUniversalFile = document.getElementById('btn-link-universal-file');

const themeColorPanel = document.getElementById('theme-color-panel');
const customColorList = document.getElementById('custom-color-list');
const btnAddColor = document.getElementById('btn-add-color');

const masterRedirect = document.getElementById('master-redirect');
const masterClick = document.getElementById('master-click');
const toggleAutorefreshCrash = document.getElementById('toggle-autorefresh-crash');
const masterExt = document.getElementById('master-ext');
const toggleUrbanVpnRules = document.getElementById('toggle-urban-vpn-rules');
const addExtRuleBtn = document.getElementById('add-ext-rule');
const addRedirectBtn = document.getElementById('add-redirect');
const addClickBtn = document.getElementById('add-click');
const helperSearch = document.getElementById('helper-search');
const installedList = document.getElementById('installed-list');
// The Activity Logs block that used to live in the Extensions panel is gone — the top
// level Logs tab is the only place logs are shown now, and the old block was dead code
// (its loadLogs was shadowed by the Logs tab's one, so it never rendered).

const fleam = {
  redirectEnabled: true,
  autoClickEnabled: true,
  autoRefreshCrash: true,
  redirectRules: [],
  autoClickRules: [],
  extEnabled: true,
  extRules: [],
  urbanVpnAutoDisable: false,
  activeMore: 'autoclick'
};
let installedExtensions = [];
let addExtTargetRi = null;
let redirectHistory = [];
let redirectRedo = [];
const MAX_REDIRECT_HISTORY = 50;

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const manifest = chrome.runtime.getManifest();
    const versionBadge = document.getElementById('version-badge');
    if (versionBadge && manifest && manifest.version) {
      versionBadge.textContent = `v${manifest.version}`;
    }
  } catch (e) {}

  initTabs();
  initMoreTabs();
  await queryActiveTab();
  await queryChatId();
  await loadQueueFromStorage();
  await loadSettings();
  await loadFlowMateState();

  btnInclude.addEventListener('click', includePrompt);
  if (btnAutoChunk) btnAutoChunk.addEventListener('click', applyAutoChunk);
  btnStart.addEventListener('click', toggleQueueRunning);
  btnReset.addEventListener('click', resetQueueCursor);
  btnClearAll.addEventListener('click', clearAllQueue);
  if (btnLazyCopy) btnLazyCopy.addEventListener('click', () => triggerLazyCopy(false));
  if (btnLazyDownload) btnLazyDownload.addEventListener('click', () => triggerLazyCopy(true));
  if (btnQueueLazyCopy) btnQueueLazyCopy.addEventListener('click', () => triggerLazyCopy(false));
  if (btnQueueLazyDownload) btnQueueLazyDownload.addEventListener('click', () => triggerLazyCopy(true));
  btnExport.addEventListener('click', exportQueue);

  // Media Library & Attachment Listeners
  const btnAttachLib = document.getElementById('btn-attach-library');
  const btnUploadLib = document.getElementById('btn-upload-library');
  const libFileInput = document.getElementById('library-file-input');
  const btnClearLib = document.getElementById('btn-clear-library');
  const modalPickerClose = document.getElementById('modal-picker-close');
  const modalPickerCancel = document.getElementById('modal-picker-cancel');
  const modalPickerConfirm = document.getElementById('modal-picker-confirm');
  const pickerSortSelect = document.getElementById('picker-sort-select');
  if (pickerSortSelect) {
    pickerSortSelect.addEventListener('change', () => {
      openMediaPickerModal();
    });
  }

  if (btnAttachLib) btnAttachLib.addEventListener('click', openMediaPickerModal);
  const btnAttachQueue = document.getElementById('btn-attach');
  if (btnAttachQueue) btnAttachQueue.addEventListener('click', openMediaPickerModal);
  if (btnUploadLib) btnUploadLib.addEventListener('click', () => libFileInput && libFileInput.click());
  if (libFileInput) {
    libFileInput.addEventListener('change', async (e) => {
      await handleFileUpload(e.target.files);
      libFileInput.value = '';
      if (document.getElementById('modal-library-picker')?.classList.contains('open')) {
        openMediaPickerModal();
      }
    });
  }
  if (btnClearLib) {
    btnClearLib.addEventListener('click', async () => {
      if (confirm("Clear all items from Media Library?")) {
        await dbClearAllMedia();
        await loadLibraryUI();
      }
    });
  }
  if (modalPickerClose) modalPickerClose.addEventListener('click', closeMediaPickerModal);
  if (modalPickerCancel) modalPickerCancel.addEventListener('click', closeMediaPickerModal);
  if (modalPickerConfirm) modalPickerConfirm.addEventListener('click', confirmMediaPickerSelection);

  setupDragAndDropHandlers();
  initLogsUI();
  await loadLibraryUI();

  btnWipeData.addEventListener('click', wipeAllStoredDrafts);

  if (settingAutoFetchUniversal) {
    settingAutoFetchUniversal.addEventListener('change', async () => {
      const val = settingAutoFetchUniversal.checked;
      await chrome.storage.sync.set({ autoFetchUniversal: val });
      updateUniversalSyncStatus(val ? 'Auto-fetch Active' : 'Auto-fetch Disabled');
      if (val) {
        await fetchUniversalSettings(false);
      }
    });
  }
  if (btnSaveUniversalFile) {
    btnSaveUniversalFile.addEventListener('click', () => saveUniversalSettingsToDisk(false));
  }
  if (btnFetchUniversalNow) {
    btnFetchUniversalNow.addEventListener('click', () => fetchUniversalSettings(true));
  }
  if (btnLinkUniversalFile) {
    btnLinkUniversalFile.addEventListener('click', () => saveUniversalSettingsToDisk(true));
  }

  // ===== PROFILE SYNC WIRING =====
  // This replaces the old extension-folder auto-fetch, which is now retired below.
  // That approach could never work: it READ chrome-extension://<id>/settings.json but
  // WROTE to a separately picked file, so the two paths never agreed — and Chrome
  // caches extension-file reads, so even the right path served stale bytes.
  const profileSyncToggle = document.getElementById('setting-profile-sync');
  const profileSyncBadge = document.getElementById('profile-sync-badge');
  const profileSyncStatusEl = document.getElementById('profile-sync-status');

  async function refreshProfileSyncUI() {
    const enabled = await ProfileSync.isEnabled();
    const { profileSyncStatus = 'Not linked' } = await chrome.storage.local.get(['profileSyncStatus']);
    if (profileSyncToggle) profileSyncToggle.checked = enabled;
    if (profileSyncStatusEl) profileSyncStatusEl.textContent = profileSyncStatus;
    if (profileSyncBadge) {
      profileSyncBadge.textContent = enabled ? 'On' : 'Off';
      profileSyncBadge.style.background = enabled ? 'rgba(48,209,88,0.15)' : 'rgba(120,120,120,0.15)';
      profileSyncBadge.style.color = enabled ? 'var(--color-success)' : 'var(--text-muted)';
    }
  }

  if (profileSyncToggle) {
    profileSyncToggle.addEventListener('change', async () => {
      const on = profileSyncToggle.checked;
      if (on) {
        // A toggle with no folder cannot do anything, and it LOOKS like it should
        // just work. So go straight to the folder picker instead of leaving a
        // switched-on feature that silently does nothing.
        const perm = await ProfileSync.ensurePermission(false);
        if (!perm.ok && perm.reason === 'no-folder') {
          await ProfileSync.chooseFolder();
        }
      }
      await ProfileSync.setEnabled(on);
      await refreshProfileSyncUI();
    });
  }

  document.getElementById('btn-profile-sync-folder')?.addEventListener('click', async () => {
    if (await ProfileSync.chooseFolder()) {
      await ProfileSync.setEnabled(true);
      if (profileSyncToggle) profileSyncToggle.checked = true;
      await ProfileSync.pushChanges();
    }
    await refreshProfileSyncUI();
  });

  document.getElementById('btn-profile-sync-now')?.addEventListener('click', async () => {
    await ProfileSync.syncNow(true);      // true = user gesture, so Chrome may re-grant access
    await refreshProfileSyncUI();
  });

  document.getElementById('btn-profile-sync-unlink')?.addEventListener('click', async () => {
    await ProfileSync.forgetFolder();
    await refreshProfileSyncUI();
  });

  await refreshProfileSyncUI();
  if (await ProfileSync.isEnabled()) {
    await ProfileSync.syncNow(false);
    // The side panel is a real page, so this timer actually runs. The service worker
    // is not usable for polling — MV3 kills it after ~30s idle.
    // When a pull actually applied something, re-read the UI so the change is visible
    // immediately instead of only after the panel is reopened.
    setInterval(async () => {
      try {
        const r = await ProfileSync.syncNow(false);
        if (r && r.applied) { await loadSettings(); await refreshProfileSyncUI(); }
      } catch (e) {}
    }, 4000);
  }
  window.addEventListener('beforeunload', () => ProfileSync.stopPolling());

  // Any real settings change pushes to the shared file. Using storage.onChanged means
  // every setter is covered without touching each one individually.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' && area !== 'local') return;
    // Bookkeeping keys change on every poll — pushing on those would loop forever.
    const meaningful = Object.keys(changes).filter(k =>
      !k.startsWith('profileSync') &&
      !k.startsWith('lastUniversal') &&
      k !== 'autoSend'
    );
    if (!meaningful.length) return;
    if (ProfileSync.wasRecentlyApplied()) return;   // came from a pull, not a user edit
    ProfileSync.schedulePush();
  });

  // 4. Opening Extension & Panel Focus Triggers
  // NOTE: the legacy fetchUniversalSettings() loops were removed here on purpose.
  // They read a settings file from the extension folder and applied it to storage —
  // and could silently overwrite live settings with a stale file.

  document.getElementById('header-settings-btn')?.addEventListener('click', () => {
    const extId = chrome.runtime.id || 'hgpklkenkodohnekknocgjelbplifbae';
    chrome.tabs.create({ url: `chrome://extensions/?id=${extId}` });
  });
  document.getElementById('header-vpn-toggle-btn')?.addEventListener('click', toggleVpnExtensionsInstant);
  document.getElementById('header-clean-all-btn')?.addEventListener('click', executeCleanAll);
  document.getElementById('header-autoclick-btn')?.addEventListener('click', () => {
    setAutoClickMaster(fleam.autoClickEnabled === false);
  });
  updateHeaderVpnButtonState();

  document.getElementById('btn-auto-select-vpns')?.addEventListener('click', async () => {
    const list = await getAllExtensions();
    const vpnRegex = /(vpn|proxy|shadowsocks|wireguard|proton|cyberghost|nord|surfshark|expressvpn|windscribe|mullvad|urban|touch|zenmate|planet)/i;
    const vpnIds = list.filter(e => vpnRegex.test(e.name) || vpnRegex.test(e.description || '')).map(e => e.id);
    await chrome.storage.local.set({ instantVpnExtIds: vpnIds });
    addLogEntry('activity', `Auto-selected ${vpnIds.length} VPN extension(s) as Shield targets.`);
    await loadInstalledHelper();
    await updateHeaderVpnButtonState();
    autoSaveUniversalSettings();
  });

  document.getElementById('btn-clear-vpn-targets')?.addEventListener('click', async () => {
    await chrome.storage.local.set({ instantVpnExtIds: [] });
    addLogEntry('activity', 'Cleared all Instant Shield target extensions.');
    await loadInstalledHelper();
    await updateHeaderVpnButtonState();
    autoSaveUniversalSettings();
  });

  if (chrome.management?.onEnabled) {
    chrome.management.onEnabled.addListener(() => {
      loadInstalledHelper();
      updateHeaderVpnButtonState();
    });
  }
  if (chrome.management?.onDisabled) {
    chrome.management.onDisabled.addListener(() => {
      loadInstalledHelper();
      updateHeaderVpnButtonState();
    });
  }

  document.getElementById('btn-global-queue-clean').addEventListener('click', globalQueueClean);
  document.getElementById('btn-clean-queue-bottom')?.addEventListener('click', clearAllQueue);
  document.getElementById('btn-export-all').addEventListener('click', exportAllSettings);
  document.getElementById('btn-import-all').addEventListener('click', () => document.getElementById('import-all-input').click());
  document.getElementById('import-all-input').addEventListener('change', importAllSettings);

  if (btnClearAllDrafts) btnClearAllDrafts.addEventListener('click', wipeAllStoredDrafts);
  if (settingYtShortcuts) settingYtShortcuts.addEventListener('change', () => {
    const val = settingYtShortcuts.checked;
    chrome.storage.sync.set({ ytShortcutsEnabled: val });
    chrome.tabs.query({}, tabs => {
      tabs.forEach(t => chrome.tabs.sendMessage(t.id, { type: 'updateYtToggle', enabled: val }).catch(() => {}));
    });
    autoSaveUniversalSettings();
  });
  if (btnAddSeekSite) btnAddSeekSite.addEventListener('click', addSeekVolumeSite);
  if (seekSiteInput) {
    seekSiteInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addSeekVolumeSite();
      }
    });
  }
  if (settingScrollZoom) settingScrollZoom.addEventListener('change', () => {
    chrome.storage.sync.set({ scrollZoomEnabled: settingScrollZoom.checked });
    autoSaveUniversalSettings();
  });
  if (settingScrollZoomSpeed) settingScrollZoomSpeed.addEventListener('input', () => {
    const val = parseInt(settingScrollZoomSpeed.value, 10);
    if (zoomSpeedVal) zoomSpeedVal.textContent = val;
    chrome.storage.sync.set({ scrollZoomSpeed: val / 100 });
    autoSaveUniversalSettings();
  });
  if (settingFishAudio) settingFishAudio.addEventListener('change', () => {
    chrome.storage.sync.set({ fishAudioEnabled: settingFishAudio.checked });
    autoSaveUniversalSettings();
  });
  settingQwenCounter.addEventListener('change', saveSettings);
  settingDraftSaver.addEventListener('change', saveSettings);
  if (settingDraftIgnoredKeywords) {
    settingDraftIgnoredKeywords.addEventListener('input', saveSettings);
    settingDraftIgnoredKeywords.addEventListener('change', () => {
      saveSettings();
      loadDrafts();
    });
  }
  settingQwenTheme.addEventListener('change', () => {
    themeColorPanel.style.display = settingQwenTheme.checked ? 'block' : 'none';
    saveSettings();
  });
  settingQwenAutoSend.addEventListener('change', saveSettings);
  if (settingScrollBottom) settingScrollBottom.addEventListener('change', saveSettings);
  if (settingQwenTabTitle) settingQwenTabTitle.addEventListener('change', saveSettings);
  if (settingCtrlEnterSend) settingCtrlEnterSend.addEventListener('change', syncEnterToggles);
  if (settingHotkeyDuplicate) settingHotkeyDuplicate.addEventListener('change', saveSettings);
  btnAddColor.addEventListener('click', () => addCustomColorRow('', ''));

  quietTimeInput.addEventListener('change', savePacingSettings);
  gapTimeInput.addEventListener('change', savePacingSettings);
  if (errorCooldownInput) errorCooldownInput.addEventListener('change', savePacingSettings);
  if (errorRetriesInput) errorRetriesInput.addEventListener('change', savePacingSettings);

  btnImport.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', importQueue);

  function syncCopyCount(val) {
    if (copyCount && copyCount.value !== val) copyCount.value = val;
    if (queueCopyCount && queueCopyCount.value !== val) queueCopyCount.value = val;
  }

  function syncCopyDirection(val) {
    if (copyDirection && copyDirection.value !== val) copyDirection.value = val;
    if (queueCopyDirection && queueCopyDirection.value !== val) queueCopyDirection.value = val;
    updateCopyCountDisabledState();
  }

  if (copyDirection) {
    copyDirection.addEventListener('change', () => {
      syncCopyDirection(copyDirection.value);
      saveLazyCopySettings();
    });
  }
  if (queueCopyDirection) {
    queueCopyDirection.addEventListener('change', () => {
      syncCopyDirection(queueCopyDirection.value);
      saveLazyCopySettings();
    });
  }
  if (copyCount) {
    copyCount.addEventListener('change', () => {
      syncCopyCount(copyCount.value);
      saveLazyCopySettings();
    });
  }
  if (queueCopyCount) {
    queueCopyCount.addEventListener('change', () => {
      syncCopyCount(queueCopyCount.value);
      saveLazyCopySettings();
    });
  }
  if (copySkip) copySkip.addEventListener('change', saveLazyCopySettings);
  if (copyTrim) copyTrim.addEventListener('change', saveLazyCopySettings);
  if (copyGaps) copyGaps.addEventListener('change', saveLazyCopySettings);
  if (copyIncludeUser) copyIncludeUser.addEventListener('change', saveLazyCopySettings);
  if (copyAutoDownload) copyAutoDownload.addEventListener('change', saveLazyCopySettings);

  const draftSearch = document.getElementById('draft-search');
  if (draftSearch) draftSearch.addEventListener('input', loadDrafts);

  promptInput.addEventListener('input', () => {
    if (promptInput.value.trim() === '' && editingIndex !== null) {
      editingIndex = null;
      btnInclude.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
        Include
      `;
    }
  });

  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.shiftKey) {
      e.preventDefault();
      btnStart.click();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      includePrompt();
    }
  });

  setInterval(pollTabStatus, 1200);
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (changes.logs) loadLogs();
    if (changes.extRules) {
      fleam.extRules = changes.extRules.newValue || [];
      renderExtRules();
    }
    if (changes.redirectRules) {
      fleam.redirectRules = changes.redirectRules.newValue || [];
      renderRedirects();
    }
    if (changes.autoClickRules) {
      fleam.autoClickRules = changes.autoClickRules.newValue || [];
      // Was `renderClickRules()`, which does not exist — the ReferenceError
      // killed the rest of this listener (the syncKeys -> loadSettings branch
      // below never ran) and the rule list never redrew.
      renderClicks();
    }
    if (changes.autoClickEnabled) {
      // Another surface owns the flag too (the More panel switch, a settings
      // file, another profile). Keep the header button and the switch honest.
      fleam.autoClickEnabled = changes.autoClickEnabled.newValue !== false;
      if (masterClick) masterClick.checked = fleam.autoClickEnabled;
      updateHeaderAutoClickButton();
    }
    if (fleam.activeMore === 'drafts') {
      const hasDraftChange = Object.keys(changes).some(k => /Draft_/.test(k));
      if (hasDraftChange) loadDrafts();
    }

    const syncKeys = [
      'fishAudioEnabled', 'scrollZoomEnabled',
      'scrollZoomSpeed', 'ytShortcutsEnabled', 'seekVolumeSites', 'qwenCounterEnabled',
      'draftSaverEnabled', 'draftIgnoredKeywords', 'qwenThemeEnabled', 'scrollBottomEnabled', 'qwenTabTitleEnabled',
      'claudeEnterDisable', 'lastUniversalSyncTime'
    ];
    if (Object.keys(changes).some(k => syncKeys.includes(k))) {
      loadSettings();
    }
  });
});

function initTabs() {
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));

      btn.classList.add('active');
      const tabId = btn.dataset.tab;
      const targetContent = document.getElementById(tabId);
      if (targetContent) targetContent.classList.add('active');

      // Leaving the More tab must not leave it stuck in search mode (panels hidden).
      if (tabId !== 'tab-more') clearFeatureSearch();

      if (tabId === 'tab-library') {
        loadLibraryUI();
      }
    });
  });
}

function initMoreTabs() {
  document.querySelectorAll('.more-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.classList.contains('header-db-btn')) {
        const moreTabBtn = document.querySelector('.tab-btn[data-tab="tab-more"]');
        if (moreTabBtn) moreTabBtn.click();
      }

      // Tapping a tab always leaves search mode, so the panel you picked is visible.
      clearFeatureSearch();

      document.querySelectorAll('.more-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.more-panel').forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      const id = btn.dataset.more;
      const targetPanel = document.getElementById(`more-${id}`);
      if (targetPanel) targetPanel.classList.add('active');
      fleam.activeMore = id;

      if (id === 'drafts') loadDrafts();
    });
  });

  initFeatureSearch();
}

// ===== FEATURE SEARCH =====
// The More tab grew to 11 panels, and finding one switch meant remembering which panel
// it lived in. This indexes every control once, then filters that index on each
// keystroke. The index is only a few dozen entries, so a plain in-memory scan per
// keystroke is instant — nothing to debounce, nothing to wait for, no Enter needed.
let featureIndex = null;

// Containers whose contents are rebuilt at runtime. Their rows are skipped, because an
// index built once would go stale as soon as a rule or a draft was added.
const FEATURE_DYNAMIC_LISTS =
  '#add-ext-list, #click-rules, #custom-color-list, #draft-list, #ext-rules-list, ' +
  '#installed-list, #library-grid, #log-list, #picker-grid, #queue-list, ' +
  '#redirect-rules, #seek-site-list';

// Chrome that is navigation, not a feature.
const FEATURE_NAV_CHROME = '.more-nav, .tabs-nav, .header, .more-search-wrap, .more-search-results';

// A card title often carries a live badge inside it ("Profile Sync  [Off]").
// Anything with an id in there is a readout, not part of the name, so leave it out.
function featureTitleText(el) {
  let s = '';
  const kids = el.children || [];
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].id) continue;
    s += kids[i].textContent;
  }
  s = s.replace(/\s+/g, ' ').trim();
  return s || (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function buildFeatureIndex() {
  const out = [];

  document.querySelectorAll('.tab-content').forEach(tabEl => {
    const tabBtn = document.querySelector(`.tab-btn[data-tab="${tabEl.id}"]`);
    const tabName = tabBtn ? tabBtn.textContent.trim() : tabEl.id;

    const add = (el, label, desc) => {
      label = (label || '').replace(/\s+/g, ' ').trim();
      if (!label) return;

      const panel = el.closest('.more-panel');
      const panelId = panel ? panel.id.replace(/^more-/, '') : null;

      // The panel's own tab name is part of what you might search for: typing
      // "hotkeys" should surface the switches inside the Hotkeys tab even though
      // none of them say "hotkeys" themselves.
      let panelName = '';
      if (panelId) {
        const pBtn = document.querySelector(`.more-btn[data-more="${panelId}"]`);
        if (pBtn) panelName = pBtn.textContent.replace(/\s+/g, ' ').trim();
      }

      out.push({
        el,
        label,
        desc: (desc || '').replace(/\s+/g, ' ').trim(),
        tabId: tabEl.id,
        tabName,
        panelId,
        panelName,
        hay: (label + ' ' + (desc || '') + ' ' + tabName + ' ' + panelName).toLowerCase()
      });
    };

    // 1. Toggle rows — the bulk of the settings live here
    tabEl.querySelectorAll('.switch-container, .global-toggle-card').forEach(el => {
      if (el.closest(FEATURE_DYNAMIC_LISTS)) return;
      const title = el.querySelector('.switch-title') || el.querySelector('span');
      const desc = el.querySelector('.switch-desc');
      add(el, title ? title.textContent : '', desc ? desc.textContent : '');
    });

    // 2. Buttons that actually do something
    tabEl.querySelectorAll('button').forEach(el => {
      if (el.closest(FEATURE_NAV_CHROME) || el.closest(FEATURE_DYNAMIC_LISTS)) return;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 60) return;
      add(el, txt, el.getAttribute('title') || '');
    });

    // 3. Cards with no toggle rows — sliders, inputs, info blocks. Indexing the whole
    //    card is right here: its own text is what someone would search for.
    tabEl.querySelectorAll('.card').forEach(el => {
      if (el.querySelector('.switch-container, .global-toggle-card')) return;
      const title = el.querySelector('.card-title');
      if (!title) return;
      add(el, featureTitleText(title), el.textContent.slice(0, 220));
    });
  });

  return out;
}

function scoreFeature(entry, tokens, rawQuery) {
  for (let i = 0; i < tokens.length; i++) {
    if (entry.hay.indexOf(tokens[i]) === -1) return -1;   // every word must appear
  }

  const label = entry.label.toLowerCase();
  let score = 0;
  if (label === rawQuery) score += 120;
  else if (label.indexOf(rawQuery) === 0) score += 70;
  else if (label.indexOf(rawQuery) !== -1) score += 45;

  for (let i = 0; i < tokens.length; i++) {
    if (label.indexOf(tokens[i]) !== -1) score += 14;
  }

  score += Math.max(0, 24 - label.length / 3);   // shorter label = more precise answer
  return score;
}

function highlightFeatureLabel(text, tokens) {
  let at = -1, len = 0;
  const lower = text.toLowerCase();
  for (let i = 0; i < tokens.length; i++) {
    const idx = lower.indexOf(tokens[i]);
    if (idx === -1) continue;
    if (at === -1 || idx < at) { at = idx; len = tokens[i].length; }
  }
  if (at === -1) return esc(text);
  return esc(text.slice(0, at)) + '<mark>' + esc(text.slice(at, at + len)) + '</mark>' + esc(text.slice(at + len));
}

function jumpToFeature(entry) {
  clearFeatureSearch();

  const tabBtn = document.querySelector(`.tab-btn[data-tab="${entry.tabId}"]`);
  if (tabBtn && !tabBtn.classList.contains('active')) tabBtn.click();

  if (entry.panelId) {
    const moreBtn = document.querySelector(`.more-btn[data-more="${entry.panelId}"]`);
    if (moreBtn) moreBtn.click();
  }

  // The target only becomes visible after the clicks above, so reveal next frame.
  setTimeout(() => {
    try { entry.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    catch (e) { try { entry.el.scrollIntoView(); } catch (e2) {} }
    entry.el.classList.add('omniai-search-flash');
    setTimeout(() => entry.el.classList.remove('omniai-search-flash'), 2400);
  }, 80);
}

function clearFeatureSearch() {
  const input = document.getElementById('more-search');
  if (!input) return;
  if (input.value) input.value = '';
  runFeatureSearch();
}

function runFeatureSearch() {
  const input = document.getElementById('more-search');
  const resultsEl = document.getElementById('more-search-results');
  const countEl = document.getElementById('more-search-count');
  const clearBtn = document.getElementById('more-search-clear');
  const moreTab = document.getElementById('tab-more');
  if (!input || !resultsEl) return;

  const raw = input.value.trim().toLowerCase();

  if (!raw) {
    resultsEl.style.display = 'none';
    resultsEl.innerHTML = '';
    if (countEl) countEl.style.display = 'none';
    if (clearBtn) clearBtn.style.display = 'none';
    if (moreTab) moreTab.classList.remove('searching');
    return;
  }

  if (clearBtn) clearBtn.style.display = 'block';
  if (!featureIndex) featureIndex = buildFeatureIndex();

  const tokens = raw.split(/\s+/).filter(Boolean);
  const hits = [];
  for (let i = 0; i < featureIndex.length; i++) {
    const s = scoreFeature(featureIndex[i], tokens, raw);
    if (s >= 0) hits.push({ entry: featureIndex[i], score: s });
  }
  hits.sort((a, b) => b.score - a.score);

  const top = hits.slice(0, 30);

  if (moreTab) moreTab.classList.add('searching');
  resultsEl.style.display = 'flex';

  if (countEl) {
    countEl.style.display = 'block';
    countEl.textContent = hits.length > top.length
      ? `Showing ${top.length} of ${hits.length} matches`
      : `${hits.length} match${hits.length === 1 ? '' : 'es'}`;
  }

  resultsEl.innerHTML = '';

  if (top.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    empty.textContent = `Nothing matches "${input.value.trim()}". Try a shorter word — draft, zoom, redirect.`;
    resultsEl.appendChild(empty);
    if (countEl) countEl.style.display = 'none';
    return;
  }

  top.forEach(hit => {
    const entry = hit.entry;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-hit';

    const topRow = document.createElement('div');
    topRow.className = 'search-hit-top';

    const label = document.createElement('span');
    label.className = 'search-hit-label';
    label.innerHTML = highlightFeatureLabel(entry.label, tokens);

    const chip = document.createElement('span');
    chip.className = 'search-hit-tab';
    // The panel name is the useful one — "Hotkeys" tells you where to look, "More" does not.
    chip.textContent = entry.panelName || entry.tabName;

    topRow.appendChild(label);
    topRow.appendChild(chip);
    btn.appendChild(topRow);

    if (entry.desc) {
      const desc = document.createElement('div');
      desc.className = 'search-hit-desc';
      desc.textContent = entry.desc;
      btn.appendChild(desc);
    }

    btn.addEventListener('click', () => jumpToFeature(entry));
    resultsEl.appendChild(btn);
  });
}

function initFeatureSearch() {
  const input = document.getElementById('more-search');
  const clearBtn = document.getElementById('more-search-clear');
  if (!input || input.dataset.omniaiWired === '1') return;
  input.dataset.omniaiWired = '1';

  // Build on first use, so the panels are fully in the DOM by then.
  const ensureIndex = () => { if (!featureIndex) featureIndex = buildFeatureIndex(); };

  input.addEventListener('focus', ensureIndex);
  input.addEventListener('input', () => { ensureIndex(); runFeatureSearch(); });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      runFeatureSearch();
      input.blur();
      return;
    }
    // Enter is a shortcut for the top hit — never a requirement.
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = document.querySelector('#more-search-results .search-hit');
      if (first) first.click();
    }
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      input.value = '';
      runFeatureSearch();
      input.focus();
    });
  }
}

async function loadFlowMateState() {
  const data = await chrome.storage.local.get([
    'redirectEnabled', 'autoClickEnabled', 'autoRefreshCrash', 'redirectRules', 'autoClickRules',
    'extEnabled', 'extRules', 'urbanVpnAutoDisable'
  ]);
  Object.assign(fleam, data);
  if (fleam.autoClickRules && Array.isArray(fleam.autoClickRules)) {
    fleam.autoClickRules.forEach(r => {
      if (r.label && r.label.toLowerCase().includes('new project')) {
        if (r.delayEnabled === undefined) r.delayEnabled = true;
        if (r.delay === undefined) r.delay = 1;
      } else {
        if (r.delayEnabled === undefined) r.delayEnabled = false;
        if (r.delay === undefined) r.delay = 1;
      }
    });
  }
  applyFlowMateState();
  bindFlowMateUI();
  loadInstalledHelper();
  loadLogs();
}

function applyFlowMateState() {
  if (masterRedirect) masterRedirect.checked = fleam.redirectEnabled !== false;
  if (masterClick) masterClick.checked = fleam.autoClickEnabled !== false;
  if (toggleAutorefreshCrash) toggleAutorefreshCrash.checked = fleam.autoRefreshCrash !== false;
  if (masterExt) masterExt.checked = fleam.extEnabled !== false;
  if (toggleUrbanVpnRules) toggleUrbanVpnRules.checked = fleam.urbanVpnAutoDisable === true;
  updateHeaderAutoClickButton();
  renderRedirects();
  renderClicks();
  renderExtRules();
}

function renderRedirects() {
  const container = document.getElementById('redirect-rules');
  if (!container) return;
  container.innerHTML = fleam.redirectRules.map(r => {
    const idAttr = `rd-${r.id}`;
    return `
      <div class="rule-card" data-rule-id="${esc(r.id)}">
        <div class="rule-row">
          <input class="inp inp-redirect-src" value="${esc(r.sourceUrl || '')}" placeholder="https://example.com/old">
          <span class="rule-arrow">→</span>
          <input class="inp inp-redirect-dst" value="${esc(r.destUrl || '')}" placeholder="https://example.com/new">
        </div>
        <div class="rule-actions">
          <label class="switch">
            <input type="checkbox" class="chk-redirect" ${r.enabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
          <button class="btn-del-rule" title="Delete rule">✕</button>
        </div>
      </div>`;
  }).join('');
}

function renderClicks() {
  const container = document.getElementById('click-rules');
  if (!container) return;
  container.innerHTML = fleam.autoClickRules.map(r => {
    const isNewProj = r.label && r.label.toLowerCase().includes('new project');
    const delayOn = r.delayEnabled !== undefined ? r.delayEnabled : isNewProj;
    const delayVal = r.delay !== undefined ? r.delay : 1;
    return `
    <div class="rule-card" data-rule-id="${esc(r.id)}"${r.once ? ' title="Clicks once per page — one shot, no retry ladder"' : ''}>
      <div class="rule-row">
        <input class="inp inp-click-url" value="${esc(r.urlPattern || '')}" placeholder="https://example.com/page">
        <input class="inp inp-click-sel" value="${esc(r.selector || '')}" placeholder="button.my-class">
        <input class="inp inp-click-label" value="${esc(r.label || '')}" placeholder="Button label">
      </div>
      <div class="rule-actions" style="display:flex; align-items:center; justify-content:space-between;">
        <div class="rule-delay-wrap" style="display:flex; align-items:center; gap:8px;">
          <label style="display:flex; align-items:center; gap:6px; cursor:pointer; user-select:none;" title="Enable initial delay before clicking">
            <span class="switch mini-switch">
              <input type="checkbox" class="chk-click-delay" ${delayOn ? 'checked' : ''}>
              <span class="slider"></span>
            </span>
            <span style="font-size:11.5px; color:var(--text-secondary); font-weight:500;">Delay</span>
          </label>
          <div class="delay-input-wrap" style="display:inline-flex; align-items:center; gap:4px; ${delayOn ? '' : 'opacity:0.35; pointer-events:none;'}">
            <input type="number" class="inp inp-click-delay" min="0.1" step="0.5" max="60" value="${delayVal}" style="width:48px; padding:2px 5px; font-size:11px; text-align:center; height:22px;" title="Initial delay in seconds">
            <span style="font-size:11px; color:var(--text-muted);">s</span>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:10px;">
          <label class="switch" title="Enable/Disable rule">
            <input type="checkbox" class="chk-click" ${r.enabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
          <button class="btn-del-rule" title="Delete rule">✕</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function normalizeExtRules(rules) {
  if (!Array.isArray(rules)) return [];
  rules.forEach(rule => {
    if (!Array.isArray(rule.urls)) {
      rule.urls = rule.url ? [{ url: rule.url, enabled: true }] : [{ url: '', enabled: true }];
    } else {
      rule.urls = rule.urls.map(u => {
        if (typeof u === 'string') {
          return { url: u, enabled: true };
        }
        if (typeof u === 'object' && u !== null) {
          return { url: u.url || '', enabled: u.enabled !== false };
        }
        return { url: '', enabled: true };
      });
    }
    if (rule.urls.length === 0) rule.urls = [{ url: '', enabled: true }];
    const activeFirst = rule.urls.find(u => u.enabled && u.url);
    rule.url = activeFirst ? activeFirst.url : (rule.urls[0]?.url || '');
  });
  return rules;
}

async function renderExtRules() {
  const container = document.getElementById('ext-rules-list');
  if (!container || !fleam.extRules) return;
  normalizeExtRules(fleam.extRules);
  const allExts = await getAllExtensions();
  container.innerHTML = fleam.extRules.map((rule, ri) => {
    const isEnable = rule.action === 'enable';
    return `
      <div class="ext-rule-card" data-ext-ri="${ri}">
        <div class="rule-header-row" style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; gap:8px;">
          <button class="ext-action-toggle ${isEnable ? 'enable' : 'disable'}" data-ext-ri="${ri}" title="${isEnable ? 'Extensions will stay enabled on matched pages.' : 'Extensions will get disabled on matched pages.'}">${isEnable ? 'Enabled' : 'Disabled'}</button>
          <button class="btn-del-rule" title="Delete rule" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:14px; padding:2px 6px; border-radius:4px; transition:color 0.15s;">✕</button>
        </div>
        <div class="ext-urls-container" style="display:flex; flex-direction:column; gap:6px; margin-bottom:8px;">
          ${(rule.urls || [{ url: '', enabled: true }]).map((uObj, ui) => {
            const isLinkEnabled = uObj.enabled !== false;
            const linkUrl = uObj.url || '';
            return `
            <div class="ext-url-row" style="display:flex; align-items:center; gap:8px;">
              <label class="switch mini-switch" title="${isLinkEnabled ? 'Link active (Click to disable temporarily)' : 'Link disabled (Click to enable)'}">
                <input type="checkbox" class="chk-ext-url-toggle" data-ext-ri="${ri}" data-ext-ui="${ui}" ${isLinkEnabled ? 'checked' : ''}>
                <span class="slider"></span>
              </label>
              <input class="inp inp-ext-url" data-ext-ri="${ri}" data-ext-ui="${ui}" value="${esc(linkUrl)}" placeholder="https://example.com/page" style="${!isLinkEnabled ? 'opacity:0.4; text-decoration:line-through;' : ''}">
              ${rule.urls.length > 1 ? `<button class="btn-del-ext-url" data-ext-ri="${ri}" data-ext-ui="${ui}" title="Remove link" style="background:rgba(255,255,255,0.05); border:1px solid var(--border-color); color:var(--text-muted); border-radius:6px; width:28px; height:28px; display:flex; align-items:center; justify-content:center; cursor:pointer; font-size:11px; flex-shrink:0;">✕</button>` : ''}
            </div>
          `;
          }).join('')}
          <button class="btn-add-ext-url" data-ext-ri="${ri}" style="align-self:flex-start; background:none; border:1px dashed var(--border-color); color:var(--color-primary); border-radius:6px; padding:4px 10px; font-size:11px; font-weight:500; cursor:pointer; transition:all 0.15s; margin-top:2px;">+ Add Link</button>
        </div>
        <div class="ext-picker" style="margin-top:8px;">
          ${(rule.extensionIds || []).map(id => {
            const ext = allExts.find(e => e.id === id);
            const name = ext ? ext.name : id.substring(0,12)+'...';
            return `<label class="ext-chip">
              <input type="checkbox" class="chk-ext" value="${esc(id)}" checked>
              <span>${esc(name)}</span>
            </label>`;
          }).join('')}
        </div>
        <div class="rule-actions" style="margin-top:8px; padding-top:8px; display:flex; justify-content:flex-start;">
          <button class="btn-add-ext-modal" data-ext-ri="${ri}" style="background:none; border:1px solid var(--border-color); color:var(--color-primary); border-radius:6px; padding:4px 10px; font-size:11px; font-weight:500; cursor:pointer; transition:all 0.15s;">+ Add Extension</button>
        </div>
      </div>`;
  }).join('');
  if (fleam.extRules.length === 0) {
    container.innerHTML = '<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:16px;">No extension rules yet. Add one below.</div>';
  }
}

async function getAllExtensions() {
  try {
    const list = await chrome.management.getAll();
    const selfId = chrome.runtime.id;
    return list.filter(item => item.id !== selfId && item.type !== 'theme');
  } catch { return []; }
}

async function loadInstalledHelper() {
  try {
    const list = await chrome.management.getAll();
    const selfId = chrome.runtime.id;
    installedExtensions = list.filter(item => item.id !== selfId && item.type !== 'theme');
    await renderInstalledHelper();
  } catch (err) {}
}

async function renderInstalledHelper() {
  const query = (helperSearch || {}).value || '';
  const q = query.toLowerCase().trim();
  const filtered = q
    ? installedExtensions.filter(e => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
    : installedExtensions;

  if (!installedList) return;
  if (filtered.length === 0) {
    installedList.innerHTML = '<div style="font-size: 11px; color: var(--text-muted); text-align: center; padding: 10px;">No matching extensions</div>';
    return;
  }

  const { instantVpnExtIds = [] } = await chrome.storage.local.get('instantVpnExtIds');
  const targetSet = new Set(instantVpnExtIds);

  installedList.innerHTML = filtered.map(item => {
    const isTarget = targetSet.has(item.id);
    const isEnabled = item.enabled;
    return `
      <div class="installed-item" data-ext-id="${esc(item.id)}" style="display:flex; align-items:center; justify-content:space-between; padding:8px 10px; gap:8px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:8px; margin-bottom:6px; transition:background 0.15s;">
        <div class="installed-info" style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:6px; margin-bottom:2px;">
            <span class="installed-name" style="font-weight:600; font-size:12px; color:var(--text-main); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${esc(item.name)}">${esc(item.name)}</span>
            ${isTarget ? '<span style="font-size:9px; background:rgba(82,196,26,0.15); color:#52c41a; border:1px solid rgba(82,196,26,0.3); padding:1px 5px; border-radius:3px; font-weight:600; flex-shrink:0;">Shield Target</span>' : ''}
          </div>
          <span class="installed-id" style="font-size:10px; color:var(--text-muted); font-family:monospace;">${esc(item.id)}</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
          <label style="display:flex; align-items:center; gap:4px; font-size:10.5px; color:var(--text-secondary); cursor:pointer; user-select:none;" title="Include in Header Shield Instant Toggle">
            <input type="checkbox" class="chk-instant-target" data-ext-id="${esc(item.id)}" ${isTarget ? 'checked' : ''} style="accent-color:var(--color-primary); cursor:pointer;">
            <span>Shield</span>
          </label>
          <label class="switch" title="${isEnabled ? '1-click disable extension' : '1-click enable extension'}">
            <input type="checkbox" class="chk-toggle-ext" data-ext-id="${esc(item.id)}" ${isEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
      </div>
    `;
  }).join('');
}

// A second, older loadLogs() used to sit here, rendering the Extensions panel's own
// "Activity Logs" box. It was unreachable — the Logs tab declares loadLogs() later in
// this same scope, so that one always won. The duplicate block is gone with it.

function getDraftUrl(prefix, chatId) {
  const isDefault = !chatId || chatId.startsWith('default');
  if (isDefault) {
    switch (prefix) {
      case 'chatgpt': return 'https://chatgpt.com/';
      case 'claude': return 'https://claude.ai/new';
      case 'deepseek': return 'https://chat.deepseek.com/';
      case 'gemini': return 'https://gemini.google.com/app';
      case 'qwen': return 'https://chat.qwen.ai/';
      default: return '#';
    }
  }

  const isProject = chatId.startsWith('p_');
  const realId = isProject ? chatId.slice(2) : chatId;

  switch (prefix) {
    case 'chatgpt':
      return `https://chatgpt.com/c/${realId}`;
    case 'claude':
      return isProject ? `https://claude.ai/project/${realId}` : `https://claude.ai/chat/${realId}`;
    case 'deepseek':
      return `https://chat.deepseek.com/a/chat/s/${realId}`;
    case 'gemini':
      return `https://gemini.google.com/app/${realId}`;
    case 'qwen':
      return isProject ? `https://chat.qwen.ai/p/${realId}` : `https://chat.qwen.ai/c/${realId}`;
    default:
      return '#';
  }
}

async function loadDrafts() {
  const container = document.getElementById('draft-list');
  if (!container) return;
  try {
    const all = await chrome.storage.local.get(null);
    const draftKeys = Object.keys(all).filter(k => /^(qwen|deepseek|claude|chatgpt|gemini)Draft_/.test(k));
    
    const syncSettings = await chrome.storage.sync.get({ draftIgnoredKeywords: "Ready?, veo, ok, hi, hello" });
    const ignoredKeywords = (syncSettings.draftIgnoredKeywords || "")
      .split(/[,;\n]+/)
      .map(k => k.trim().toLowerCase())
      .filter(Boolean);

    // Filter & remove empty drafts & ignored keywords
    const keysToRemove = [];
    const validDrafts = [];
    for (const key of draftKeys) {
      const raw = all[key];
      const text = (typeof raw === 'string' ? raw : (raw?.text || '')).trim();
      if (!text || ignoredKeywords.includes(text.toLowerCase())) {
        keysToRemove.push(key);
      } else {
        validDrafts.push({ key, text });
      }
    }

    if (keysToRemove.length > 0) {
      chrome.storage.local.remove(keysToRemove);
    }

    // Limit display & storage to 30 drafts max
    if (validDrafts.length > 30) {
      const excess = validDrafts.slice(30);
      chrome.storage.local.remove(excess.map(d => d.key));
      validDrafts.length = 30;
    }

    if (validDrafts.length === 0) {
      container.innerHTML = '<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:16px;">No drafts saved</div>';
      return;
    }

    const siteLabels = { qwen:'Qwen', deepseek:'DeepSeek', claude:'Claude', chatgpt:'ChatGPT', gemini:'Gemini' };
    const draftSearch = document.getElementById('draft-search');
    const query = draftSearch ? draftSearch.value.trim().toLowerCase() : '';
    const filteredDrafts = query
      ? validDrafts.filter(d => d.text.toLowerCase().includes(query) || d.key.toLowerCase().includes(query))
      : validDrafts;

    if (filteredDrafts.length === 0) {
      container.innerHTML = '<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:16px;">No drafts match search</div>';
      return;
    }

    container.innerHTML = filteredDrafts.map(({ key, text }) => {
      const [prefix] = key.split('Draft_');
      const site = siteLabels[prefix] || prefix;
      const chatId = key.slice(key.indexOf('Draft_') + 6) || '';
      const url = getDraftUrl(prefix, chatId);
      const preview = text.replace(/\n/g, ' ').substring(0, 80);
      const cleanId = chatId.startsWith('p_') ? chatId.slice(2) : chatId;
      const displayChatId = chatId.startsWith('default') ? 'New Page' : (cleanId.length > 12 ? cleanId.substring(0, 12) + '…' : cleanId);
      
      return `<div class="draft-item" data-key="${esc(key)}" data-url="${esc(url)}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;">
          <span class="draft-label">${esc(site)}</span>
          <span style="font-size:10px;color:var(--text-muted);" title="${esc(chatId)}">${esc(displayChatId)}</span>
        </div>
        <span class="draft-text" title="${esc(text)}">${esc(preview)}${text.length > 80 ? '…' : ''}</span>
        <div style="display:flex;gap:4px;width:100%;justify-content:flex-end;margin-top:4px;">
          <button class="draft-btn" data-action="open" title="Open or switch to chat tab">🔗 Open</button>
          <button class="draft-btn" data-action="insert" title="Insert draft into active tab">📥 Insert</button>
          <button class="draft-btn" data-action="copy" title="Copy draft">📋 Copy</button>
          <button class="draft-btn danger" data-action="delete" title="Delete draft">✕</button>
        </div>
      </div>`;
    }).join('');
  } catch {}
}

function bindFlowMateUI() {
  if (masterRedirect) {
    masterRedirect.addEventListener('change', async e => {
      fleam.redirectEnabled = e.target.checked;
      addLogEntry('activity', `Redirect Rules master switch turned ${fleam.redirectEnabled ? 'ON' : 'OFF'}.`);
      await save('redirectEnabled', fleam.redirectEnabled);
      await msgBg('syncRedirect');
    });
  }

  if (masterClick) {
    masterClick.addEventListener('change', async e => {
      // Same gate as the header button, and for the same reason: this used to
      // disable every rule in place, so turning it back on lost whichever
      // rules you had already switched off yourself.
      await setAutoClickMaster(e.target.checked);
    });
  }

  if (toggleAutorefreshCrash) {
    toggleAutorefreshCrash.addEventListener('change', async e => {
      fleam.autoRefreshCrash = e.target.checked;
      addLogEntry('activity', `Auto-Refresh on Crash turned ${fleam.autoRefreshCrash ? 'ON' : 'OFF'}.`);
      await save('autoRefreshCrash', fleam.autoRefreshCrash);
      await msgBg('notifyContent');
      autoSaveUniversalSettings();
    });
  }

  if (masterExt) {
    masterExt.addEventListener('change', async e => {
      fleam.extEnabled = e.target.checked;
      addLogEntry('activity', `Extension Rules master switch turned ${fleam.extEnabled ? 'ON' : 'OFF'}.`);
      await save('extEnabled', fleam.extEnabled);
      await msgBg('extUpdated');
      setTimeout(updateHeaderVpnButtonState, 300);
    });
  }

  if (toggleUrbanVpnRules) {
    toggleUrbanVpnRules.addEventListener('change', async e => {
      fleam.urbanVpnAutoDisable = e.target.checked;
      addLogEntry('activity', `Urban VPN in Extension Rules turned ${fleam.urbanVpnAutoDisable ? 'ON' : 'OFF'}.`);
      await save('urbanVpnAutoDisable', fleam.urbanVpnAutoDisable);
      // Re-evaluate the active tab now, so flipping the switch has a visible effect
      // without waiting for a navigation.
      await msgBg('extUpdated');
      autoSaveUniversalSettings();
    });
  }

  if (addRedirectBtn) {
    addRedirectBtn.addEventListener('click', async () => {
      pushRedirectHistory();
      fleam.redirectRules.push({
        id: crypto.randomUUID(),
        sourceUrl: '',
        destUrl: '',
        enabled: true
      });
      await persistRedirects();
      renderRedirects();
    });
  }

  if (addClickBtn) {
    addClickBtn.addEventListener('click', async () => {
      fleam.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: '',
        selector: '',
        label: '',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      await persistClicks();
      renderClicks();
    });
  }

  if (addExtRuleBtn) {
    addExtRuleBtn.addEventListener('click', async () => {
      fleam.extRules.push({
        id: crypto.randomUUID(),
        url: '',
        urls: [{ url: '', enabled: true }],
        action: 'disable',
        extensionIds: []
      });
      await persistExtRules();
      renderExtRules();
    });
  }

  // The Copy / Clear buttons that used to sit next to the Extensions panel's Activity
  // Logs box are gone with that box. The Logs tab owns its own pair (btn-clear-logs).

  document.getElementById('undo-redirect')?.addEventListener('click', undoRedirect);
  document.getElementById('redo-redirect')?.addEventListener('click', redoRedirect);
  document.getElementById('apply-redirect')?.addEventListener('click', async () => {
    await persistRedirects();
    const btn = document.getElementById('apply-redirect');
    if (btn) { btn.textContent = '✓ Applied!'; setTimeout(() => { btn.textContent = 'Apply Redirects'; }, 1500); }
  });

  if (helperSearch) {
    helperSearch.addEventListener('input', renderInstalledHelper);
  }

  document.addEventListener('input', (e) => {
    if (e.target.classList.contains('inp-redirect-src') || e.target.classList.contains('inp-redirect-dst')) {
      onRedirectInput(e);
    }
    if (e.target.classList.contains('inp-click-url') || e.target.classList.contains('inp-click-sel') || e.target.classList.contains('inp-click-label') || e.target.classList.contains('inp-click-delay')) {
      onClickInput(e);
    }
    if (e.target.classList.contains('inp-ext-url')) onExtRuleInput(e);
  });

  document.addEventListener('change', async (e) => {
    if (e.target.classList.contains('chk-redirect')) onRedirectToggle(e);
    if (e.target.classList.contains('inp-redirect-src') || e.target.classList.contains('inp-redirect-dst')) {
      pushRedirectHistory();
      persistRedirects();
    }
    if (e.target.classList.contains('chk-click')) onClickToggle(e);
    if (e.target.classList.contains('chk-click-delay')) onClickDelayToggle(e);
    if (e.target.classList.contains('chk-ext')) onExtRuleCheckChange(e);
    if (e.target.classList.contains('chk-ext-url-toggle')) onExtUrlToggle(e);

    if (e.target.classList.contains('chk-instant-target')) {
      const extId = e.target.dataset.extId;
      if (!extId) return;
      const { instantVpnExtIds = [] } = await chrome.storage.local.get('instantVpnExtIds');
      let updated = [...instantVpnExtIds];
      if (e.target.checked) {
        if (!updated.includes(extId)) updated.push(extId);
      } else {
        updated = updated.filter(id => id !== extId);
      }
      await chrome.storage.local.set({ instantVpnExtIds: updated });
      await renderInstalledHelper();
      await updateHeaderVpnButtonState();
      autoSaveUniversalSettings();
    }

    if (e.target.classList.contains('chk-toggle-ext')) {
      const extId = e.target.dataset.extId;
      if (!extId) return;
      const newState = e.target.checked;
      try {
        await chrome.management.setEnabled(extId, newState);
        addLogEntry('activity', `1-Click: ${newState ? 'Enabled' : 'Disabled'} "${extId}"`);
        await loadInstalledHelper();
        await updateHeaderVpnButtonState();
        await msgBg('extUpdated');
      } catch (err) {
        console.error(`Failed to toggle extension ${extId}:`, err);
        e.target.checked = !newState;
      }
    }
  });

  document.addEventListener('click', (e) => {
    const addUrlBtn = e.target.closest('.btn-add-ext-url');
    if (addUrlBtn) {
      const ri = parseInt(addUrlBtn.dataset.extRi, 10);
      const rule = fleam.extRules[ri];
      if (rule) {
        if (!Array.isArray(rule.urls)) rule.urls = rule.url ? [{ url: rule.url, enabled: true }] : [];
        rule.urls.push({ url: '', enabled: true });
        const activeFirst = rule.urls.find(u => u.enabled && u.url);
        rule.url = activeFirst ? activeFirst.url : (rule.urls[0]?.url || '');
        persistExtRules();
        renderExtRules();
      }
      return;
    }

    const delUrlBtn = e.target.closest('.btn-del-ext-url');
    if (delUrlBtn) {
      const ri = parseInt(delUrlBtn.dataset.extRi, 10);
      const ui = parseInt(delUrlBtn.dataset.extUi, 10);
      const rule = fleam.extRules[ri];
      if (rule && Array.isArray(rule.urls)) {
        rule.urls.splice(ui, 1);
        if (rule.urls.length === 0) rule.urls = [{ url: '', enabled: true }];
        const activeFirst = rule.urls.find(u => u.enabled && u.url);
        rule.url = activeFirst ? activeFirst.url : (rule.urls[0]?.url || '');
        persistExtRules();
        renderExtRules();
      }
      return;
    }

    const toggle = e.target.closest('.ext-action-toggle');
    if (toggle) { onExtRuleToggle(toggle); return; }

    const addBtn = e.target.closest('.btn-add-ext-modal');
    if (addBtn) {
      const ri = parseInt(addBtn.dataset.extRi, 10);
      if (!isNaN(ri)) openAddExtModal(ri);
      return;
    }

    // Draft: expand on click
    const draftItem = e.target.closest('.draft-item');
    if (draftItem && !e.target.closest('.draft-btn')) {
      const text = draftItem.querySelector('.draft-text');
      if (text) text.classList.toggle('expanded');
      return;
    }
    // Draft: open link
    const openBtn = e.target.closest('[data-action="open"]');
    if (openBtn && draftItem) {
      const url = draftItem.dataset.url;
      const key = draftItem.dataset.key || '';
      const chatId = key.slice(key.indexOf('Draft_') + 6) || '';
      const cleanId = chatId.startsWith('p_') ? chatId.slice(2) : chatId;
      if (url && url !== '#') {
        chrome.tabs.query({}, tabs => {
          const existing = tabs.find(t => {
            if (!t.url) return false;
            if (!chatId.startsWith('default') && cleanId.length > 3) {
              return t.url.includes(cleanId);
            }
            return t.url.replace(/\/$/, '') === url.replace(/\/$/, '');
          });
          if (existing) {
            chrome.tabs.update(existing.id, { active: true });
            chrome.windows.update(existing.windowId, { focused: true });
          } else {
            chrome.tabs.create({ url });
          }
        });
      }
      return;
    }

    // Draft: insert into active tab
    const insertBtn = e.target.closest('[data-action="insert"]');
    if (insertBtn && draftItem) {
      const key = draftItem.dataset.key;
      chrome.storage.local.get(key).then(r => {
        const text = typeof r[key] === 'string' ? r[key] : (r[key]?.text || '');
        if (text) {
          chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
            if (tabs[0] && tabs[0].id) {
              chrome.tabs.sendMessage(tabs[0].id, { type: "INSERT_DRAFT", text }, resp => {
                if (chrome.runtime.lastError || !resp || !resp.ok) {
                  if (typeof showToast === 'function') showToast("Could not insert. Make sure AI chat page is active.");
                } else {
                  if (typeof showToast === 'function') showToast("Draft inserted into active prompt!");
                }
              });
            } else {
              if (typeof showToast === 'function') showToast("No active tab found.");
            }
          });
        }
      });
      return;
    }

    // Draft: copy
    const copyBtn = e.target.closest('[data-action="copy"]');
    if (copyBtn && draftItem) {
      const key = draftItem.dataset.key;
      chrome.storage.local.get(key).then(r => {
        const val = typeof r[key] === 'string' ? r[key] : (r[key]?.text || '');
        if (val) navigator.clipboard.writeText(val);
      });
      return;
    }
    // Draft: delete
    const delDraft = e.target.closest('[data-action="delete"]');
    if (delDraft && draftItem) {
      const key = draftItem.dataset.key;
      chrome.storage.local.remove(key).then(loadDrafts);
      return;
    }

    const delBtn = e.target.closest('.btn-del-rule');
    if (!delBtn) return;
    const card = delBtn.closest('.rule-card, .ext-rule-card');
    if (!card) return;
    if (card.closest('#redirect-rules')) {
      pushRedirectHistory();
      fleam.redirectRules = fleam.redirectRules.filter(r => r.id !== card.dataset.ruleId);
      persistRedirects();
      renderRedirects();
    } else if (card.closest('#click-rules')) {
      fleam.autoClickRules = fleam.autoClickRules.filter(r => r.id !== card.dataset.ruleId);
      persistClicks();
      renderClicks();
    } else if (card.classList.contains('ext-rule-card')) {
      const ri = parseInt(card.dataset.extRi, 10);
      fleam.extRules.splice(ri, 1);
      persistExtRules();
      renderExtRules();
    }
  });
}

function onExtRuleInput(e) {
  const card = e.target.closest('.ext-rule-card');
  if (!card) return;
  const ri = parseInt(card.dataset.extRi, 10);
  const rule = fleam.extRules[ri];
  if (!rule) return;
  if (e.target.classList.contains('inp-ext-url')) {
    const ui = parseInt(e.target.dataset.extUi, 10);
    if (!Array.isArray(rule.urls)) rule.urls = [{ url: '', enabled: true }];
    if (!isNaN(ui) && ui >= 0 && rule.urls[ui]) {
      if (typeof rule.urls[ui] === 'string') {
        rule.urls[ui] = { url: e.target.value, enabled: true };
      } else {
        rule.urls[ui].url = e.target.value;
      }
    }
    const activeFirst = rule.urls.find(u => u.enabled && u.url);
    rule.url = activeFirst ? activeFirst.url : (rule.urls[0]?.url || '');
  }
  debouncePersistExt();
}

function onExtUrlToggle(e) {
  const card = e.target.closest('.ext-rule-card');
  if (!card) return;
  const ri = parseInt(e.target.dataset.extRi, 10);
  const ui = parseInt(e.target.dataset.extUi, 10);
  const rule = fleam.extRules[ri];
  if (!rule || !Array.isArray(rule.urls) || !rule.urls[ui]) return;

  if (typeof rule.urls[ui] === 'string') {
    rule.urls[ui] = { url: rule.urls[ui], enabled: e.target.checked };
  } else {
    rule.urls[ui].enabled = e.target.checked;
  }
  const activeFirst = rule.urls.find(u => u.enabled && u.url);
  rule.url = activeFirst ? activeFirst.url : (rule.urls[0]?.url || '');

  const linkUrl = rule.urls[ui].url || 'link';
  addLogEntry('activity', `Extension Rule link "${linkUrl}" turned ${e.target.checked ? 'ON' : 'OFF'}.`);

  persistExtRules();
  renderExtRules();
}

function onExtRuleToggle(btn) {
  const card = btn.closest('.ext-rule-card');
  if (!card) return;
  const ri = parseInt(card.dataset.extRi, 10);
  const rule = fleam.extRules[ri];
  if (!rule) return;
  rule.action = rule.action === 'enable' ? 'disable' : 'enable';
  addLogEntry('activity', `Extension Rule action changed to ${rule.action.toUpperCase()}.`);
  persistExtRules();
  renderExtRules();
}

function onExtRuleCheckChange(e) {
  const card = e.target.closest('.ext-rule-card');
  if (!card) return;
  const ri = parseInt(card.dataset.extRi, 10);
  const rule = fleam.extRules[ri];
  if (!rule) return;
  const id = e.target.value;
  if (e.target.checked) {
    if (!rule.extensionIds.includes(id)) rule.extensionIds.push(id);
  } else {
    rule.extensionIds = rule.extensionIds.filter(eid => eid !== id);
  }
  persistExtRules();
}

function onRedirectInput(e) {
  const card = e.target.closest('.rule-card');
  if (!card) return;
  const rule = fleam.redirectRules.find(r => r.id === card.dataset.ruleId);
  if (!rule) return;
  if (e.target.classList.contains('inp-redirect-src')) rule.sourceUrl = e.target.value;
  if (e.target.classList.contains('inp-redirect-dst')) rule.destUrl = e.target.value;
  debouncePersist('redirect');
}

function onRedirectToggle(e) {
  const card = e.target.closest('.rule-card');
  if (!card) return;
  const rule = fleam.redirectRules.find(r => r.id === card.dataset.ruleId);
  if (!rule) return;
  pushRedirectHistory();
  rule.enabled = e.target.checked;
  addLogEntry('activity', `Redirect Rule "${rule.sourceUrl || 'rule'}" ${rule.enabled ? 'ENABLED' : 'DISABLED'}.`);
  persistRedirects();
}

function onClickInput(e) {
  const card = e.target.closest('.rule-card');
  if (!card) return;
  const rule = fleam.autoClickRules.find(r => r.id === card.dataset.ruleId);
  if (!rule) return;
  if (e.target.classList.contains('inp-click-url')) rule.urlPattern = e.target.value;
  if (e.target.classList.contains('inp-click-sel')) rule.selector = e.target.value;
  if (e.target.classList.contains('inp-click-label')) rule.label = e.target.value;
  if (e.target.classList.contains('inp-click-delay')) {
    const v = parseFloat(e.target.value);
    rule.delay = isNaN(v) || v < 0 ? 0 : v;
  }
  debouncePersist('click');
}

function onClickDelayToggle(e) {
  const card = e.target.closest('.rule-card');
  if (!card) return;
  const rule = fleam.autoClickRules.find(r => r.id === card.dataset.ruleId);
  if (!rule) return;
  rule.delayEnabled = e.target.checked;
  const wrap = card.querySelector('.delay-input-wrap');
  if (wrap) {
    wrap.style.opacity = rule.delayEnabled ? '1' : '0.35';
    wrap.style.pointerEvents = rule.delayEnabled ? 'auto' : 'none';
  }
  addLogEntry('activity', `Auto Click Rule "${rule.label || rule.selector || 'rule'}" delay ${rule.delayEnabled ? 'ENABLED (' + (rule.delay !== undefined ? rule.delay : 1) + 's)' : 'DISABLED'}.`);
  persistClicks();
}

function onClickToggle(e) {
  const card = e.target.closest('.rule-card');
  if (!card) return;
  const rule = fleam.autoClickRules.find(r => r.id === card.dataset.ruleId);
  if (!rule) return;
  rule.enabled = e.target.checked;
  addLogEntry('activity', `Auto Click Rule "${rule.label || rule.selector || 'rule'}" ${rule.enabled ? 'ENABLED' : 'DISABLED'}.`);
  persistClicks();
}

async function persistRedirects() {
  if (fleam.redirectRules && fleam.redirectRules.length > 0) {
    fleam.redirectRules.forEach(r => {
      if (r.destUrl && r.destUrl.trim() && !/^https?:\/\//i.test(r.destUrl.trim())) {
        r.destUrl = 'https://' + r.destUrl.trim();
      }
    });
  }
  await chrome.storage.local.set({ redirectRules: fleam.redirectRules });
  await msgBg('syncRedirect');
  autoSaveUniversalSettings();
}

function pushRedirectHistory() {
  redirectHistory.push(JSON.parse(JSON.stringify(fleam.redirectRules)));
  if (redirectHistory.length > MAX_REDIRECT_HISTORY) redirectHistory.shift();
  redirectRedo = [];
  updateUndoRedoButtons();
}

async function undoRedirect() {
  if (redirectHistory.length === 0) return;
  redirectRedo.push(JSON.parse(JSON.stringify(fleam.redirectRules)));
  fleam.redirectRules = redirectHistory.pop();
  await persistRedirects();
  renderRedirects();
  updateUndoRedoButtons();
}

async function redoRedirect() {
  if (redirectRedo.length === 0) return;
  redirectHistory.push(JSON.parse(JSON.stringify(fleam.redirectRules)));
  fleam.redirectRules = redirectRedo.pop();
  await persistRedirects();
  renderRedirects();
  updateUndoRedoButtons();
}

function updateUndoRedoButtons() {
  const undoBtn = document.getElementById('undo-redirect');
  const redoBtn = document.getElementById('redo-redirect');
  if (undoBtn) undoBtn.disabled = redirectHistory.length === 0;
  if (redoBtn) redoBtn.disabled = redirectRedo.length === 0;
}

async function persistClicks() {
  await chrome.storage.local.set({ autoClickRules: fleam.autoClickRules });
  await msgBg('notifyContent');
  autoSaveUniversalSettings();
}

async function persistExtRules() {
  await chrome.storage.local.set({ extRules: fleam.extRules });
  await msgBg('extUpdated');
  autoSaveUniversalSettings();
}

const debouncePersist = (() => {
  let timer;
  return (kind) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      kind === 'redirect' ? persistRedirects() : persistClicks();
    }, 400);
  };
})();

const debouncePersistExt = (() => {
  let timer;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(persistExtRules, 400);
  };
})();

async function save(key, val) {
  await chrome.storage.local.set({ [key]: val });
}

async function msgBg(type) {
  try { await chrome.runtime.sendMessage({ type }); } catch {}
}

// ===== EXISTING OMNIAI LOGIC BELOW =====

async function loadQueueFromStorage() {
  if (!chatId) await queryChatId();

  if (chatId) {
    const queueKey = `promptQueue_${chatId}`;
    const cursorKey = `queueCursor_${chatId}`;
    const result = await chrome.storage.local.get([queueKey, cursorKey]);
    currentQueue = result[queueKey] || [];
    cursor = result[cursorKey] || 0;
    // Rehydrate attachment bytes (stripped for storage, see stripQueueForStorage)
    try {
      const missing = currentQueue.some(it => it && it.attachments && it.attachments.some(a => a && a.id && !a.data));
      if (missing) {
        const all = await dbGetAllMedia();
        const byId = new Map((all || []).map(m => [m.id, m]));
        for (const it of currentQueue) {
          if (it && it.attachments) {
            for (const a of it.attachments) {
              if (a && a.id && !a.data && byId.has(a.id)) a.data = byId.get(a.id).data;
            }
          }
        }
      }
    } catch (e) {
      console.warn('Queue media rehydrate failed:', e);
    }
  } else {
    currentQueue = [];
    cursor = 0;
  }

  const pacing = await chrome.storage.sync.get(['quietTime', 'gapTime', 'errorCooldownSec', 'errorMaxRetries']);
  if (pacing.quietTime) quietTimeInput.value = pacing.quietTime;
  if (pacing.gapTime) gapTimeInput.value = pacing.gapTime;
  if (pacing.errorCooldownSec) errorCooldownInput.value = pacing.errorCooldownSec;
  if (pacing.errorMaxRetries) errorRetriesInput.value = pacing.errorMaxRetries;

  renderQueue();
}

// Queue items carry full base64 attachment bytes in memory (content script needs
// them to send), but chrome.storage.local caps at ~10MB — persisting bytes blows the
// quota and kills every save. Persist metadata only; bytes rehydrate from Library on load.
function stripQueueForStorage(queue) {
  return (queue || []).map(item => {
    if (item && typeof item === 'object' && Array.isArray(item.attachments)) {
      return { ...item, attachments: item.attachments.map(a => ({ id: a.id, name: a.name, type: a.type, size: a.size })) };
    }
    return item;
  });
}

async function saveQueueToStorage() {
  if (!chatId) return;
  try {
    const queueKey = `promptQueue_${chatId}`;
    const cursorKey = `queueCursor_${chatId}`;
    await chrome.storage.local.set({
      [queueKey]: stripQueueForStorage(currentQueue),
      [cursorKey]: cursor
    });
  } catch (e) {
    console.warn('Queue save failed:', e);
  }
}

async function saveQueueToSpecificId(targetChatId, queueData, cursorData) {
  if (!targetChatId) return;
  try {
    const queueKey = `promptQueue_${targetChatId}`;
    const cursorKey = `queueCursor_${targetChatId}`;
    await chrome.storage.local.set({
      [queueKey]: stripQueueForStorage(queueData),
      [cursorKey]: cursorData
    });
  } catch (e) {
    console.warn('Queue save failed:', e);
  }
}

async function savePacingSettings() {
  const quietVal = parseFloat(quietTimeInput.value);
  const gapVal = parseFloat(gapTimeInput.value);
  const quietTime = isNaN(quietVal) ? 1 : quietVal;
  const gapTime = isNaN(gapVal) ? 1 : gapVal;

  const cdVal = parseFloat(errorCooldownInput ? errorCooldownInput.value : '');
  const errorCooldownSec = isNaN(cdVal) || cdVal <= 0 ? 15 : cdVal;
  const rtVal = parseInt(errorRetriesInput ? errorRetriesInput.value : '', 10);
  const errorMaxRetries = isNaN(rtVal) || rtVal < 1 ? 3 : rtVal;

  await chrome.storage.sync.set({ quietTime, gapTime, errorCooldownSec, errorMaxRetries });
  sendToActiveTab({ type: "updatePacing", quietTime, gapTime, errorCooldownSec, errorMaxRetries });
}

// ===== MEDIA LIBRARY ENGINE & ATTACHMENT HELPERS =====
const IDB_NAME = 'OmniFlashLibraryDB';
const IDB_STORE = 'media';

function openSidepanelDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = (e) => {
      if (!e.target.result.objectStoreNames.contains(IDB_STORE)) {
        e.target.result.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbGetAllMedia() {
  try {
    const db = await openSidepanelDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return [];
  }
}

async function dbAddMedia(item) {
  const db = await openSidepanelDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbDeleteMedia(id) {
  const db = await openSidepanelDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbClearAllMedia() {
  const db = await openSidepanelDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function getPromptText(item) {
  if (typeof item === 'string') return item;
  return (item && typeof item === 'object' && item.text) ? item.text : '';
}

function getPromptAttachments(item) {
  if (typeof item === 'object' && item !== null && Array.isArray(item.attachments)) {
    return item.attachments;
  }
  return [];
}

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function loadLibraryUI() {
  const grid = document.getElementById('library-grid');
  const countBadge = document.getElementById('library-count-badge');
  if (!grid) return;

  const items = await dbGetAllMedia();
  if (countBadge) countBadge.textContent = `${items.length} item${items.length === 1 ? '' : 's'}`;

  if (items.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 20px 0; font-size: 12px;">
        No media in library yet.<br>Click "Upload Media" to add images or videos.
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  items.forEach(item => {
    const card = document.createElement('div');
    card.className = 'library-card';

    const delBtn = document.createElement('button');
    delBtn.className = 'library-card-del';
    delBtn.innerHTML = '&times;';
    delBtn.title = 'Delete from Library';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (confirm(`Remove "${item.name}" from Media Library?`)) {
        await dbDeleteMedia(item.id);
        addLogEntry('activity', `Deleted "${item.name}" from Media Library.`);
        await loadLibraryUI();
      }
    });
    card.appendChild(delBtn);

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'library-thumb-wrapper';

    const isMd = (item.name || '').toLowerCase().endsWith('.md') || (item.type || '').includes('markdown');
    if (item.type && item.type.startsWith('image/')) {
      const img = document.createElement('img');
      img.className = 'library-thumb';
      img.src = item.data;
      img.alt = item.name;
      thumbWrap.appendChild(img);
    } else if (isMd) {
      const mdWrap = document.createElement('div');
      mdWrap.className = 'library-thumb-video';
      mdWrap.style.color = '#5856d6';
      mdWrap.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
        <span style="font-size: 9px; font-weight: 700; margin-top: 2px; color: var(--text-secondary);">DOC (MD)</span>
      `;
      thumbWrap.appendChild(mdWrap);
    } else {
      const videoWrap = document.createElement('div');
      videoWrap.className = 'library-thumb-video';
      videoWrap.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 7l-7 5 7 5V7z"></path><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>
        <span style="font-size: 9px; margin-top: 2px;">VIDEO</span>
      `;
      thumbWrap.appendChild(videoWrap);
    }
    card.appendChild(thumbWrap);

    const info = document.createElement('div');
    info.className = 'library-info';

    const filename = document.createElement('span');
    filename.className = 'library-filename';
    filename.textContent = item.name;
    filename.title = item.name;
    info.appendChild(filename);

    const meta = document.createElement('div');
    meta.className = 'library-meta';
    meta.innerHTML = `<span>${formatFileSize(item.size)}</span><span>${(item.type || '').split('/')[1] || ''}</span>`;
    info.appendChild(meta);

    card.appendChild(info);

    // Click card to attach directly to current prompt draft
    card.style.cursor = 'pointer';
    card.title = 'Click to attach to prompt draft';
    card.addEventListener('click', (e) => {
      if (e.target.closest('.library-card-del')) return;
      if (!pendingAttachments.some(att => att.id === item.id)) {
        pendingAttachments.push({
          id: item.id,
          name: item.name,
          type: item.type,
          size: item.size,
          data: item.data
        });
        renderPendingAttachments();
        addLogEntry('activity', `Attached "${item.name}" to prompt draft.`);
      }
      // Switch back to Auto Queue tab to see attachment
      const queueTabBtn = document.querySelector('.tab-btn[data-tab="tab-queue"]');
      if (queueTabBtn) queueTabBtn.click();
    });

    grid.appendChild(card);
  });
}

async function handleFileUpload(files) {
  if (!files || files.length === 0) return;

  for (const file of Array.from(files)) {
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.readAsDataURL(file);
    });

    const mediaItem = {
      id: 'media_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      name: file.name,
      type: file.type || 'application/octet-stream',
      size: file.size,
      data: dataUrl,
      createdAt: Date.now()
    };

    await dbAddMedia(mediaItem);
  }

  addLogEntry('activity', `Uploaded ${files.length} media file(s) to Library.`);
  await loadLibraryUI();
}

function renderPendingAttachments() {
  const container = document.getElementById('pending-attachments');
  if (!container) return;

  if (pendingAttachments.length === 0) {
    container.style.display = 'none';
    container.innerHTML = '';
    return;
  }

  container.style.display = 'flex';
  container.innerHTML = '';

  pendingAttachments.forEach((att, idx) => {
    const chip = document.createElement('div');
    chip.className = 'attachment-chip';

    const isMd = (att.name || '').toLowerCase().endsWith('.md') || (att.type || '').includes('markdown');
    if (att.type && att.type.startsWith('image/')) {
      const img = document.createElement('img');
      img.className = 'attachment-chip-thumb';
      img.src = att.data;
      chip.appendChild(img);
    } else {
      const icon = document.createElement('div');
      icon.className = 'attachment-chip-icon';
      icon.textContent = isMd ? '📝' : (att.type && att.type.startsWith('video/') ? '🎥' : '📄');
      chip.appendChild(icon);
    }

    const name = document.createElement('span');
    name.className = 'attachment-chip-name';
    name.textContent = att.name || 'file';
    name.title = att.name || 'file';
    chip.appendChild(name);

    const delBtn = document.createElement('button');
    delBtn.className = 'attachment-chip-del';
    delBtn.innerHTML = '&times;';
    delBtn.title = 'Remove attachment';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      pendingAttachments.splice(idx, 1);
      renderPendingAttachments();
    });
    chip.appendChild(delBtn);

    container.appendChild(chip);
  });
}

async function openMediaPickerModal() {
  const modal = document.getElementById('modal-library-picker');
  const grid = document.getElementById('picker-grid');
  if (!modal || !grid) return;

  // Open modal instantly
  modal.classList.add('open');
  grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:20px;color:var(--text-secondary);font-size:12px;">Loading media items...</div>';

  selectedPickerMediaIds.clear();
  pendingAttachments.forEach(att => {
    if (att.id) selectedPickerMediaIds.add(att.id);
  });

  try {
    let items = await dbGetAllMedia();

    if (items.length === 0) {
      grid.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); padding: 20px 0; font-size: 12px;">
          No media items found in library.
        </div>
      `;
      return;
    }

    const sortVal = document.getElementById('picker-sort-select')?.value || 'az';
    if (sortVal === 'az') {
      // A-Z natural sort: 0-9 first, then a-z (case-insensitive, numeric-aware)
      items.sort((a, b) => {
        const nameA = (a.name || '').toString();
        const nameB = (b.name || '').toString();
        return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
      });
    } else {
      const getTime = (item) => item.createdAt || parseInt((item.id || '').split('_')[1], 10) || 0;
      items.sort((a, b) => {
        const timeA = getTime(a);
        const timeB = getTime(b);
        return sortVal === 'oldest' ? timeA - timeB : timeB - timeA;
      });
    }

    grid.innerHTML = '';
    items.forEach(item => {
      const pItem = document.createElement('div');
      const isSelected = selectedPickerMediaIds.has(item.id);
      pItem.className = 'picker-item' + (isSelected ? ' selected' : '');
      pItem.dataset.id = item.id;

      if (isSelected) {
        const badge = document.createElement('div');
        badge.className = 'picker-badge';
        badge.textContent = '✓';
        pItem.appendChild(badge);
      }

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'library-thumb-wrapper';
      thumbWrap.style.height = '56px';

      const isMd = (item.name || '').toLowerCase().endsWith('.md') || (item.type || '').includes('markdown');
      if (item.type && item.type.startsWith('image/')) {
        const img = document.createElement('img');
        img.className = 'library-thumb';
        img.src = item.data;
        thumbWrap.appendChild(img);
      } else if (isMd) {
        const iconDiv = document.createElement('div');
        iconDiv.className = 'library-thumb-video';
        iconDiv.style.color = '#5856d6';
        iconDiv.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>';
        thumbWrap.appendChild(iconDiv);
      } else {
        const iconDiv = document.createElement('div');
        iconDiv.className = 'library-thumb-video';
        iconDiv.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 7l-7 5 7 5V7z"></path><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>';
        thumbWrap.appendChild(iconDiv);
      }
      pItem.appendChild(thumbWrap);

      const fn = document.createElement('div');
      fn.className = 'library-filename';
      fn.style.marginTop = '4px';
      fn.style.textAlign = 'center';
      fn.textContent = item.name;
      fn.title = item.name;
      pItem.appendChild(fn);

      pItem.addEventListener('click', (e) => {
        e.stopPropagation();
        if (selectedPickerMediaIds.has(item.id)) {
          selectedPickerMediaIds.delete(item.id);
          pItem.classList.remove('selected');
          const b = pItem.querySelector('.picker-badge');
          if (b) b.remove();
        } else {
          selectedPickerMediaIds.add(item.id);
          pItem.classList.add('selected');
          const badge = document.createElement('div');
          badge.className = 'picker-badge';
          badge.textContent = '✓';
          pItem.appendChild(badge);
        }
      });

      grid.appendChild(pItem);
    });
  } catch (err) {
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:20px;color:var(--color-danger);font-size:12px;">Failed to load media items: ${err.message}</div>`;
  }
}

function closeMediaPickerModal() {
  const modal = document.getElementById('modal-library-picker');
  if (modal) modal.classList.remove('open');
}

async function confirmMediaPickerSelection() {
  const allItems = await dbGetAllMedia();
  const itemMap = new Map(allItems.map(i => [i.id, i]));

  pendingAttachments = [];
  selectedPickerMediaIds.forEach(id => {
    const item = itemMap.get(id);
    if (item) {
      pendingAttachments.push({
        id: item.id,
        name: item.name,
        type: item.type,
        size: item.size,
        data: item.data
      });
    }
  });

  renderPendingAttachments();
  addLogEntry('activity', `Attached ${selectedPickerMediaIds.size} media item(s) from Library picker.`);
  closeMediaPickerModal();
}

function renderQueue() {
  const previousScrollTop = queueList.scrollTop;
  queueList.innerHTML = '';

  const cleanBottom = document.getElementById('btn-clean-queue-bottom');
  if (currentQueue.length === 0) {
    queueCard.style.display = 'none';
    statusText.textContent = 'Queue Empty';
    if (cleanBottom) cleanBottom.style.display = 'none';
    return;
  }

  queueCard.style.display = 'block';
  if (cleanBottom) cleanBottom.style.display = 'block';
  statusText.textContent = `Prompt ${cursor + 1} of ${currentQueue.length}`;

  currentQueue.forEach((promptItem, index) => {
    const item = document.createElement('div');
    item.className = 'queue-item' + (index === cursor ? ' active' : '');
    item.setAttribute('draggable', 'true');

    const dragHandle = document.createElement('span');
    dragHandle.className = 'drag-handle';
    dragHandle.textContent = '⋮⋮';
    dragHandle.title = 'Drag to reorder';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'queue-item-content';

    const promptText = getPromptText(promptItem);
    const attachments = getPromptAttachments(promptItem);

    const textSpan = document.createElement('span');
    textSpan.className = 'queue-item-text';
    textSpan.textContent = `${index + 1}. ${promptText || '(Media Attachment Only)'}`;
    textSpan.title = promptText;
    textSpan.style.cursor = 'pointer';
    textSpan.addEventListener('click', () => setCursorIndex(index));
    contentDiv.appendChild(textSpan);

    if (attachments.length > 0) {
      const attsContainer = document.createElement('div');
      attsContainer.className = 'queue-item-attachments';

      attachments.forEach(att => {
        const mediaCard = document.createElement('div');
        mediaCard.className = 'queue-media-card';

        if (att.type && att.type.startsWith('image/')) {
          const img = document.createElement('img');
          img.className = 'queue-media-thumb';
          img.src = att.data;
          img.alt = att.name || 'image';
          mediaCard.appendChild(img);
        } else {
          const iconDiv = document.createElement('div');
          iconDiv.className = 'queue-media-icon';
          iconDiv.innerHTML = att.type && att.type.startsWith('video/') 
            ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 7l-7 5 7 5V7z"></path><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>'
            : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>';
          mediaCard.appendChild(iconDiv);
        }

        const nameLabel = document.createElement('span');
        nameLabel.className = 'queue-media-name';
        nameLabel.textContent = att.name || 'file';
        nameLabel.title = att.name || 'file';
        mediaCard.appendChild(nameLabel);

        attsContainer.appendChild(mediaCard);
      });

      contentDiv.appendChild(attsContainer);
    }

    const controls = document.createElement('div');
    controls.className = 'queue-item-controls';

    const btnEdit = document.createElement('button');
    btnEdit.className = 'icon-btn';
    btnEdit.innerHTML = '✎';
    btnEdit.title = 'Edit prompt';
    btnEdit.addEventListener('click', (e) => {
      e.stopPropagation();
      const pText = getPromptText(promptItem);
      const pAtts = getPromptAttachments(promptItem);
      promptInput.value = pText;
      pendingAttachments = [...pAtts];
      renderPendingAttachments();
      promptInput.focus();
      editingIndex = index;

      const editingIndEl = document.getElementById('editing-indicator');
      if (editingIndEl) editingIndEl.style.display = 'inline';

      btnInclude.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        Save Edit
      `;
    });

    const btnDel = document.createElement('button');
    btnDel.className = 'icon-btn icon-btn-delete';
    btnDel.innerHTML = '×';
    btnDel.title = 'Remove';
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      removePrompt(index);
    });

    controls.appendChild(btnEdit);
    controls.appendChild(btnDel);

    item.appendChild(dragHandle);
    item.appendChild(contentDiv);
    item.appendChild(controls);

    item.addEventListener('dragstart', (e) => {
      draggedIndex = index;
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', index);
    });

    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      return false;
    });

    item.addEventListener('dragenter', () => {
      if (index !== draggedIndex) item.classList.add('drag-over');
    });

    item.addEventListener('dragleave', () => {
      item.classList.remove('drag-over');
    });

    item.addEventListener('drop', async (e) => {
      e.preventDefault();
      item.classList.remove('drag-over');

      const fromIndex = draggedIndex;
      const toIndex = index;

      if (fromIndex !== null && fromIndex !== toIndex) {
        const [movedItem] = currentQueue.splice(fromIndex, 1);
        currentQueue.splice(toIndex, 0, movedItem);

        if (cursor === fromIndex) {
          cursor = toIndex;
        } else if (cursor > fromIndex && cursor <= toIndex) {
          cursor -= 1;
        } else if (cursor < fromIndex && cursor >= toIndex) {
          cursor += 1;
        }

        await saveQueueToStorage();
        renderQueue();
        sendToActiveTab({ type: "setCursor", cursor: cursor });
        sendToActiveTab({ type: "updateQueue", queue: currentQueue });
      }
    });

    item.addEventListener('dragend', () => {
      item.classList.remove('dragging');
      queueList.querySelectorAll('.queue-item').forEach(el => el.classList.remove('drag-over'));
      draggedIndex = null;
    });

    queueList.appendChild(item);
  });

  const activeItem = queueList.querySelector('.queue-item.active');
  if (activeItem) {
    if (cursor !== lastRenderedCursor) {
      activeItem.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      lastRenderedCursor = cursor;
    } else {
      queueList.scrollTop = previousScrollTop;
    }
  } else {
    queueList.scrollTop = previousScrollTop;
  }
}

async function applyAutoChunk() {
  let text = promptInput.value.trim();
  let usedAttachmentId = null;

  if (!text && pendingAttachments.length > 0) {
    const mdAttachment = pendingAttachments.find(a => a.name.endsWith('.md') || a.name.endsWith('.txt'));
    if (mdAttachment && mdAttachment.data) {
      try {
        const response = await fetch(mdAttachment.data);
        text = await response.text();
        usedAttachmentId = mdAttachment.id;
      } catch(e) {
        console.error("Failed to read attached file", e);
      }
    }
  }

  if (!text) {
    alert("Please paste your markdown text or attach a .md file first.");
    return;
  }

  const chunkSizeSelect = document.getElementById('cut-chunk-size');
  const chunkSize = parseInt(chunkSizeSelect.value, 10) || 20;

  // Find the first occurrence of 📌 Cut (with or without markdown bold **)
  const firstCutIndex = text.search(/📌\s*\*{0,2}\s*Cut/i);
  if (firstCutIndex === -1) {
    alert("No '📌 Cut' markers found in the text. Make sure your text contains '📌 Cut' or '📌 **Cut**'.");
    return;
  }

  const prefix = text.substring(0, firstCutIndex).trim();
  const cutsText = text.substring(firstCutIndex);

  // Split into individual cuts using positive lookahead so delimiter isn't lost
  const cutChunks = cutsText.split(/(?=📌\s*\*{0,2}\s*Cut\s*\d+)/i).filter(c => c.trim() !== '');

  if (cutChunks.length === 0) {
    alert("Could not parse cuts successfully.");
    return;
  }

  // Remove the consumed file from attachments so it isn't uploaded redundantly
  if (usedAttachmentId) {
    pendingAttachments = pendingAttachments.filter(a => a.id !== usedAttachmentId);
  }

  const newItems = [];
  for (let i = 0; i < cutChunks.length; i += chunkSize) {
    const chunkCuts = cutChunks.slice(i, i + chunkSize);
    let msg = chunkCuts.join('\n').trim();
    if (i === 0 && prefix) {
      msg = prefix + '\n\n' + msg;
    }

    if (i === 0 && pendingAttachments.length > 0) {
      newItems.push({
        id: 'prompt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
        text: msg,
        attachments: [...pendingAttachments]
      });
    } else {
      newItems.push(msg);
    }
  }

  // ponytail: replace in place when editing so Apply can't duplicate + leave stale edit mode
  const editingIndEl = document.getElementById('editing-indicator');
  const resetEditUI = () => {
    editingIndex = null;
    btnInclude.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <line x1="5" y1="12" x2="19" y2="12"></line>
      </svg>
      Include
    `;
    if (editingIndEl) editingIndEl.style.display = 'none';
  };

  if (editingIndex !== null && editingIndex < currentQueue.length) {
    const at = editingIndex;
    currentQueue.splice(at, 1, ...newItems);
    if (cursor > at) cursor += newItems.length - 1;
    resetEditUI();
    promptInput.value = '';
    pendingAttachments = [];
    renderPendingAttachments();
    addLogEntry('activity', `Updated prompt #${at + 1} into ${newItems.length} chunked messages.`);
  } else {
    currentQueue.push(...newItems);
    resetEditUI();
    promptInput.value = '';
    pendingAttachments = [];
    renderPendingAttachments();
  }

  await saveQueueToStorage();
  renderQueue();
  sendToActiveTab({ type: "updateQueue", queue: currentQueue });
  sendToActiveTab({ type: "setCursor", cursor: cursor });
}

async function includePrompt() {
  const text = promptInput.value.trim();
  if (!text && pendingAttachments.length === 0) return;

  const editingIndEl = document.getElementById('editing-indicator');
  const batchSel = document.getElementById('media-batch-size');
  const batchSize = parseInt(batchSel?.value, 10) || 0;

  // Editing existing queue item -> keep original single-item behavior
  if (editingIndex !== null && editingIndex < currentQueue.length) {
    const newItem = (pendingAttachments.length > 0)
      ? { id: 'prompt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5), text: text, attachments: [...pendingAttachments] }
      : text;
    const at = editingIndex;
    currentQueue[at] = newItem;
    editingIndex = null;
    btnInclude.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <line x1="5" y1="12" x2="19" y2="12"></line>
      </svg>
      Include
    `;
    if (editingIndEl) editingIndEl.style.display = 'none';
    promptInput.value = '';
    pendingAttachments = [];
    renderPendingAttachments();
    addLogEntry('activity', `Updated prompt #${at + 1} in queue.`);
    await saveQueueToStorage();
    renderQueue();
    sendToActiveTab({ type: "updateQueue", queue: currentQueue });
    return;
  }

  // If specific media pre-selected via picker/drop -> original single-item path (ignore batch)
  if (pendingAttachments.length > 0) {
    const newItem = { id: 'prompt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5), text: text, attachments: [...pendingAttachments] };
    currentQueue.push(newItem);
    promptInput.value = '';
    pendingAttachments = [];
    renderPendingAttachments();
    addLogEntry('activity', `Added prompt #${currentQueue.length} to queue.`);
    await saveQueueToStorage();
    renderQueue();
    sendToActiveTab({ type: "updateQueue", queue: currentQueue });
    return;
  }

  // Batch ENTIRE Library: N images per queued message with same prompt text
  if (text && batchSize > 0) {
    try {
      const allItems = await dbGetAllMedia();
      if (allItems && allItems.length > 0) {
        // A-Z natural: 0-9 then a-z
        allItems.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' }));
        const total = allItems.length;
        const chunks = Math.ceil(total / batchSize);
        currentQueue = [];
        for (let i = 0; i < total; i += batchSize) {
          const slice = allItems.slice(i, i + batchSize);
          const attachments = slice.map(m => ({ id: m.id, name: m.name, type: m.type, size: m.size, data: m.data }));
          currentQueue.push({ id: 'prompt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5) + '_' + i, text: text, attachments });
        }
        promptInput.value = '';
        pendingAttachments = [];
        renderPendingAttachments();
        addLogEntry('activity', `Batched ${total} Library images into ${chunks} queue items (${batchSize}/msg) with prompt "${text.slice(0, 40)}".`);
        await saveQueueToStorage();
        renderQueue();
        sendToActiveTab({ type: "updateQueue", queue: currentQueue });
        return;
      }
    } catch (e) {
      console.error('Batch include failed:', e);
    }
  }

  // Fallback: single text prompt (Off or empty Library)
  currentQueue.push(text);
  promptInput.value = '';
  pendingAttachments = [];
  renderPendingAttachments();
  addLogEntry('activity', `Added prompt #${currentQueue.length} to queue.`);
  await saveQueueToStorage();
  renderQueue();
  sendToActiveTab({ type: "updateQueue", queue: currentQueue });
}

async function removePrompt(index) {
  currentQueue.splice(index, 1);

  if (editingIndex === index) {
    editingIndex = null;
    promptInput.value = '';
    pendingAttachments = [];
    renderPendingAttachments();
    const editingIndEl = document.getElementById('editing-indicator');
    if (editingIndEl) editingIndEl.style.display = 'none';
    btnInclude.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <line x1="5" y1="12" x2="19" y2="12"></line>
      </svg>
      Include
    `;
  } else if (editingIndex > index) {
    editingIndex -= 1;
  }

  if (cursor >= currentQueue.length && currentQueue.length > 0) {
    cursor = currentQueue.length - 1;
  }

  await saveQueueToStorage();
  renderQueue();
  addLogEntry('activity', `Removed prompt #${index + 1} from queue.`);
  sendToActiveTab({ type: "updateQueue", queue: currentQueue });
}

async function setCursorIndex(index) {
  cursor = index;
  await saveQueueToStorage();
  renderQueue();
  sendToActiveTab({ type: "setCursor", cursor: cursor });
}

async function clearAllQueue() {
  if (!confirm("Are you sure you want to clear the prompt list?")) return;
  currentQueue = [];
  cursor = 0;
  isRunning = false;

  await saveQueueToStorage();
  renderQueue();
  addLogEntry('activity', 'Cleared prompt queue.');
  sendToActiveTab({ type: "stop" });
}

function exportQueue() {
  const data = JSON.stringify({ queue: currentQueue, cursor: cursor }, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = `omniai_queue_export_${Date.now()}.json`;
  a.click();
}

function importQueue() {
  const file = importInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!data.queue || !Array.isArray(data.queue)) {
        alert("Invalid export file: missing 'queue' array.");
        return;
      }
      currentQueue = data.queue;
      cursor = typeof data.cursor === 'number' ? data.cursor : 0;
      await saveQueueToStorage();
      renderQueue();
      sendToActiveTab({ type: "updateQueue", queue: currentQueue });
      sendToActiveTab({ type: "setCursor", cursor });
      alert(`Imported ${currentQueue.length} prompts (cursor at ${cursor + 1}).`);
    } catch(err) {
      alert("Failed to parse file. Make sure it's a valid JSON export.");
    }
  };
  reader.readAsText(file);
  importInput.value = '';
}

async function queryChatId() {
  try {
    await queryActiveTab();
    if (!activeTabId) return;
    const tab = await chrome.tabs.get(activeTabId);
    if (tab && tab.url) {
      const url = new URL(tab.url);
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length === 0) {
        chatId = `default_${activeTabId}`;
        return;
      }
      const reserved = new Set([
        'new', 'chat', 'chats', 'c', 'p', 's', 'g', 'app', 'gem',
        'project', 'projects', 'coder', 'community', 'library', 'search',
        'canvas', 'explore', 'admin', 'settings', 'auth', 'login'
      ]);

      let foundId = null;
      for (let i = segments.length - 1; i >= 0; i--) {
        const seg = segments[i].trim();
        if (seg && !reserved.has(seg.toLowerCase())) {
          const prev = (i > 0 ? segments[i - 1] : '').toLowerCase();
          if (prev === 'p' || prev === 'project') {
            foundId = `p_${seg}`;
          } else {
            foundId = seg;
          }
          break;
        }
      }
      chatId = foundId || `default_${activeTabId}`;
    } else {
      chatId = null;
    }
  } catch(e) {
    chatId = null;
  }
}

async function globalQueueClean() {
  if (!confirm("Clear ALL saved queues across all chats? This cannot be undone.")) return;

  const allLocal = await chrome.storage.local.get(null);
  const keysToRemove = Object.keys(allLocal).filter(k => k.startsWith("promptQueue_") || k.startsWith("queueCursor_"));

  if (keysToRemove.length > 0) {
    await chrome.storage.local.remove(keysToRemove);
  }

  currentQueue = [];
  cursor = 0;
  isRunning = false;
  await saveQueueToStorage();
  renderQueue();
  sendToActiveTab({ type: "stop" });

  const btn = document.getElementById('btn-global-queue-clean');
  const originalText = btn.textContent;
  btn.textContent = "Cleared";
  btn.classList.add("cleared");

  setTimeout(() => {
    btn.textContent = originalText;
    btn.classList.remove("cleared");
  }, 2000);
}

async function loadSettings() {
  const settings = await chrome.storage.sync.get({
    qwenCounterEnabled: true,
    draftSaverEnabled: true,
    draftIgnoredKeywords: "Ready?, veo, ok, hi, hello",
    qwenThemeEnabled: true,
    scrollBottomEnabled: true,
    qwenTabTitleEnabled: true,
    claudeEnterDisable: true,
    qwenCustomColors: [
      { from: '#0a28f0', to: '#5048c6' },
      { from: '#0025e6', to: '#3e37ad' }
    ]
  });

  settingQwenCounter.checked = settings.qwenCounterEnabled;
  settingDraftSaver.checked = settings.draftSaverEnabled;
  if (settingDraftIgnoredKeywords) {
    settingDraftIgnoredKeywords.value = settings.draftIgnoredKeywords || "Ready?, veo, ok, hi, hello";
  }
  settingQwenTheme.checked = settings.qwenThemeEnabled;
  settingScrollBottom.checked = settings.scrollBottomEnabled;
  if (settingQwenTabTitle) settingQwenTabTitle.checked = settings.qwenTabTitleEnabled !== false;
  if (settingCtrlEnterSend) settingCtrlEnterSend.checked = settings.claudeEnterDisable;

  if (activeTabId) {
    const local = await chrome.storage.local.get(`autoSend_${activeTabId}`);
    settingQwenAutoSend.checked = local[`autoSend_${activeTabId}`] === true;
  } else {
    settingQwenAutoSend.checked = false;
  }

  themeColorPanel.style.display = settings.qwenThemeEnabled ? 'block' : 'none';
  renderCustomColors(settings.qwenCustomColors);

  if (settingYtShortcuts) {
    const { ytShortcutsEnabled, seekVolumeSites } = await chrome.storage.sync.get({
      ytShortcutsEnabled: true,
      seekVolumeSites: DEFAULT_SEEK_VOLUME_SITES
    });
    settingYtShortcuts.checked = ytShortcutsEnabled;
    renderSeekVolumeSites(seekVolumeSites || DEFAULT_SEEK_VOLUME_SITES);
  }
  if (settingScrollZoom) {
    const { scrollZoomEnabled } = await chrome.storage.sync.get({ scrollZoomEnabled: true });
    settingScrollZoom.checked = scrollZoomEnabled;
  }
  if (settingScrollZoomSpeed) {
    const { scrollZoomSpeed } = await chrome.storage.sync.get({ scrollZoomSpeed: 0.15 });
    const val = Math.round(scrollZoomSpeed * 100);
    settingScrollZoomSpeed.value = val;
    if (zoomSpeedVal) zoomSpeedVal.textContent = val;
  }
  if (settingFishAudio) {
    const { fishAudioEnabled } = await chrome.storage.sync.get({ fishAudioEnabled: true });
    settingFishAudio.checked = fishAudioEnabled;
  }
  if (settingHotkeyDuplicate) {
    const { hotkeyDuplicateEnabled } = await chrome.storage.sync.get({ hotkeyDuplicateEnabled: true });
    settingHotkeyDuplicate.checked = hotkeyDuplicateEnabled !== false;
  }
  if (settingAutoFetchUniversal) {
    const { autoFetchUniversal } = await chrome.storage.sync.get({ autoFetchUniversal: true });
    settingAutoFetchUniversal.checked = autoFetchUniversal !== false;
    updateUniversalSyncStatus(settingAutoFetchUniversal.checked ? 'Auto-fetch Active' : 'Auto-fetch Disabled');
  }

  const lazySync = await chrome.storage.sync.get({
    copyCount: '6',
    copyDirection: 'bottom',
    copySkip: false,
    copyTrim: false,
    copyGaps: true,
    copyIncludeUser: false,
    copyAutoDownload: false
  });
  if (copyCount) copyCount.value = lazySync.copyCount;
  if (queueCopyCount) queueCopyCount.value = lazySync.copyCount;
  if (copyDirection) copyDirection.value = lazySync.copyDirection;
  if (queueCopyDirection) queueCopyDirection.value = lazySync.copyDirection;
  if (copySkip) copySkip.checked = lazySync.copySkip;
  if (copyTrim) copyTrim.checked = lazySync.copyTrim;
  if (copyGaps) copyGaps.checked = lazySync.copyGaps;
  if (copyIncludeUser) copyIncludeUser.checked = lazySync.copyIncludeUser;
  if (copyAutoDownload) copyAutoDownload.checked = lazySync.copyAutoDownload;
  updateCopyCountDisabledState();
}

function updateCopyCountDisabledState() {
  const isAll = (copyDirection && copyDirection.value === 'all') || (queueCopyDirection && queueCopyDirection.value === 'all');
  if (copyCount) {
    copyCount.disabled = isAll;
    copyCount.style.opacity = isAll ? '0.4' : '1';
  }
  if (queueCopyCount) {
    queueCopyCount.disabled = isAll;
    queueCopyCount.style.opacity = isAll ? '0.4' : '1';
  }
}

async function saveLazyCopySettings() {
  const countVal = (copyCount && copyCount.value) || (queueCopyCount && queueCopyCount.value) || '6';
  const dirVal = (copyDirection && copyDirection.value) || (queueCopyDirection && queueCopyDirection.value) || 'bottom';
  await chrome.storage.sync.set({
    copyCount: countVal,
    copyDirection: dirVal,
    copySkip: copySkip ? copySkip.checked : false,
    copyTrim: copyTrim ? copyTrim.checked : false,
    copyGaps: copyGaps ? copyGaps.checked : true,
    copyIncludeUser: copyIncludeUser ? copyIncludeUser.checked : false,
    copyAutoDownload: copyAutoDownload ? copyAutoDownload.checked : false
  });
  autoSaveUniversalSettings();
}

function renderCustomColors(mappings) {
  customColorList.innerHTML = '';
  if (!mappings || mappings.length === 0) {
    mappings = [{ from: '', to: '' }];
  }
  mappings.forEach(mapping => {
    addCustomColorRow(mapping.from || '', mapping.to || '');
  });
}

function addCustomColorRow(fromVal = '', toVal = '') {
  const row = document.createElement('div');
  row.className = 'color-row';

  const fromInput = document.createElement('input');
  fromInput.type = 'text';
  fromInput.placeholder = '#0a28f0';
  fromInput.value = fromVal;
  fromInput.className = 'color-from';

  const arrow = document.createElement('span');
  arrow.className = 'color-arrow';
  arrow.textContent = '→';

  const toInput = document.createElement('input');
  toInput.type = 'text';
  toInput.placeholder = '#5048c6';
  toInput.value = toVal;
  toInput.className = 'color-to';

  const btnRemove = document.createElement('button');
  btnRemove.type = 'button';
  btnRemove.className = 'btn-remove-color';
  btnRemove.innerHTML = '×';
  btnRemove.title = 'Remove rule';
  btnRemove.addEventListener('click', () => {
    row.remove();
    saveCustomColors();
  });

  fromInput.addEventListener('change', saveCustomColors);
  toInput.addEventListener('change', saveCustomColors);

  row.appendChild(fromInput);
  row.appendChild(arrow);
  row.appendChild(toInput);
  row.appendChild(btnRemove);

  customColorList.appendChild(row);
}

async function saveCustomColors() {
  const rows = customColorList.querySelectorAll('.color-row');
  const mappings = [];
  rows.forEach(row => {
    const fromVal = row.querySelector('.color-from').value.trim();
    const toVal = row.querySelector('.color-to').value.trim();
    if (fromVal || toVal) {
      mappings.push({ from: fromVal, to: toVal });
    }
  });

  await chrome.storage.sync.set({ qwenCustomColors: mappings });
  saveSettings();
}

function syncEnterToggles() {
  const val = settingCtrlEnterSend ? settingCtrlEnterSend.checked : false;
  if (settingCtrlEnterSend) settingCtrlEnterSend.checked = val;
  saveSettings();
}

async function saveSettings() {
  const qwenCounterEnabled = settingQwenCounter.checked;
  const draftSaverEnabled = settingDraftSaver.checked;
  const draftIgnoredKeywords = settingDraftIgnoredKeywords ? settingDraftIgnoredKeywords.value : "Ready?, veo, ok, hi, hello";
  const qwenThemeEnabled = settingQwenTheme.checked;
  const scrollBottomEnabled = settingScrollBottom.checked;
  const qwenTabTitleEnabled = settingQwenTabTitle ? settingQwenTabTitle.checked : true;
  const qwenAutoSendEnabled = settingQwenAutoSend.checked;
  const claudeEnterDisable = settingCtrlEnterSend ? settingCtrlEnterSend.checked : false;

  await chrome.storage.sync.set({
    qwenCounterEnabled,
    draftSaverEnabled,
    draftIgnoredKeywords,
    qwenThemeEnabled,
    scrollBottomEnabled,
    qwenTabTitleEnabled,
    claudeEnterDisable
  });

  if (settingHotkeyDuplicate) {
    await chrome.storage.sync.set({ hotkeyDuplicateEnabled: settingHotkeyDuplicate.checked });
  }

  if (activeTabId) {
    await chrome.storage.local.set({
      [`autoSend_${activeTabId}`]: qwenAutoSendEnabled
    });
  }

  sendToActiveTab({
    type: "applySettings",
    qwenCounterEnabled,
    draftSaverEnabled,
    draftIgnoredKeywords,
    qwenThemeEnabled,
    scrollBottomEnabled,
    qwenAutoSendEnabled,
    claudeEnterDisable
  });

  autoSaveUniversalSettings();
  addLogEntry('activity', `Updated settings (Auto-Send: ${qwenAutoSendEnabled ? 'ON' : 'OFF'}, Counter: ${qwenCounterEnabled ? 'ON' : 'OFF'}, Theme: ${qwenThemeEnabled ? 'ON' : 'OFF'}).`);
}

async function wipeAllStoredDrafts() {
  if (!confirm("Wipe all saved conversation drafts from memory? This cannot be undone.")) return;

  const allLocal = await chrome.storage.local.get(null);
  const keysToRemove = Object.keys(allLocal).filter(k => k.startsWith("qwenDraft_") || k.startsWith("deepseekDraft_") || k.startsWith("claudeDraft_") || k.startsWith("geminiDraft_") || k.startsWith("chatgptDraft_"));

  if (keysToRemove.length > 0) {
    await chrome.storage.local.remove(keysToRemove);
  }

  const originalText = btnWipeData.textContent;
  btnWipeData.textContent = "Cleared";
  btnWipeData.classList.add("cleared");

  setTimeout(() => {
    btnWipeData.textContent = originalText;
    btnWipeData.classList.remove("cleared");
  }, 2000);
}

async function executeCleanAll() {
  if (!confirm("Clean ALL Drafts, Prompt Queues, and Media Library? This action cannot be undone.")) return;

  try {
    // 1. Wipe Drafts from storage
    const allLocal = await chrome.storage.local.get(null);
    const draftKeys = Object.keys(allLocal).filter(k => /^(qwen|deepseek|claude|chatgpt|gemini)Draft_/.test(k));
    if (draftKeys.length > 0) {
      await chrome.storage.local.remove(draftKeys);
    }
    if (typeof loadDrafts === 'function' && fleam?.activeMore === 'drafts') {
      loadDrafts();
    }

    // 2. Wipe Prompt Queues across all chats
    const queueKeys = Object.keys(allLocal).filter(k => k.startsWith("promptQueue_") || k.startsWith("queueCursor_"));
    if (queueKeys.length > 0) {
      await chrome.storage.local.remove(queueKeys);
    }
    currentQueue = [];
    cursor = 0;
    isRunning = false;
    await saveQueueToStorage();
    renderQueue();
    sendToActiveTab({ type: "stop" });

    // 3. Wipe Media Library (IndexedDB)
    await dbClearAllMedia();
    await loadLibraryUI();

    // 4. Activity Log Entry
    addLogEntry('activity', 'Clean All executed: Cleared all Drafts, Queues, and Media Library.');

    // 5. Visual button feedback
    const btn = document.getElementById('header-clean-all-btn');
    if (btn) {
      const origColor = btn.style.color;
      btn.style.color = '#52c41a';
      setTimeout(() => {
        btn.style.color = origColor;
      }, 1500);
    }
  } catch (err) {
    console.error("Clean All Error:", err);
    addLogEntry('error', `Clean All failed: ${err.message || err}`);
  }
}

async function getInstantVpnTargetIds() {
  const { instantVpnExtIds = [], extRules = [], deactivatedExtIds = [] } = await chrome.storage.local.get(['instantVpnExtIds', 'extRules', 'deactivatedExtIds']);
  if (Array.isArray(instantVpnExtIds) && instantVpnExtIds.length > 0) {
    return new Set(instantVpnExtIds);
  }
  const targetIds = new Set(deactivatedExtIds);
  (extRules || []).forEach(r => (r.extensionIds || []).forEach(id => targetIds.add(id)));
  return targetIds;
}

// ===== AUTO CLICK MASTER GATE =====
// One flag, checked by the rules engine on every pass. Turning it off must
// never touch `autoClickRules`: every rule keeps its own switch, its URL and
// its delay exactly as configured, and comes back armed when the gate is on.
function updateHeaderAutoClickButton() {
  const btn = document.getElementById('header-autoclick-btn');
  if (!btn) return;
  const on = fleam.autoClickEnabled !== false;
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.style.color = on ? '#52c41a' : '#ff4d4f';
  btn.style.borderColor = on ? 'rgba(82,196,26,0.45)' : 'rgba(255,77,79,0.45)';
  btn.style.background = on ? 'rgba(82,196,26,0.12)' : 'rgba(255,77,79,0.12)';
  btn.title = on
    ? 'Auto Click: ON — click to stop every click rule (your rules and their switches are kept)'
    : 'Auto Click: OFF — nothing is clicked automatically. Click to turn it back on';
}

async function setAutoClickMaster(enabled, { log = true } = {}) {
  const next = enabled !== false;
  if (next === (fleam.autoClickEnabled !== false)) {
    // Still normalise the UI: the panel switch and the header can drift apart
    // if a settings file was applied while this panel was open.
    updateHeaderAutoClickButton();
    if (masterClick) masterClick.checked = next;
    return;
  }
  fleam.autoClickEnabled = next;
  if (masterClick) masterClick.checked = next;
  updateHeaderAutoClickButton();
  if (log) {
    addLogEntry('activity', next
      ? 'Auto Click ON — every rule is armed again (rule switches were never changed).'
      : 'Auto Click OFF — no rule clicks. Every rule switch is left exactly as it was.');
  }
  await save('autoClickEnabled', next);
  // Storage alone is enough for the content scripts (they listen), but the
  // background also re-runs its load watchdog from this message.
  await msgBg('notifyContent');
  autoSaveUniversalSettings();
}

async function updateHeaderVpnButtonState() {
  const btn = document.getElementById('header-vpn-toggle-btn');
  const countBadge = document.getElementById('instant-vpn-count');
  if (!btn) return;
  try {
    const targetIds = await getInstantVpnTargetIds();

    if (countBadge) {
      countBadge.textContent = `${targetIds.size} Target${targetIds.size === 1 ? '' : 's'}`;
    }

    if (targetIds.size === 0) {
      btn.style.color = 'var(--text-secondary)';
      btn.title = "Toggle VPN Extensions (No extensions configured)";
      return;
    }

    let anyEnabled = false;
    for (const id of targetIds) {
      try {
        const ext = await chrome.management.get(id);
        if (ext && ext.enabled) {
          anyEnabled = true;
          break;
        }
      } catch (e) {}
    }

    if (anyEnabled) {
      btn.style.color = '#52c41a'; // Green: VPN extensions active
      btn.title = "VPN Extensions: ON (Click to turn OFF instantly)";
    } else {
      btn.style.color = '#ff4d4f'; // Red/orange: VPN extensions inactive
      btn.title = "VPN Extensions: OFF (Click to turn ON instantly)";
    }
  } catch (e) {}
}

async function toggleVpnExtensionsInstant() {
  try {
    // The background owns deactivatedExtIds. Do the whole toggle there so its
    // lock also covers the rule engine's tab events; a panel-side whole-array
    // write used to erase claims made a moment earlier.
    const res = await chrome.runtime.sendMessage({ type: 'instantVpnToggle' });
    if (!res || !res.ok) {
      addLogEntry('error', `Instant Toggle failed: ${(res && res.error) || 'no response from background'}.`);
      return;
    }
    const held = res.owned && res.owned.length ? ` ${res.owned.length} held for restore.` : '';
    if (res.turnedOff > 0) {
      addLogEntry('activity', `Instant Toggle: Turned OFF ${res.turnedOff} VPN extension(s).${held}`);
    } else if (res.turnedOn > 0) {
      addLogEntry('activity', `Instant Toggle: Turned ON ${res.turnedOn} VPN extension(s).${held}`);
    } else {
      addLogEntry('activity', `Instant Toggle: nothing changed.${held}`);
    }
    await loadInstalledHelper();
    await updateHeaderVpnButtonState();
  } catch (err) {
    console.error("Instant VPN toggle error:", err);
    addLogEntry('error', `Instant Toggle failed: ${err.message || err}`);
  }
}

async function queryActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0]) {
      activeTabId = tabs[0].id;
    }
  } catch (err) {}
}

let pinnedQueueTabId = null;

async function sendToActiveTab(msg, usePinned = false) {
  let targetId = (usePinned && pinnedQueueTabId) ? pinnedQueueTabId : activeTabId;
  if (!targetId) {
    await queryActiveTab();
    targetId = (usePinned && pinnedQueueTabId) ? pinnedQueueTabId : activeTabId;
  }
  if (!targetId) return null;

  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(targetId, msg, response => {
        if (chrome.runtime.lastError) {
          resolve(null);
        } else {
          resolve(response);
        }
      });
    } catch (e) {
      resolve(null);
    }
  });
}

async function pollTabStatus() {
  const prevTabId = activeTabId;
  await queryActiveTab();
  const prevChatId = chatId;
  await queryChatId();

  // Handle Tab Switch vs URL Redirect
  if (prevTabId !== null && activeTabId !== prevTabId) {
    if (pinnedQueueTabId && isRunning) {
      // Queue is actively running on a pinned tab — DON'T kill it!
      // The content script is autonomously running on that tab.
      // Just keep polling the pinned tab for status updates.
    } else {
      // Not running — safe to switch context fully
      if (prevChatId) {
        await saveQueueToSpecificId(prevChatId, currentQueue, cursor);
      }
      
      // Load the new tab's queue (queryChatId already updated `chatId` to the new tab's URL)
      if (chatId) {
        await loadQueueFromStorage();
      } else {
        currentQueue = [];
        cursor = 0;
        renderQueue();
      }
    }
  }
  else if (chatId && chatId !== prevChatId) {
    // Same tab, but URL changed (e.g. redirect to /c/123 after AI responds, or branching to new chat)
    if (!isRunning) {
      await loadQueueFromStorage();
    } else if (prevChatId !== null) {
      if (prevChatId.startsWith('default')) {
        // It was a new blank chat that finally got a real ID. Migrate the queue!
        await saveQueueToStorage();
      } else {
        // The user navigated or branched from an established chat to another chat!
        // We must save the old context, stop the runner, and load the new context.
        await saveQueueToSpecificId(prevChatId, currentQueue, cursor);
        await loadQueueFromStorage();
        isRunning = false;
        pinnedQueueTabId = null;
      }
    }
  }

  // Poll runner status from pinned queue tab if running, else active tab
  const res = await sendToActiveTab({ type: "getStatus" }, true);
  if (res && res.ok) {
    // If execution is running on pinned tab, update running status and cursor
    if (res.running) {
      isRunning = true;
      if (res.cursor !== undefined) cursor = res.cursor;
      
      // Absolute source of truth: sync the UI queue to what the background is actually running
      // BUT only if the content script has a non-empty queue — after extension refresh,
      // the content script reloads with an empty queue and must NOT overwrite stored data.
      if (res.queue && Array.isArray(res.queue) && res.queue.length > 0) {
        if (currentQueue.length !== res.queue.length || JSON.stringify(currentQueue) !== JSON.stringify(res.queue)) {
          currentQueue = res.queue;
          saveQueueToStorage(); // Ensure storage stays perfectly in sync
        }
      }
    } else if (pinnedQueueTabId) {
      // Runner stopped on pinned tab
      isRunning = false;
      pinnedQueueTabId = null;
    } else {
      isRunning = false;
    }

    if (res.autoSendEnabled !== undefined && activeTabId) {
      settingQwenAutoSend.checked = res.autoSendEnabled;
    }

    renderQueue();

    if (isRunning) {
      statusDot.className = 'status-dot active';
      statusLabel.textContent = 'Running';
      btnStart.textContent = 'Stop Queue';
      btnStart.style.backgroundColor = 'var(--color-danger)';
    } else {
      statusDot.className = 'status-dot';
      statusLabel.textContent = 'Inactive';
      btnStart.textContent = 'Start Queue';
      btnStart.style.backgroundColor = 'var(--color-success)';
    }
  } else {
    if (!isRunning) {
      statusDot.className = 'status-dot warn';
      statusLabel.textContent = 'Disconnected';
      statusText.textContent = 'Supported on Qwen, DeepSeek, Claude';
      btnStart.textContent = 'Start Queue';
      btnStart.style.backgroundColor = 'var(--color-success)';
    }
  }
}

async function toggleQueueRunning() {
  if (currentQueue.length === 0) {
    alert("Please add some prompts to the queue first!");
    return;
  }

  if (isRunning) {
    const res = await sendToActiveTab({ type: "stop" }, true);
    isRunning = false;
    pinnedQueueTabId = null;
    renderQueue();
  } else {
    await queryActiveTab();
    if (!activeTabId) {
      alert("No active tab found.");
      return;
    }
    pinnedQueueTabId = activeTabId; // Pin target tab for queue execution

    const quietVal = parseFloat(quietTimeInput.value);
    const gapVal = parseFloat(gapTimeInput.value);
    const quietTime = isNaN(quietVal) ? 1 : quietVal;
    const gapTime = isNaN(gapVal) ? 1 : gapVal;

    const cdVal = parseFloat(errorCooldownInput ? errorCooldownInput.value : '');
    const errorCooldownSec = isNaN(cdVal) || cdVal <= 0 ? 15 : cdVal;
    const rtVal = parseInt(errorRetriesInput ? errorRetriesInput.value : '', 10);
    const errorMaxRetries = isNaN(rtVal) || rtVal < 1 ? 3 : rtVal;

    const res = await sendToActiveTab({
      type: "start",
      queue: currentQueue,
      cursor: cursor,
      quietTime,
      gapTime,
      errorCooldownSec,
      errorMaxRetries
    }, true);
    if (res) {
      isRunning = true;
      renderQueue();
    } else {
      pinnedQueueTabId = null;
      alert("Failed to start. Make sure you are on a supported chat window (Qwen, DeepSeek, or Claude) and reload the page.");
    }
  }
}

async function resetQueueCursor() {
  cursor = 0;
  await saveQueueToStorage();
  renderQueue();
  sendToActiveTab({ type: "setCursor", cursor: 0 });
}

function downloadMarkdownFile(content, filename) {
  try {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || `lazy_copy_${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch(e) {
    console.error("Failed to download markdown file:", e);
  }
}

async function triggerLazyCopy(downloadOnly = false) {
  const setStatus = (color, text) => {
    if (copyStatus) {
      copyStatus.style.color = color;
      copyStatus.textContent = text;
    }
    if (queueCopyStatus) {
      queueCopyStatus.style.color = color;
      queueCopyStatus.textContent = text;
    }
  };

  setStatus("var(--text-secondary)", "Fetching messages...");

  const count = (copyCount && copyCount.value) || (queueCopyCount && queueCopyCount.value) || '6';
  const direction = (copyDirection && copyDirection.value) || (queueCopyDirection && queueCopyDirection.value) || 'bottom';

  const options = {
    skipFirstTwo: copySkip ? copySkip.checked : false,
    trimChapter: copyTrim ? copyTrim.checked : false,
    twoGaps: copyGaps ? copyGaps.checked : true,
    includeUserMessages: copyIncludeUser ? copyIncludeUser.checked : false,
    count: count,
    direction: direction
  };

  const res = await sendToActiveTab({ type: "lazyCopy", options });
  if (res && res.ok && res.replyCount > 0) {
    if (res.text) {
      try {
        await navigator.clipboard.writeText(res.text);
      } catch(e) {
        try {
          const ta = document.createElement('textarea');
          ta.value = res.text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          document.execCommand('copy');
          ta.remove();
        } catch(err) {
          console.error("Sidepanel clipboard copy error:", err);
        }
      }
    }

    const shouldDownload = downloadOnly || (copyAutoDownload && copyAutoDownload.checked);
    if (shouldDownload && res.text) {
      const sanitizedTitle = (res.title || 'chat_export')
        .replace(/[<>:"/\\|?*\x00-\x1F$]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .slice(0, 60);
      const scopeWord = (direction === 'all') ? 'all' : `last_${res.replyCount}`;
      const filename = `${sanitizedTitle}_${scopeWord}_responses.md`;
      downloadMarkdownFile(res.text, filename);
    }

    const downloadNotice = shouldDownload ? " & downloaded .md file" : "";
    setStatus("var(--color-success)", `Copied ${res.replyCount} replies${downloadNotice} successfully! (Trimmed: ${res.trimmedCount}, Skipped thoughts: ${res.reasoningRemovedCount || 0})`);
    setTimeout(() => {
      setStatus("var(--text-secondary)", "");
    }, 5000);
  } else {
    setStatus("var(--color-danger)", res?.error || "Failed to copy. Navigate to a supported chat tab first.");
  }
}

chrome.runtime.onMessage.addListener(async (msg) => {
  if (msg && msg.type === "activeTabChanged") {
    activeTabId = msg.tabId;
    await loadQueueFromStorage();
    await loadSettings();
    pollTabStatus();
  }
  if (msg && msg.type === "UNIVERSAL_SETTINGS_SYNCED") {
    const data = await chrome.storage.local.get([
      'redirectEnabled', 'autoClickEnabled', 'autoRefreshCrash', 'redirectRules', 'autoClickRules',
      'extEnabled', 'extRules'
    ]);
    Object.assign(fleam, data);
    await loadSettings();
    applyFlowMateState();
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && activeTabId) {
    const key = `autoSend_${activeTabId}`;
    if (changes[key]) {
      settingQwenAutoSend.checked = changes[key].newValue === true;
    }
  }
});

const modalOverlay = document.getElementById('export-modal');
const modalClose = document.getElementById('export-modal-close');
const modalCancel = document.getElementById('export-modal-cancel');
const modalConfirm = document.getElementById('export-modal-confirm');
const selectAllToggle = document.getElementById('export-select-all');
const exportToggles = document.querySelectorAll('.export-toggle');

modalClose.addEventListener('click', closeExportModal);
modalCancel.addEventListener('click', closeExportModal);
modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) closeExportModal();
});

selectAllToggle.addEventListener('change', () => {
  exportToggles.forEach(t => t.checked = selectAllToggle.checked);
});

exportToggles.forEach(t => {
  t.addEventListener('change', () => {
    selectAllToggle.checked = [...exportToggles].every(t => t.checked);
  });
});

function closeExportModal() {
  modalOverlay.classList.remove('open');
}

// ===== Add Extensions Modal =====
const addExtModal = document.getElementById('add-ext-modal');
const addExtClose = document.getElementById('add-ext-modal-close');
const addExtCancel = document.getElementById('add-ext-modal-cancel');
const addExtConfirm = document.getElementById('add-ext-modal-confirm');
const addExtSearch = document.getElementById('add-ext-search');
const addExtList = document.getElementById('add-ext-list');

addExtClose.addEventListener('click', closeAddExtModal);
addExtCancel.addEventListener('click', closeAddExtModal);
addExtModal.addEventListener('click', (e) => {
  if (e.target === addExtModal) closeAddExtModal();
});

if (addExtSearch) {
  addExtSearch.addEventListener('input', () => {
    renderAddExtList(addExtSearch.value);
  });
}

addExtConfirm.addEventListener('click', () => {
  if (addExtTargetRi === null) return;
  const rule = fleam.extRules[addExtTargetRi];
  if (!rule) return;
  const checked = addExtList.querySelectorAll('.chk-add-ext:checked');
  let changed = false;
  checked.forEach(cb => {
    const id = cb.value;
    if (!rule.extensionIds.includes(id)) {
      rule.extensionIds.push(id);
      changed = true;
    }
  });
  if (changed) {
    persistExtRules();
    renderExtRules();
  }
  closeAddExtModal();
});

function closeAddExtModal() {
  addExtModal.classList.remove('open');
  addExtTargetRi = null;
  if (addExtSearch) addExtSearch.value = '';
}

function openAddExtModal(ri) {
  addExtTargetRi = ri;
  renderAddExtList('');
  addExtModal.classList.add('open');
  if (addExtSearch) addExtSearch.focus();
}

function renderAddExtList(query) {
  if (!addExtList) return;
  const q = (query || '').toLowerCase().trim();
  const targetRule = addExtTargetRi !== null ? fleam.extRules[addExtTargetRi] : null;
  const existingIds = targetRule ? targetRule.extensionIds : [];
  const filtered = q
    ? installedExtensions.filter(e => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q))
    : installedExtensions;

  if (filtered.length === 0) {
    addExtList.innerHTML = '<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:12px;">No matching extensions</div>';
    return;
  }

  addExtList.innerHTML = filtered.map(item => {
    const checked = existingIds.includes(item.id);
    return `<label style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(255,255,255,0.02);border:1px solid var(--border-color);border-radius:6px;cursor:pointer;transition:background 0.15s;">
      <input type="checkbox" class="chk-add-ext" value="${esc(item.id)}" ${checked ? 'checked' : ''} style="accent-color:var(--color-primary);">
      <span style="flex:1;font-size:12px;font-weight:500;color:var(--text-main);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.name)}</span>
      <code style="font-size:10px;color:var(--text-muted);">${esc(item.id.substring(0,16))}...</code>
    </label>`;
  }).join('');
}

function openExportModal() {
  exportToggles.forEach(t => t.checked = true);
  selectAllToggle.checked = true;
  modalOverlay.classList.add('open');
}

modalConfirm.addEventListener('click', async () => {
  const selected = [...exportToggles].filter(t => t.checked).map(t => t.dataset.key);
  await doExport(selected);
  closeExportModal();
});

function getFormattedExportFilename() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `Settings-${dd}-${mm}-${yy}-${hh}-${min}.json`;
}

async function doExport(selectedKeys) {
  try {
    const local = await chrome.storage.local.get(null);
    const sync = await chrome.storage.sync.get(null);
    const filtered = {};

    for (const key of selectedKeys) {
      switch (key) {
        case 'redirect':
          if (local.redirectRules) filtered.redirectRules = local.redirectRules;
          if (local.redirectEnabled !== undefined) filtered.redirectEnabled = local.redirectEnabled;
          break;
        case 'autoclick':
          if (local.autoClickRules) filtered.autoClickRules = local.autoClickRules;
          if (local.autoClickEnabled !== undefined) filtered.autoClickEnabled = local.autoClickEnabled;
          if (local.autoRefreshCrash !== undefined) filtered.autoRefreshCrash = local.autoRefreshCrash;
          break;
        case 'extensions':
          if (local.extRules) filtered.extRules = local.extRules;
          if (local.extEnabled !== undefined) filtered.extEnabled = local.extEnabled;
          break;
        case 'queue':
          if (local.globalQueue) filtered.globalQueue = local.globalQueue;
          break;
        case 'drafts':
          Object.keys(local).forEach(k => {
            if (/Draft_/.test(k)) filtered[k] = local[k];
          });
          break;
        case 'chatsettings':
          if (sync.qwenCounterEnabled !== undefined) filtered.qwenCounterEnabled = sync.qwenCounterEnabled;
          if (sync.draftSaverEnabled !== undefined) filtered.draftSaverEnabled = sync.draftSaverEnabled;
          if (sync.draftIgnoredKeywords !== undefined) filtered.draftIgnoredKeywords = sync.draftIgnoredKeywords;
          if (sync.qwenThemeEnabled !== undefined) filtered.qwenThemeEnabled = sync.qwenThemeEnabled;
          if (sync.scrollBottomEnabled !== undefined) filtered.scrollBottomEnabled = sync.scrollBottomEnabled;
          if (sync.qwenTabTitleEnabled !== undefined) filtered.qwenTabTitleEnabled = sync.qwenTabTitleEnabled;
          if (sync.claudeEnterDisable !== undefined) filtered.claudeEnterDisable = sync.claudeEnterDisable;
          if (sync.qwenCustomColors !== undefined) filtered.qwenCustomColors = sync.qwenCustomColors;
          if (sync.fishAudioEnabled !== undefined) filtered.fishAudioEnabled = sync.fishAudioEnabled;
          if (sync.copyCount !== undefined) filtered.copyCount = sync.copyCount;
          if (sync.copyDirection !== undefined) filtered.copyDirection = sync.copyDirection;
          if (sync.copySkip !== undefined) filtered.copySkip = sync.copySkip;
          if (sync.copyTrim !== undefined) filtered.copyTrim = sync.copyTrim;
          if (sync.copyGaps !== undefined) filtered.copyGaps = sync.copyGaps;
          if (sync.copyIncludeUser !== undefined) filtered.copyIncludeUser = sync.copyIncludeUser;
          if (sync.copyAutoDownload !== undefined) filtered.copyAutoDownload = sync.copyAutoDownload;
          break;
        case 'scrollzoom':
          if (sync.scrollZoomEnabled !== undefined) filtered.scrollZoomEnabled = sync.scrollZoomEnabled;
          if (sync.scrollZoomSpeed !== undefined) filtered.scrollZoomSpeed = sync.scrollZoomSpeed;
          break;
        case 'youtube':
          if (sync.ytShortcutsEnabled !== undefined) filtered.ytShortcutsEnabled = sync.ytShortcutsEnabled;
          if (sync.seekVolumeSites !== undefined) filtered.seekVolumeSites = sync.seekVolumeSites;
          break;
        case 'universal':
          if (sync.autoFetchUniversal !== undefined) filtered.autoFetchUniversal = sync.autoFetchUniversal;
          break;
      }
    }

    const data = {
      exportedAt: new Date().toISOString(),
      version: chrome.runtime.getManifest().version,
      ...filtered
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getFormattedExportFilename();
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert('Failed to export settings: ' + err.message);
  }
}

async function exportAllSettings() {
  openExportModal();
}

async function importAllSettings(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data.local || !data.sync) {
      alert('Invalid settings file. Missing "local" or "sync" sections.');
      return;
    }
    await chrome.storage.local.clear();
    await chrome.storage.local.set(data.local);
    await chrome.storage.sync.clear();
    await chrome.storage.sync.set(data.sync);
    document.getElementById('import-all-input').value = '';
    alert('All settings imported successfully! The extension will now reload.');
    chrome.runtime.reload();
  } catch (err) {
    alert('Failed to import settings: ' + err.message);
  }
}

function esc(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ===== UNIVERSAL SETTINGS SYNC FUNCTIONS =====

function openHandleDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('OmniSettingsDB', 1);
    request.onupgradeneeded = e => {
      e.target.result.createObjectStore('handles');
    };
    request.onsuccess = e => resolve(e.target.result);
    request.onerror = e => reject(e);
  });
}

async function saveFileHandle(handle) {
  try {
    const db = await openHandleDB();
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(handle, 'universalSettingsFile');
    await tx.complete;
  } catch (e) {
    console.error('Failed to store handle in IndexedDB:', e);
  }
}

async function getFileHandle() {
  try {
    const db = await openHandleDB();
    return new Promise((resolve) => {
      const tx = db.transaction('handles', 'readonly');
      const req = tx.objectStore('handles').get('universalSettingsFile');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

async function exportSettingsData() {
  const local = await chrome.storage.local.get(null);
  const sync = await chrome.storage.sync.get(null);

  const filteredLocal = {};
  if (local.redirectRules !== undefined) filteredLocal.redirectRules = local.redirectRules;
  if (local.redirectEnabled !== undefined) filteredLocal.redirectEnabled = local.redirectEnabled;
  if (local.autoClickRules !== undefined) filteredLocal.autoClickRules = local.autoClickRules;
  if (local.autoClickEnabled !== undefined) filteredLocal.autoClickEnabled = local.autoClickEnabled;
  if (local.autoRefreshCrash !== undefined) filteredLocal.autoRefreshCrash = local.autoRefreshCrash;
  if (local.extRules !== undefined) filteredLocal.extRules = local.extRules;
  if (local.extEnabled !== undefined) filteredLocal.extEnabled = local.extEnabled;

  const filteredSync = {};
  if (sync.autoFetchUniversal !== undefined) filteredSync.autoFetchUniversal = sync.autoFetchUniversal;
  if (sync.qwenCounterEnabled !== undefined) filteredSync.qwenCounterEnabled = sync.qwenCounterEnabled;
  if (sync.draftSaverEnabled !== undefined) filteredSync.draftSaverEnabled = sync.draftSaverEnabled;
  if (sync.draftIgnoredKeywords !== undefined) filteredSync.draftIgnoredKeywords = sync.draftIgnoredKeywords;
  if (sync.qwenThemeEnabled !== undefined) filteredSync.qwenThemeEnabled = sync.qwenThemeEnabled;
  if (sync.scrollBottomEnabled !== undefined) filteredSync.scrollBottomEnabled = sync.scrollBottomEnabled;
  if (sync.qwenTabTitleEnabled !== undefined) filteredSync.qwenTabTitleEnabled = sync.qwenTabTitleEnabled;
  if (sync.claudeEnterDisable !== undefined) filteredSync.claudeEnterDisable = sync.claudeEnterDisable;
  if (sync.qwenCustomColors !== undefined) filteredSync.qwenCustomColors = sync.qwenCustomColors;
  if (sync.scrollZoomEnabled !== undefined) filteredSync.scrollZoomEnabled = sync.scrollZoomEnabled;
  if (sync.scrollZoomSpeed !== undefined) filteredSync.scrollZoomSpeed = sync.scrollZoomSpeed;
  if (sync.ytShortcutsEnabled !== undefined) filteredSync.ytShortcutsEnabled = sync.ytShortcutsEnabled;
  if (sync.seekVolumeSites !== undefined) filteredSync.seekVolumeSites = sync.seekVolumeSites;
  if (sync.fishAudioEnabled !== undefined) filteredSync.fishAudioEnabled = sync.fishAudioEnabled;
  if (sync.hotkeyDuplicateEnabled !== undefined) filteredSync.hotkeyDuplicateEnabled = sync.hotkeyDuplicateEnabled;
  if (sync.copyCount !== undefined) filteredSync.copyCount = sync.copyCount;
  if (sync.copyDirection !== undefined) filteredSync.copyDirection = sync.copyDirection;
  if (sync.copySkip !== undefined) filteredSync.copySkip = sync.copySkip;
  if (sync.copyTrim !== undefined) filteredSync.copyTrim = sync.copyTrim;
  if (sync.copyGaps !== undefined) filteredSync.copyGaps = sync.copyGaps;
  if (sync.copyIncludeUser !== undefined) filteredSync.copyIncludeUser = sync.copyIncludeUser;
  if (sync.copyAutoDownload !== undefined) filteredSync.copyAutoDownload = sync.copyAutoDownload;
  if (sync.quietTime !== undefined) filteredSync.quietTime = sync.quietTime;
  if (sync.gapTime !== undefined) filteredSync.gapTime = sync.gapTime;
  if (sync.errorCooldownSec !== undefined) filteredSync.errorCooldownSec = sync.errorCooldownSec;
  if (sync.errorMaxRetries !== undefined) filteredSync.errorMaxRetries = sync.errorMaxRetries;

  return {
    lastUpdated: Date.now(),
    version: chrome.runtime.getManifest().version,
    local: filteredLocal,
    sync: filteredSync,
    ...filteredLocal,
    ...filteredSync
  };
}

function simpleHash(str) {
  let hash = 0;
  if (!str || str.length === 0) return '0';
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return hash.toString(36);
}

const LOCAL_STORAGE_KEYS = [
  'redirectRules', 'redirectEnabled',
  'autoClickRules', 'autoClickEnabled',
  'autoRefreshCrash',
  'extRules', 'extEnabled',
  'instantVpnExtIds', 'logs',
  'globalQueue', 'tokenAnalyticsData'
];

const SYNC_STORAGE_KEYS = [
  'qwenCounterEnabled', 'draftSaverEnabled', 'draftIgnoredKeywords', 'qwenThemeEnabled',
  'scrollBottomEnabled', 'qwenTabTitleEnabled', 'claudeEnterDisable', 'qwenCustomColors',
  'scrollZoomEnabled', 'scrollZoomSpeed', 'ytShortcutsEnabled',
  'seekVolumeSites', 'fishAudioEnabled',
  'hotkeyDuplicateEnabled', 'copyCount', 'copyDirection',
  'copySkip', 'copyTrim', 'copyGaps', 'copyIncludeUser',
  'copyAutoDownload', 'quietTime', 'gapTime', 'errorCooldownSec', 'errorMaxRetries', 'autoFetchUniversal'
];

function normalizeUniversalSettings(data) {
  if (!data || typeof data !== 'object') return null;

  let local = {};
  let sync = {};

  if (data.local && typeof data.local === 'object') {
    local = { ...data.local };
    Object.keys(local).forEach(k => {
      if (/Draft_/.test(k)) delete local[k];
    });
  }
  if (data.sync && typeof data.sync === 'object') {
    sync = { ...data.sync };
  }

  for (const key of Object.keys(data)) {
    if (key === 'local' || key === 'sync' || key === 'lastUpdated' || key === 'exportedAt' || key === 'version' || /Draft_/.test(key)) {
      continue;
    }
    if (LOCAL_STORAGE_KEYS.includes(key) || key.startsWith('queue_') || key.startsWith('cursor_')) {
      if (local[key] === undefined) {
        local[key] = data[key];
      }
    } else if (SYNC_STORAGE_KEYS.includes(key)) {
      if (sync[key] === undefined) {
        sync[key] = data[key];
      }
    } else {
      if (local[key] === undefined) {
        local[key] = data[key];
      }
    }
  }

  let timestamp = data.lastUpdated;
  if (!timestamp && data.exportedAt) {
    const t = new Date(data.exportedAt).getTime();
    if (!isNaN(t)) timestamp = t;
  }
  if (!timestamp) {
    timestamp = Date.now();
  }

  return {
    version: data.version || chrome.runtime.getManifest().version,
    lastUpdated: timestamp,
    local,
    sync
  };
}

async function fetchSettingsJsonFile() {
  const filenames = ['settings.json', 'Settings.json'];
  for (const fn of filenames) {
    try {
      const url = chrome.runtime.getURL(fn);
      let res;
      try {
        res = await fetch(url, { cache: 'no-store' });
      } catch (e) {
        res = await fetch(url);
      }
      if (res && res.ok) {
        const text = await res.text();
        if (text && text.trim().length > 0) {
          const parsed = JSON.parse(text);
          return { data: parsed, rawText: text, filename: fn };
        }
      }
    } catch (err) {}
  }
  return null;
}

async function saveUniversalSettingsToDisk(manualPrompt = false) {
  try {
    const data = await exportSettingsData();
    let handle = await getFileHandle();

    if (manualPrompt || !handle) {
      if ('showSaveFilePicker' in window) {
        handle = await window.showSaveFilePicker({
          suggestedName: 'settings.json',
          types: [{
            description: 'JSON File',
            accept: { 'application/json': ['.json'] }
          }]
        });
        await saveFileHandle(handle);
      } else {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'settings.json';
        a.click();
        URL.revokeObjectURL(url);
        updateUniversalSyncStatus('Downloaded settings.json');
        return;
      }
    }

    if (handle) {
      const options = { mode: 'readwrite' };
      if ((await handle.queryPermission(options)) !== 'granted') {
        if ((await handle.requestPermission(options)) !== 'granted') {
          throw new Error('Permission denied');
        }
      }
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(data, null, 2));
      await writable.close();
      await chrome.storage.sync.set({ lastUniversalSyncTime: data.lastUpdated });
      updateUniversalSyncStatus(`Saved to settings.json (${new Date(data.lastUpdated).toLocaleTimeString()})`);
    }
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error('Error saving settings.json:', err);
      updateUniversalSyncStatus(`Save error: ${err.message}`);
    }
  }
}

async function autoSaveUniversalSettings() {
  try {
    const handle = await getFileHandle();
    if (handle) {
      const options = { mode: 'readwrite' };
      if ((await handle.queryPermission(options)) === 'granted') {
        const data = await exportSettingsData();
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify(data, null, 2));
        await writable.close();
        await chrome.storage.sync.set({ lastUniversalSyncTime: data.lastUpdated });
        updateUniversalSyncStatus(`Auto-saved (${new Date(data.lastUpdated).toLocaleTimeString()})`);
      }
    }
  } catch (e) {
    // Silent catch for auto save
  }
}

async function fetchUniversalSettings(manual = false) {
  const { autoFetchUniversal = true, lastUniversalSyncTime = 0, lastUniversalSettingsHash = '' } = await chrome.storage.sync.get(['autoFetchUniversal', 'lastUniversalSyncTime', 'lastUniversalSettingsHash']);
  
  if (!manual && !autoFetchUniversal) {
    updateUniversalSyncStatus('Auto-fetch Disabled');
    return false;
  }

  try {
    const fileResult = await fetchSettingsJsonFile();
    if (!fileResult || !fileResult.data) throw new Error('settings.json not found');

    const fileHash = simpleHash(fileResult.rawText);
    const normalized = normalizeUniversalSettings(fileResult.data);
    if (!normalized) {
      throw new Error('Invalid settings.json format');
    }

    const jsonTime = normalized.lastUpdated || 0;
    if (!manual && jsonTime <= lastUniversalSyncTime && fileHash === lastUniversalSettingsHash) {
      updateUniversalSyncStatus(`Up to date (${new Date(jsonTime || Date.now()).toLocaleTimeString()})`);
      return false;
    }

    if (normalized.local && Object.keys(normalized.local).length > 0) {
      await chrome.storage.local.set(normalized.local);
      if (normalized.local.redirectRules !== undefined) fleam.redirectRules = normalized.local.redirectRules;
      if (normalized.local.redirectEnabled !== undefined) fleam.redirectEnabled = normalized.local.redirectEnabled;
      if (normalized.local.autoClickRules !== undefined) fleam.autoClickRules = normalized.local.autoClickRules;
      if (normalized.local.autoClickEnabled !== undefined) fleam.autoClickEnabled = normalized.local.autoClickEnabled;
      if (normalized.local.autoRefreshCrash !== undefined) fleam.autoRefreshCrash = normalized.local.autoRefreshCrash;
      if (normalized.local.extRules !== undefined) fleam.extRules = normalized.local.extRules;
      if (normalized.local.extEnabled !== undefined) fleam.extEnabled = normalized.local.extEnabled;
    }

    if (normalized.sync && Object.keys(normalized.sync).length > 0) {
      const syncToSet = { ...normalized.sync };
      if (!manual) {
        delete syncToSet.autoFetchUniversal;
      }
      syncToSet.lastUniversalSyncTime = jsonTime || Date.now();
      syncToSet.lastUniversalSettingsHash = fileHash;
      await chrome.storage.sync.set(syncToSet);
    }

    await loadSettings();
    applyFlowMateState();

    updateUniversalSyncStatus(`Synced (${new Date(jsonTime || Date.now()).toLocaleTimeString()})`);
    if (manual) {
      const btn = document.getElementById('btn-fetch-universal-now');
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = 'Synced!';
        setTimeout(() => { btn.textContent = orig; }, 2000);
      }
    }
    return true;
  } catch (err) {
    updateUniversalSyncStatus(autoFetchUniversal ? `Fetch status: ${err.message}` : 'Auto-fetch Disabled');
    return false;
  }
}

function updateUniversalSyncStatus(msg) {
  const statusEl = document.getElementById('universal-sync-status');
  const badgeEl = document.getElementById('universal-sync-badge');
  const toggleEl = document.getElementById('setting-auto-fetch-universal');

  const isEnabled = toggleEl ? toggleEl.checked : true;
  if (badgeEl) {
    if (isEnabled) {
      badgeEl.textContent = 'Active';
      badgeEl.style.background = 'rgba(48, 209, 88, 0.15)';
      badgeEl.style.color = 'var(--color-success)';
    } else {
      badgeEl.textContent = 'Disabled';
      badgeEl.style.background = 'rgba(142, 142, 147, 0.15)';
      badgeEl.style.color = 'var(--text-secondary)';
    }
  }
  if (statusEl) statusEl.textContent = msg;
}

// ===== DRAG AND DROP MEDIA UPLOAD HANDLERS =====
function setupDragAndDropHandlers() {
  // 1. Media Library Tab Card Dropzone
  const libDropzone = document.getElementById('library-dropzone');
  const libOverlay = document.getElementById('library-drop-overlay');

  if (libDropzone && libOverlay) {
    let libDragCounter = 0;

    libDropzone.addEventListener('dragenter', (e) => {
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        libDragCounter++;
        libOverlay.classList.add('active');
      }
    });

    libDropzone.addEventListener('dragover', (e) => {
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    libDropzone.addEventListener('dragleave', (e) => {
      libDragCounter--;
      if (libDragCounter <= 0) {
        libDragCounter = 0;
        libOverlay.classList.remove('active');
      }
    });

    libDropzone.addEventListener('drop', async (e) => {
      e.preventDefault();
      libDragCounter = 0;
      libOverlay.classList.remove('active');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await handleFileUpload(e.dataTransfer.files);
      }
    });
  }

  // 2. Add Prompt Card Dropzone
  const promptCard = document.getElementById('prompt-card');
  const promptOverlay = document.getElementById('prompt-drop-overlay');

  if (promptCard && promptOverlay) {
    let promptDragCounter = 0;

    promptCard.addEventListener('dragenter', (e) => {
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        promptDragCounter++;
        promptOverlay.classList.add('active');
      }
    });

    promptCard.addEventListener('dragover', (e) => {
      if (e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    promptCard.addEventListener('dragleave', (e) => {
      promptDragCounter--;
      if (promptDragCounter <= 0) {
        promptDragCounter = 0;
        promptOverlay.classList.remove('active');
      }
    });

    promptCard.addEventListener('drop', async (e) => {
      e.preventDefault();
      promptDragCounter = 0;
      promptOverlay.classList.remove('active');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files);
        for (const file of files) {
          const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (ev) => resolve(ev.target.result);
            reader.readAsDataURL(file);
          });

          const mediaItem = {
            id: 'media_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            name: file.name,
            type: file.type || 'application/octet-stream',
            size: file.size,
            data: dataUrl,
            createdAt: Date.now()
          };

          await dbAddMedia(mediaItem);
          pendingAttachments.push({
            id: mediaItem.id,
            name: mediaItem.name,
            type: mediaItem.type,
            size: mediaItem.size,
            data: mediaItem.data
          });
        }

        renderPendingAttachments();
        await loadLibraryUI();
      }
    });
  }
}

// ===== LOG SYSTEM ENGINE =====
let extensionLogs = [];
let logFilterActive = 'all';
let logAutoScroll = true;
let logSearchQuery = '';

function purgeExpiredLogs(logs) {
  if (!Array.isArray(logs)) return [];
  const maxAgeMs = 12 * 60 * 60 * 1000; // 12 hours max
  const now = Date.now();
  return logs.filter(item => {
    if (!item) return false;
    const itemTime = item.timestamp || (item.id ? parseInt(item.id.split('_')[1], 10) : 0);
    if (itemTime && !isNaN(itemTime) && (now - itemTime > maxAgeMs)) {
      return false;
    }
    return true;
  });
}

async function loadLogs() {
  try {
    const { logs = [] } = await chrome.storage.local.get('logs');
    const now = Date.now();
    let parsed = (Array.isArray(logs) ? logs : []).map(l => {
      if (typeof l === 'string') {
        return {
          id: 'log_' + now,
          timestamp: now,
          time: l.substring(1, 9) || new Date(now).toLocaleTimeString(),
          level: 'info',
          msg: l.replace(/^\[.*?\]\s*/, '')
        };
      }
      return l;
    });
    parsed = purgeExpiredLogs(parsed);
    if (parsed.length !== (logs || []).length) {
      await chrome.storage.local.set({ logs: parsed });
    }
    extensionLogs = parsed;
    renderLogs();
  } catch {}
}

async function addLogEntry(level = 'info', msg = '') {
  const now = Date.now();
  const timeStr = new Date(now).toLocaleTimeString();
  const entry = {
    id: 'log_' + now + '_' + Math.random().toString(36).substr(2, 5),
    timestamp: now,
    time: timeStr,
    level: level.toLowerCase(),
    msg: msg
  };

  extensionLogs = purgeExpiredLogs(extensionLogs);
  if (!extensionLogs.some(l => l.id === entry.id)) {
    extensionLogs.push(entry);
    if (extensionLogs.length > 500) extensionLogs.shift();
  }

  try {
    const { logs = [] } = await chrome.storage.local.get('logs');
    let list = Array.isArray(logs) ? logs.map(l => typeof l === 'string' ? { id: 'log_' + now, timestamp: now, time: l.substring(1, 9) || timeStr, level: 'info', msg: l.replace(/^\[.*?\]\s*/, '') } : l) : [];
    list = purgeExpiredLogs(list);
    if (!list.some(l => l.id === entry.id)) {
      list.push(entry);
      await chrome.storage.local.set({ logs: list.slice(-500) });
    }
  } catch {}

  renderLogs();
}

function renderLogs() {
  const logList = document.getElementById('log-list');
  const lfcAll = document.getElementById('lfc-all');
  const lfcErrors = document.getElementById('lfc-errors');
  const lfcActivity = document.getElementById('lfc-activity');
  if (!logList) return;

  const totalAll = extensionLogs.length;
  const totalErrors = extensionLogs.filter(l => l.level === 'error').length;
  const totalActivity = extensionLogs.filter(l => l.level === 'activity').length;

  if (lfcAll) lfcAll.textContent = totalAll;
  if (lfcErrors) lfcErrors.textContent = totalErrors;
  if (lfcActivity) lfcActivity.textContent = totalActivity;

  const filtered = extensionLogs.filter(l => {
    if (logFilterActive === 'error' && l.level !== 'error') return false;
    if (logFilterActive === 'activity' && l.level !== 'activity') return false;
    if (logSearchQuery && !l.msg.toLowerCase().includes(logSearchQuery) && !l.time.toLowerCase().includes(logSearchQuery)) return false;
    return true;
  });

  if (filtered.length === 0) {
    logList.innerHTML = `
      <div class="log-entry log-info">
        <span class="log-time">--:--:--</span>
        <span class="log-badge">INFO</span>
        <span class="log-msg">No logs match current filter.</span>
      </div>
    `;
    return;
  }

  logList.innerHTML = '';
  filtered.forEach(item => {
    const div = document.createElement('div');
    div.className = `log-entry log-${item.level}`;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'log-time';
    timeSpan.textContent = item.time;

    const badgeSpan = document.createElement('span');
    badgeSpan.className = 'log-badge';
    badgeSpan.textContent = item.level.toUpperCase();

    const msgSpan = document.createElement('span');
    msgSpan.className = 'log-msg';
    msgSpan.textContent = item.msg;

    div.appendChild(timeSpan);
    div.appendChild(badgeSpan);
    div.appendChild(msgSpan);

    logList.appendChild(div);
  });

  if (logAutoScroll) {
    logList.scrollTop = logList.scrollHeight;
  }
}

function initLogsUI() {
  const filterBtns = document.querySelectorAll('.log-filter');
  const btnAutoScroll = document.getElementById('btn-autoscroll');
  const btnExportLogs = document.getElementById('btn-export-logs');
  const btnClearLogs = document.getElementById('btn-clear-logs');
  const logSearchInput = document.getElementById('log-search');

  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      logFilterActive = btn.dataset.logFilter || 'all';
      renderLogs();
    });
  });

  if (btnAutoScroll) {
    btnAutoScroll.addEventListener('click', () => {
      logAutoScroll = !logAutoScroll;
      btnAutoScroll.classList.toggle('active', logAutoScroll);
    });
  }

  if (btnExportLogs) {
    btnExportLogs.addEventListener('click', () => {
      const text = extensionLogs.map(l => `[${l.time}] [${l.level.toUpperCase()}] ${l.msg}`).join('\n');
      navigator.clipboard.writeText(text);
      const origTitle = btnExportLogs.title;
      btnExportLogs.title = 'Logs Copied!';
      setTimeout(() => { btnExportLogs.title = origTitle; }, 2000);
    });
  }

  if (btnClearLogs) {
    btnClearLogs.addEventListener('click', async () => {
      extensionLogs = [];
      await chrome.storage.local.set({ logs: [] });
      addLogEntry('info', 'Log stream cleared.');
    });
  }

  if (logSearchInput) {
    logSearchInput.addEventListener('input', (e) => {
      logSearchQuery = (e.target.value || '').toLowerCase().trim();
      renderLogs();
    });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'LOG_ENTRY') {
      const entry = msg.entry || {
        id: 'log_' + Date.now(),
        time: new Date().toLocaleTimeString(),
        level: (msg.level || 'info').toLowerCase(),
        msg: msg.text || msg.msg || ''
      };
      if (!extensionLogs.some(l => l.id === entry.id)) {
        extensionLogs.push(entry);
        if (extensionLogs.length > 500) extensionLogs.shift();
        renderLogs();
      }
    }
  });

  loadLogs().then(() => {
    addLogEntry('info', 'Omni-Flash Assistant log stream connected.');
  });
}


