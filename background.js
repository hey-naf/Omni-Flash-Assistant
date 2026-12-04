// Shared cross-profile sync module. Loaded here so the service worker can pull
// settings on browser startup, when no side panel is open yet.
try { importScripts('profile-sync.js'); } catch (e) { console.warn('OmniAI: profile-sync.js load failed', e); }

// setPanelBehavior can fail with "No SW" when this runs while the worker is
// still starting up after a reload or update. It is harmless: the per-tab
// setOptions path below still opens the panel. So retry once quietly and
// never log it as an error (console.error lands in chrome://extensions
// Errors and looks like a crash when nothing is broken).
(function setPanelBehaviorOnce(retries) {
  try {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch(() => {
        if (retries > 0) setTimeout(() => setPanelBehaviorOnce(retries - 1), 2000);
        else console.warn('OmniAI: side panel behavior not set (panel still works per-tab).');
      });
  } catch (e) {
    if (retries > 0) setTimeout(() => setPanelBehaviorOnce(retries - 1), 2000);
  }
})(1);

async function ensureSidePanelForTab(tabId) {
  try {
    await chrome.sidePanel.setOptions({ tabId, path: 'sidepanel.html', enabled: true });
  } catch (e) {}
}

async function ensureSidePanelForAllTabs() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id) ensureSidePanelForTab(tab.id);
    }
  } catch (e) {}
}

const AUTO_CLICK_LOAD_WATCHDOG_PREFIX = 'autoClickLoadWatchdog:';
const AUTO_CLICK_LOAD_RECORD_PREFIX = 'autoClickLoadRecord:';
const AUTO_CLICK_LOAD_WATCHDOG_MS = 20000;
const AUTO_CLICK_LOAD_WATCHDOG_MAX_RELOADS = 1;
const SPA_BACKGROUND_REPLAY_PREFIX = 'spaBackgroundReplay:';
const SPA_BACKGROUND_REPLAY_MAX_AGE_MS = 30000;
const spaBackgroundReplaysInFlight = new Set();
let autoClickWatchdogQueue = Promise.resolve();
let autoClickGateRevision = 0;

function nextAutoClickGateRevision() {
  autoClickGateRevision = Math.max(Date.now(), autoClickGateRevision + 1);
  return autoClickGateRevision;
}

function autoClickTabUrl(tab) {
  return ((tab && (tab.pendingUrl || tab.url)) || '').trim();
}

function isFlowAboutUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://flow.google.com' &&
      (parsed.pathname === '/about' || parsed.pathname === '/about/');
  } catch (e) {
    return false;
  }
}

function isFlowAboutTab(tab) {
  return isFlowAboutUrl(autoClickTabUrl(tab));
}

async function getFocusedTab() {
  let focusedWindows = null;
  try {
    focusedWindows = await chrome.windows.getAll({ focused: true });
    if (!focusedWindows.length) return null;
    const tabs = await chrome.tabs.query({ active: true, windowId: focusedWindows[0].id });
    return tabs[0] || null;
  } catch (e) {
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return tabs[0] || null;
    } catch (e2) {
      return null;
    }
  }
}

function shouldPauseAutoClickTab(tab, state) {
  if (!tab || tab.id === undefined || tab.id === null) return true;
  if (state.aboutFocused) return tab.id !== state.targetTabId;
  return isFlowAboutTab(tab);
}

async function getAutoClickGateState(tabId = null) {
  const revision = nextAutoClickGateRevision();
  const focusedTab = await getFocusedTab();
  const aboutFocused = isFlowAboutTab(focusedTab);
  const state = {
    revision,
    aboutFocused,
    targetTabId: aboutFocused ? focusedTab.id : null
  };
  if (tabId !== null && tabId !== undefined) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    return { ...state, paused: shouldPauseAutoClickTab(tab, state) };
  }
  return { ...state, paused: !aboutFocused };
}

async function broadcastAutoClickGate() {
  const state = await getAutoClickGateState();
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(tab => {
    if (!tab || tab.id === undefined || tab.id === null) return Promise.resolve();
    return chrome.tabs.sendMessage(tab.id, {
      type: 'autoClickGateChanged',
      ...state,
      paused: shouldPauseAutoClickTab(tab, state)
    }).catch(() => {});
  }));
  return state;
}

function matchAutoClickUrl(pattern, url) {
  if (!pattern || !pattern.trim() || !url) return false;
  const p = pattern.trim();
  if (p.includes('*')) {
    const regexPattern = '^' + p.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
    try {
      return new RegExp(regexPattern).test(url);
    } catch (e) {}
  }
  const cleanP = p.replace(/\/+$/, '').toLowerCase();
  const cleanUrl = url.replace(/\/+$/, '').toLowerCase();
  return cleanUrl === cleanP || cleanUrl.startsWith(cleanP + '/') || cleanUrl.startsWith(cleanP + '?') || cleanUrl.startsWith(cleanP + '#');
}

async function hasAutoClickRuleForUrl(url) {
  const { autoClickEnabled = true, autoClickRules = [] } = await chrome.storage.local.get(['autoClickEnabled', 'autoClickRules']);
  if (autoClickEnabled === false || !Array.isArray(autoClickRules)) return false;
  return autoClickRules.some(rule => {
    if (!rule || rule.enabled !== true || !(rule.selector || rule.label)) return false;
    if (!rule.urlPattern) return true;
    return typeof rule.urlPattern === 'string' && matchAutoClickUrl(rule.urlPattern, url);
  });
}

function autoClickLoadAlarmName(tabId) {
  return AUTO_CLICK_LOAD_WATCHDOG_PREFIX + tabId;
}

function autoClickLoadRecordKey(tabId) {
  return AUTO_CLICK_LOAD_RECORD_PREFIX + tabId;
}

async function readAutoClickLoadRecord(tabId) {
  if (!chrome.storage.session) return null;
  const key = autoClickLoadRecordKey(tabId);
  const data = await chrome.storage.session.get(key);
  return data[key] || null;
}

async function writeAutoClickLoadRecord(tabId, record) {
  if (!chrome.storage.session) return;
  await chrome.storage.session.set({ [autoClickLoadRecordKey(tabId)]: record });
}

async function clearAutoClickLoadRecord(tabId) {
  try { await chrome.alarms.clear(autoClickLoadAlarmName(tabId)); } catch (e) {}
  if (chrome.storage.session) {
    try { await chrome.storage.session.remove(autoClickLoadRecordKey(tabId)); } catch (e) {}
  }
}

function queueAutoClickWatchdog(task) {
  const result = autoClickWatchdogQueue.then(task, task);
  autoClickWatchdogQueue = result.catch(() => {});
  return result;
}

function spaBackgroundReplayKey(tabId) {
  return SPA_BACKGROUND_REPLAY_PREFIX + tabId;
}

async function readSpaBackgroundReplay(tabId) {
  if (!chrome.storage.session) return null;
  const key = spaBackgroundReplayKey(tabId);
  const data = await chrome.storage.session.get(key);
  return data[key] || null;
}

async function writeSpaBackgroundReplay(tabId, record) {
  if (!chrome.storage.session) return;
  await chrome.storage.session.set({ [spaBackgroundReplayKey(tabId)]: record });
}

async function clearSpaBackgroundReplay(tabId) {
  if (!chrome.storage.session) return;
  try { await chrome.storage.session.remove(spaBackgroundReplayKey(tabId)); } catch (e) {}
}

async function replaySpaBackgroundClick(tabId) {
  if (spaBackgroundReplaysInFlight.has(tabId)) return false;
  const record = await readSpaBackgroundReplay(tabId);
  if (!record || !record.signature) return false;
  if (Date.now() - (Number(record.createdAt) || 0) > SPA_BACKGROUND_REPLAY_MAX_AGE_MS) {
    await clearSpaBackgroundReplay(tabId);
    return false;
  }
  spaBackgroundReplaysInFlight.add(tabId);
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'REPLAY_CLICK_IN_BACKGROUND_TAB',
      signature: record.signature
    });
    await clearSpaBackgroundReplay(tabId);
    return true;
  } catch (e) {
    return false;
  } finally {
    spaBackgroundReplaysInFlight.delete(tabId);
  }
}

async function armAutoClickLoadWatchdog(tabId, tab) {
  const url = autoClickTabUrl(tab);
  if (!/^https?:\/\//i.test(url) || !(await hasAutoClickRuleForUrl(url))) {
    await clearAutoClickLoadRecord(tabId);
    return;
  }

  const now = Date.now();
  const existing = await readAutoClickLoadRecord(tabId);
  const sameNavigation = existing && tab.status === 'loading';
  const reloadAttempts = sameNavigation ? (Number(existing.reloadAttempts) || 0) : 0;
  const lastReloadAt = sameNavigation ? (Number(existing.lastReloadAt) || 0) : 0;
  const awaitingReload = sameNavigation && existing.awaitingReload === true;
  const startedAt = sameNavigation && !awaitingReload ? (Number(existing.startedAt) || now) : now;
  const record = {
    tabId,
    url,
    startedAt,
    reloadAttempts,
    lastReloadAt,
    awaitingReload: false,
    watchdogStopped: false
  };

  if (reloadAttempts >= AUTO_CLICK_LOAD_WATCHDOG_MAX_RELOADS) {
    record.watchdogStopped = true;
    await writeAutoClickLoadRecord(tabId, record);
    try { await chrome.alarms.clear(autoClickLoadAlarmName(tabId)); } catch (e) {}
    if (!sameNavigation || !existing.watchdogStopped) {
      await logMsg(`Auto-click load watchdog stopped for tab ${tabId} after ${AUTO_CLICK_LOAD_WATCHDOG_MAX_RELOADS} hard refresh attempt(s).`, 'activity');
    }
    return;
  }

  await writeAutoClickLoadRecord(tabId, record);
  await chrome.alarms.create(autoClickLoadAlarmName(tabId), {
    when: startedAt + AUTO_CLICK_LOAD_WATCHDOG_MS
  });
}

async function handleAutoClickTabUpdated(tabId, changeInfo, tab) {
  if (changeInfo.status === 'complete') {
    await clearAutoClickLoadRecord(tabId);
    return;
  }
  if (changeInfo.status === 'loading') {
    await armAutoClickLoadWatchdog(tabId, tab);
    return;
  }
  if (changeInfo.url) {
    const record = await readAutoClickLoadRecord(tabId);
    const url = autoClickTabUrl(tab);
    if (tab && tab.status === 'loading') {
      await armAutoClickLoadWatchdog(tabId, tab);
    } else if (record && record.url !== url) {
      await clearAutoClickLoadRecord(tabId);
    }
  }
}

async function handleAutoClickLoadTimer(tabId, reportedStartedAt) {
  const existing = await readAutoClickLoadRecord(tabId);
  if (!existing) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const url = autoClickTabUrl(tab);
    if (tab && tab.status === 'loading' && /^https?:\/\//i.test(url) && await hasAutoClickRuleForUrl(url)) {
      await writeAutoClickLoadRecord(tabId, {
        tabId,
        url,
        startedAt: Number(reportedStartedAt) || Date.now() - AUTO_CLICK_LOAD_WATCHDOG_MS,
        reloadAttempts: 0,
        lastReloadAt: 0,
        awaitingReload: false,
        watchdogStopped: false
      });
    }
  }
  await handleAutoClickLoadAlarm(autoClickLoadAlarmName(tabId));
}

async function handleAutoClickLoadAlarm(alarmName) {
  const tabId = Number(alarmName.slice(AUTO_CLICK_LOAD_WATCHDOG_PREFIX.length));
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const record = await readAutoClickLoadRecord(tabId);
  if (!record) {
    await clearAutoClickLoadRecord(tabId);
    return;
  }

  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const url = autoClickTabUrl(tab);
  if (!tab || tab.status !== 'loading' || !(await hasAutoClickRuleForUrl(url))) {
    await clearAutoClickLoadRecord(tabId);
    return;
  }
  if (url !== record.url) {
    await armAutoClickLoadWatchdog(tabId, tab);
    return;
  }

  const startedAt = Number(record.startedAt) || 0;
  if (Date.now() - startedAt < AUTO_CLICK_LOAD_WATCHDOG_MS) {
    await chrome.alarms.create(alarmName, { when: startedAt + AUTO_CLICK_LOAD_WATCHDOG_MS });
    return;
  }

  const reloadAttempts = Number(record.reloadAttempts) || 0;
  if (reloadAttempts >= AUTO_CLICK_LOAD_WATCHDOG_MAX_RELOADS) {
    const stopped = { ...record, watchdogStopped: true };
    await writeAutoClickLoadRecord(tabId, stopped);
    try { await chrome.alarms.clear(alarmName); } catch (e) {}
    if (!record.watchdogStopped) {
      await logMsg(`Auto-click load watchdog stopped for tab ${tabId} after ${AUTO_CLICK_LOAD_WATCHDOG_MAX_RELOADS} hard refresh attempt(s).`, 'activity');
    }
    return;
  }

  const now = Date.now();
  await writeAutoClickLoadRecord(tabId, {
    ...record,
    reloadAttempts: reloadAttempts + 1,
    lastReloadAt: now,
    awaitingReload: true,
    startedAt: now,
    watchdogStopped: false
  });
  try { await chrome.alarms.clear(alarmName); } catch (e) {}
  await logMsg(`Auto-click load watchdog hard-refreshed ${url} after ${AUTO_CLICK_LOAD_WATCHDOG_MS / 1000} seconds.`, 'activity');
  try {
    await chrome.tabs.reload(tabId, { bypassCache: true });
  } catch (e) {
    await logMsg(`Auto-click load watchdog could not hard-refresh tab ${tabId}: ${e.message}`, 'error');
  }
}

async function reconcileAutoClickLoadWatchdogs() {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id !== undefined && tab.id !== null && tab.status === 'loading') {
      await armAutoClickLoadWatchdog(tab.id, tab);
    }
  }
}

// 1. Chrome Launch & Extension Refresh Triggers
chrome.runtime.onStartup.addListener(() => {
  checkUniversalSettingsSync(true);
  ensureSidePanelForAllTabs();
  chrome.alarms.create('swKeepAlive', { periodInMinutes: 0.33 });
  syncRedirectRules();
  // Standing rule: Proton VPN is ON by default. Heal it before the rule pass, which
  // may legitimately switch it off again if the first tab in front is restricted.
  ensureProtonOn().catch(() => {});
  scanAndSyncExts();
  broadcastAutoClickGate().catch(() => {});
  queueAutoClickWatchdog(reconcileAutoClickLoadWatchdogs);
});

chrome.runtime.onInstalled.addListener(() => {
  checkUniversalSettingsSync(true);
  ensureSidePanelForAllTabs();
  chrome.alarms.create('swKeepAlive', { periodInMinutes: 0.33 });
  // Same standing rule, so an update that lands on a disabled Proton fixes it now
  // instead of at the next launch.
  ensureProtonOn().catch(() => {});
  broadcastAutoClickGate().catch(() => {});
  queueAutoClickWatchdog(reconcileAutoClickLoadWatchdogs);
});

// 2. Clicked on Extension Icon Trigger
chrome.action.onClicked.addListener(() => {
  checkUniversalSettingsSync();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name && alarm.name.startsWith(AUTO_CLICK_LOAD_WATCHDOG_PREFIX)) {
    queueAutoClickWatchdog(() => handleAutoClickLoadAlarm(alarm.name));
    return;
  }
  if (alarm.name === 'swKeepAlive') {
    chrome.runtime.getPlatformInfo(() => {});
    return;
  }
  if (alarm.name === 'checkVpnRestoreTimer') {
    logMsg('30s VPN restore timer triggered. Checking if disable-rule tabs are open...');
    checkAndRestoreDeactivatedExts();
  }
});

let lastCheckUniversalTime = 0;
chrome.tabs.onActivated.addListener(activeInfo => {
  chrome.runtime.sendMessage({ type: "activeTabChanged", tabId: activeInfo.tabId }).catch(() => {});
  applyExtForTab(activeInfo.tabId);
  broadcastAutoClickGate().catch(() => {});
  const now = Date.now();
  if (now - lastCheckUniversalTime > 3000) {
    lastCheckUniversalTime = now;
    checkUniversalSettingsSync();
  }
});

if (chrome.windows && chrome.windows.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener(() => {
    broadcastAutoClickGate().catch(() => {});
    // Focus can move to another window or another Chrome profile without any
    // tabs.onActivated event. Re-evaluate both directions: back onto a watched
    // tab re-applies its disable rule, away from it releases the VPN instead of
    // waiting for the 30-second alarm. With no focused window, only restore.
    (async () => {
      try {
        const focusedTab = await getFocusedTab();
        if (focusedTab) await applyExtForTab(focusedTab.id);
        else await checkAndRestoreDeactivatedExts();
      } catch (err) {
        console.error('Error handling window focus change:', err);
      }
    })();
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.remove([`autoSend_${tabId}`], () => {});
  queueAutoClickWatchdog(() => clearAutoClickLoadRecord(tabId));
  clearSpaBackgroundReplay(tabId).catch(() => {});
  broadcastAutoClickGate().catch(() => {});
  checkAndRestoreDeactivatedExts();
});

// --- Auto-close stray about:blank tabs (safe: delayed re-check, keeps at least 1 tab) ---
function scheduleBlankClose(tabId, urlHint) {
  if ((urlHint || '').trim() !== 'about:blank') return;
  setTimeout(async () => {
    try {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) return;
      const u = (tab.url || '').trim();
      const pending = (tab.pendingUrl || '').trim();
      if (u !== 'about:blank' && pending !== 'about:blank') return;
      if (pending && pending !== 'about:blank' && pending !== u) return;
      const allTabs = await chrome.tabs.query({ windowId: tab.windowId });
      if (allTabs.length <= 1) return;
      await chrome.tabs.remove(tabId).catch(() => {});
      await logMsg(`Auto-closed stray blank tab ${tabId}`, 'activity');
    } catch {}
  }, 900);
}
chrome.tabs.onCreated.addListener(tab => {
  const u = (tab.url || tab.pendingUrl || '').trim();
  if (u === 'about:blank') scheduleBlankClose(tab.id, 'about:blank');
  broadcastAutoClickGate().catch(() => {});
});

// 3. Tab Refresh / Reload Trigger
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    replaySpaBackgroundClick(tabId).catch(() => {});
  }
  if (changeInfo.url) {
    readSpaBackgroundReplay(tabId).then(record => {
      if (record && record.sourceUrl && record.sourceUrl !== changeInfo.url) clearSpaBackgroundReplay(tabId).catch(() => {});
    }).catch(() => {});
  }
  if (changeInfo.status === 'loading' || changeInfo.url) {
    checkUniversalSettingsSync();
    ensureSidePanelForTab(tabId);
  }
  if (changeInfo.status === 'loading' || changeInfo.status === 'complete' || changeInfo.url) {
    queueAutoClickWatchdog(() => handleAutoClickTabUpdated(tabId, changeInfo, tab));
  }
  if (changeInfo.status === 'loading' || changeInfo.url) {
    if (tab && tab.url) {
      logMsg(`Tab ${tabId} updated (${changeInfo.status || 'url change'}): ${tab.url.substring(0, 60)}`);
      applyExtForUrl(tab.url, { requireFocus: true, tabId });
      checkTabRedirect(tabId, tab.url);
    }
  }
  if (changeInfo.status === 'loading' || changeInfo.status === 'complete' || changeInfo.url) {
    broadcastAutoClickGate().catch(() => {});
  }
  if (changeInfo.url === 'about:blank') scheduleBlankClose(tabId, 'about:blank');
});

broadcastAutoClickGate().catch(() => {});
queueAutoClickWatchdog(reconcileAutoClickLoadWatchdogs);

const EXT_DEFAULTS = [
  { id: 'default-ext-accounts', url: 'https://accounts.google.com/', urls: ['https://accounts.google.com/'], action: 'disable', extensionIds: ['jplgfhpmjnbigmhklmmbgecoobifkmpa', 'ffbkglfijbcbgblgflchnbphjdllaogb'] }
];

// Urban VPN Proxy (eppiocemhmnlbhjplcgkofciiegomcon). 4.21.6: available as an
// optional target for the auto-disable rules, OFF by default — it is only touched
// when `urbanVpnAutoDisable` is turned on in the side panel.
const URBAN_VPN_EXT_ID = 'eppiocemhmnlbhjplcgkofciiegomcon';

// Proton VPN (jplgfhpmjnbigmhklmmbgecoobifkmpa). Standing rule from Naf: it is ON
// by default, on every Chrome launch, in every profile, and only ever off while a
// restricted page is the tab in focus. The rule engine covers "we turned it off for
// a page"; ensureProtonOn() covers the other half — an install that is off with no
// claim at all (Chrome update, a hand toggle, an older build that orphaned it).
const PROTON_VPN_EXT_ID = 'jplgfhpmjnbigmhklmmbgecoobifkmpa';

// VPN auto-off rules Naf asked to retire. These hosts are still supported as chat
// or media sites elsewhere in the extension; they simply may no longer appear in
// any Extension Rule, including rules restored from an old Settings.json.
const RETIRED_EXT_RULE_HOSTS = [
  'app.notion.com',
  'claude.ai',
  'chat.qwen.ai',
  'gemini.google.com',
  'chat.deepseek.com',
  'chat.z.ai',
  'ridomovies.su'
];

function isRetiredExtRuleUrl(url) {
  const raw = String(url || '').trim().toLowerCase();
  if (!raw) return false;
  if (raw.includes('labs.google')) return true;
  const host = raw.replace(/^[a-z]+:\/\//, '').replace(/^\*\./, '').split('/')[0].split(':')[0];
  return RETIRED_EXT_RULE_HOSTS.some(retired => host === retired || host.endsWith('.' + retired));
}

// Brings any stored extRules up to date: removes retired and dead labs.google
// URLs from every rule, then drops rules left with no URL at all. Urban VPN is
// NOT added here — it is opt-in (see urbanVpnAutoDisable), so no stored rule gains
// an extension the user did not ask for.
function migrateExtRules(rules) {
  if (!Array.isArray(rules)) return rules;
  let changed = false;
  const cleaned = [];
  for (const r of rules) {
    const urls = getRuleUrls(r, false);
    const kept = urls.filter(u => !isRetiredExtRuleUrl(u));
    if (kept.length === urls.length) {
      cleaned.push(r);
      continue;
    }
    changed = true;
    if (kept.length === 0) continue;
    const next = { ...r, urls: kept };
    next.url = typeof kept[0] === 'string' ? kept[0] : kept[0].url;
    cleaned.push(next);
  }
  return changed ? cleaned : rules;
}

function getRuleUrls(rule, onlyActive = true) {
  if (!rule) return [];
  let urls = [];
  if (Array.isArray(rule.urls) && rule.urls.length > 0) {
    urls = rule.urls.map(u => {
      if (typeof u === 'string') return { url: u, enabled: true };
      if (typeof u === 'object' && u !== null) return { url: u.url || '', enabled: u.enabled !== false };
      return { url: '', enabled: true };
    });
  } else if (rule.url) {
    urls = [{ url: rule.url, enabled: true }];
  }

  if (onlyActive) {
    urls = urls.filter(u => u.enabled && u.url && u.url.trim() !== '');
  }

  return urls.map(u => u.url);
}

// Clean legacy labs.google rules on startup & seed default rules
chrome.storage.local.get(['extRules', 'autoClickRules', 'redirectRules'], async (res) => {
  if (res && res.extRules && Array.isArray(res.extRules)) {
    const migrated = migrateExtRules(res.extRules);
    if (migrated !== res.extRules) {
      await chrome.storage.local.set({ extRules: migrated.length > 0 ? migrated : EXT_DEFAULTS });
    }
  }
  if (res && res.redirectRules && Array.isArray(res.redirectRules)) {
    let redirectModified = false;
    res.redirectRules.forEach(r => {
      // Update destination of old Google Flow targets to https://flow.google.com/
      if (r.destUrl && (r.destUrl.includes('labs.google/fx/tools/flow') || r.destUrl.includes('labs.google/fx/tools/flow/'))) {
        r.destUrl = 'https://flow.google.com/';
        redirectModified = true;
      }
      if (r.sourceUrl && r.sourceUrl.replace(/\/+$/, '') === 'https://labs.google' && r.destUrl !== 'https://flow.google.com/') {
        r.destUrl = 'https://flow.google.com/';
        redirectModified = true;
      }
    });
    const hasFxLandingRedirect = res.redirectRules.some(r => r.sourceUrl && (r.sourceUrl.includes('labs.google/fx/tools/flow') || r.sourceUrl === 'https://labs.google/fx'));
    if (!hasFxLandingRedirect) {
      res.redirectRules.push({
        id: crypto.randomUUID(),
        sourceUrl: 'https://labs.google/fx/tools/flow',
        destUrl: 'https://flow.google.com/',
        enabled: true
      });
      redirectModified = true;
    }
    const hasAuthErrorRedirect = res.redirectRules.some(r => r.sourceUrl && r.sourceUrl.includes('/fx/api/auth/error'));
    if (!hasAuthErrorRedirect) {
      res.redirectRules.push({
        id: crypto.randomUUID(),
        sourceUrl: 'https://labs.google/fx/api/auth/error',
        destUrl: 'https://flow.google.com/',
        enabled: true
      });
      redirectModified = true;
    }
    if (redirectModified) {
      await chrome.storage.local.set({ redirectRules: res.redirectRules });
      await syncRedirectRules();
    }
  }
  if (res && res.autoClickRules && Array.isArray(res.autoClickRules)) {
    let modified = false;
    res.autoClickRules.forEach(r => {
      if (r.label && r.label.toLowerCase().includes('new project')) {
        r.label = 'New project';
        if (r.urlPattern && (r.urlPattern.includes('labs.google') || r.urlPattern === 'https://flow.google.com' || r.urlPattern === 'https://flow.google.com/')) {
          r.urlPattern = 'https://flow.google.com/*';
          modified = true;
        }
        if (!r.selector || r.selector.includes('sc-16c4830a-1')) {
          r.selector = 'button.new-project-button';
          modified = true;
        }
        if (r.delayEnabled === undefined) { r.delayEnabled = true; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.label && r.label.toLowerCase().includes('back to projects')) {
        r.urlPattern = 'https://flow.google.com/404*';
        r.selector = '.not-found-back-to-projects-button';
        r.enabled = true;
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.label && r.label.toLowerCase().includes('create with google flow')) {
        if (r.urlPattern && r.urlPattern.includes('labs.google')) {
          r.urlPattern = 'https://flow.google.com/*';
          modified = true;
        }
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.selector && r.selector.includes('glue-cookie-notification-bar__accept')) {
        // ponytail: labs.google no longer serves Flow UI; banner (if any) is now on flow.google.com
        if (r.urlPattern && r.urlPattern.includes('labs.google')) {
          r.urlPattern = 'https://flow.google.com/*';
          modified = true;
        }
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.label && r.label.toLowerCase().includes('sign in with google')) {
        // ponytail: labs auth endpoint dead; Flow sign-in now via accounts.google.com -> flow.google.com
        if (r.urlPattern && r.urlPattern.includes('labs.google')) {
          r.urlPattern = 'https://accounts.google.com/*';
          modified = true;
        }
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.selector && r.selector.includes('announcement-banner-action-button')) {
        // 4.21.5 shipped an "Opt in" rule for this banner. Measured: the click did
        // not opt anyone in, it only opened the retention dialog
        // (flow-retention-optin-dialog). The rule is converted in place to the
        // cross — same id, so the on/off state Naf already set survives — and the
        // dialog gets its own rule that presses Cancel.
        r.selector = 'button.announcement-banner-dismiss-button';
        r.label = 'Dismiss announcement';
        delete r.once;
        r.urlPattern = 'https://flow.google.com/*';
        modified = true;
      } else if (r.selector && r.selector.includes('announcement-banner-dismiss-button')) {
        // The "Your oldest creations will expire soon. Opt in to keep them around."
        // banner's cross. Banner shows on every flow.google.com page, project
        // pages included, so the pattern is the whole domain.
        if (r.urlPattern && (r.urlPattern.includes('labs.google') || r.urlPattern === 'https://flow.google.com' || r.urlPattern === 'https://flow.google.com/')) {
          r.urlPattern = 'https://flow.google.com/*';
          modified = true;
        }
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else if (r.selector && r.selector.includes('flow-retention-optin-dialog-panel')) {
        // Retention dialog: Cancel dismisses it without opting in. Needs a URL
        // pattern of its own if it is ever shown outside flow.google.com.
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      } else {
        if (r.delayEnabled === undefined) { r.delayEnabled = false; modified = true; }
        if (r.delay === undefined) { r.delay = 1; modified = true; }
      }
    });
    const hasBackToProjects = res.autoClickRules.some(r => r.label && r.label.toLowerCase().includes('back to projects'));
    if (!hasBackToProjects) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://flow.google.com/404*',
        selector: '.not-found-back-to-projects-button',
        label: 'Back to projects',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      modified = true;
    }
    const hasSignInWithGoogle = res.autoClickRules.some(r => r.label && r.label.toLowerCase().includes('sign in with google'));
    if (!hasSignInWithGoogle) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://accounts.google.com/*',
        selector: 'button.button',
        label: 'Sign in with Google',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      modified = true;
    }
    const hasCookieAgree = res.autoClickRules.some(r => r.selector && r.selector.includes('glue-cookie-notification-bar__accept') && r.label && r.label.toLowerCase().includes('agree'));
    if (!hasCookieAgree) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://flow.google.com/*',
        selector: 'button.glue-cookie-notification-bar__accept',
        label: 'Agree',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      modified = true;
    }
    const hasCookieOkGotIt = res.autoClickRules.some(r => r.selector && r.selector.includes('glue-cookie-notification-bar__accept') && r.label && r.label.toLowerCase().includes('ok, got it'));
    if (!hasCookieOkGotIt) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://flow.google.com/*',
        selector: 'button.glue-cookie-notification-bar__accept',
        label: 'OK, got it',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      modified = true;
    }
    const hasDismissAnnouncement = res.autoClickRules.some(r => r.selector && r.selector.includes('announcement-banner-dismiss-button') && r.label && r.label.toLowerCase().includes('dismiss announcement'));
    if (!hasDismissAnnouncement) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://flow.google.com/*',
        selector: 'button.announcement-banner-dismiss-button',
        label: 'Dismiss announcement',
        enabled: true,
        delayEnabled: false,
        delay: 1
      });
      modified = true;
    }
    const hasRetentionDialogCancel = res.autoClickRules.some(r => r.selector && r.selector.includes('flow-retention-optin-dialog-panel') && r.label && r.label.toLowerCase().includes('cancel'));
    if (!hasRetentionDialogCancel) {
      res.autoClickRules.push({
        id: crypto.randomUUID(),
        urlPattern: 'https://flow.google.com/*',
        selector: '.flow-retention-optin-dialog-panel button',
        label: 'Cancel',
        enabled: true,
        delayEnabled: false,
        delay: 1,
        once: true // closing it once per page is the job; a second click would fight a deliberate manual opt-in
      });
      modified = true;
    }
    if (modified) {
      await chrome.storage.local.set({ autoClickRules: res.autoClickRules });
    }
  }
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await logMsg(`Extension installed/updated. Reason: ${reason}`);
  if (reason === 'install') {
    await chrome.storage.local.set({
      redirectEnabled: true,
      autoClickEnabled: true,
      redirectRules: [
        {
          id: crypto.randomUUID(),
          sourceUrl: 'https://labs.google/',
          destUrl: 'https://flow.google.com/',
          enabled: true
        },
        {
          id: crypto.randomUUID(),
          sourceUrl: 'https://labs.google/fx/tools/flow',
          destUrl: 'https://flow.google.com/',
          enabled: true
        },
        {
          id: crypto.randomUUID(),
          sourceUrl: 'https://labs.google/fx/api/auth/error',
          destUrl: 'https://flow.google.com/',
          enabled: true
        }
      ],
      autoClickRules: [
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: 'button.glue-cookie-notification-bar__accept',
          label: 'Agree',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: 'button.glue-cookie-notification-bar__accept',
          label: 'OK, got it',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: 'button.announcement-banner-dismiss-button',
          label: 'Dismiss announcement',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: '.flow-retention-optin-dialog-panel button',
          label: 'Cancel',
          enabled: true,
          delayEnabled: false,
          delay: 1,
          once: true
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: 'button.sc-fe61cac2-1',
          label: 'Create with Google Flow',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/*',
          selector: 'button.new-project-button',
          label: 'New project',
          enabled: true,
          delayEnabled: true,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://flow.google.com/404*',
          selector: '.not-found-back-to-projects-button',
          label: 'Back to projects',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://accounts.google.com/*',
          selector: 'button.button',
          label: 'Sign in with Google',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://www.facebook.com/messages/*',
          selector: '[aria-label="See Conversation"]',
          label: 'See Conversation',
          enabled: true,
          delayEnabled: false,
          delay: 1
        },
        {
          id: crypto.randomUUID(),
          urlPattern: 'https://www.facebook.com/messages/*',
          selector: '[aria-label="Stay in Group"]',
          label: 'Stay in Group',
          enabled: true,
          delayEnabled: false,
          delay: 1
        }
      ],
      extEnabled: true,
      extRules: EXT_DEFAULTS
    });
  }
  if (reason === 'update') {
    const existing = await chrome.storage.local.get(['autoClickRules', 'vpnEnabled', 'vpnIds', 'extRules', 'extEnabled', 'redirectRules']);
    if (existing.redirectRules && Array.isArray(existing.redirectRules)) {
      let redirectModified = false;
      existing.redirectRules.forEach(r => {
        if (r.destUrl && (r.destUrl.includes('labs.google/fx/tools/flow') || r.destUrl.includes('labs.google/fx/tools/flow/'))) {
          r.destUrl = 'https://flow.google.com/';
          redirectModified = true;
        }
        if (r.sourceUrl && r.sourceUrl.replace(/\/+$/, '') === 'https://labs.google' && r.destUrl !== 'https://flow.google.com/') {
          r.destUrl = 'https://flow.google.com/';
          redirectModified = true;
        }
      });
      const hasFxLandingRedirect = existing.redirectRules.some(r => r.sourceUrl && (r.sourceUrl.includes('labs.google/fx/tools/flow') || r.sourceUrl === 'https://labs.google/fx'));
      if (!hasFxLandingRedirect) {
        existing.redirectRules.push({
          id: crypto.randomUUID(),
          sourceUrl: 'https://labs.google/fx/tools/flow',
          destUrl: 'https://flow.google.com/',
          enabled: true
        });
        redirectModified = true;
      }
      const hasAuthErrorRedirect = existing.redirectRules.some(r => r.sourceUrl && r.sourceUrl.includes('/fx/api/auth/error'));
      if (!hasAuthErrorRedirect) {
        existing.redirectRules.push({
          id: crypto.randomUUID(),
          sourceUrl: 'https://labs.google/fx/api/auth/error',
          destUrl: 'https://flow.google.com/',
          enabled: true
        });
        redirectModified = true;
      }
      if (redirectModified) {
        await chrome.storage.local.set({ redirectRules: existing.redirectRules });
      }
    }
    if (existing.autoClickRules && existing.autoClickRules.length > 0) {
      existing.autoClickRules.forEach(r => {
        if (r.label && r.label.toLowerCase().includes('new project')) {
          r.label = 'New project';
          if (r.urlPattern && (r.urlPattern.includes('labs.google') || r.urlPattern === 'https://flow.google.com' || r.urlPattern === 'https://flow.google.com/')) {
            r.urlPattern = 'https://flow.google.com/*';
          }
          if (!r.selector || r.selector.includes('sc-16c4830a-1')) {
            r.selector = 'button.new-project-button';
          }
          r.enabled = true;
          if (r.delayEnabled === undefined) r.delayEnabled = true;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.label && r.label.toLowerCase().includes('back to projects')) {
          r.urlPattern = 'https://flow.google.com/404*';
          r.selector = '.not-found-back-to-projects-button';
          r.enabled = true;
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.label && r.label.toLowerCase().includes('create with google flow')) {
          if (r.urlPattern && r.urlPattern.includes('labs.google')) {
            r.urlPattern = 'https://flow.google.com/*';
          }
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.selector && r.selector.includes('glue-cookie-notification-bar__accept')) {
          if (r.urlPattern && r.urlPattern.includes('labs.google')) {
            r.urlPattern = 'https://flow.google.com/*';
          }
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.label && r.label.toLowerCase().includes('sign in with google')) {
          if (r.urlPattern && r.urlPattern.includes('labs.google')) {
            r.urlPattern = 'https://accounts.google.com/*';
          }
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.selector && r.selector.includes('announcement-banner-action-button')) {
          // 4.21.5's "Opt in" rule opened the retention dialog instead of opting
          // in. Convert it to the cross in place so the toggle state survives.
          r.selector = 'button.announcement-banner-dismiss-button';
          r.label = 'Dismiss announcement';
          delete r.once;
          r.urlPattern = 'https://flow.google.com/*';
        } else if (r.selector && r.selector.includes('announcement-banner-dismiss-button')) {
          if (r.urlPattern && (r.urlPattern.includes('labs.google') || r.urlPattern === 'https://flow.google.com' || r.urlPattern === 'https://flow.google.com/')) {
            r.urlPattern = 'https://flow.google.com/*';
          }
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else if (r.selector && r.selector.includes('flow-retention-optin-dialog-panel')) {
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        } else {
          if (r.delayEnabled === undefined) r.delayEnabled = false;
          if (r.delay === undefined) r.delay = 1;
        }
      });
      const hasMessenger = existing.autoClickRules.some(r => r.selector === '[aria-label="See Conversation"]' || r.selector === '[aria-label="Stay in Group"]');
      if (!hasMessenger) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://www.facebook.com/messages/*', selector: '[aria-label="See Conversation"]', label: 'See Conversation', enabled: true, delayEnabled: false, delay: 1 },
          { id: crypto.randomUUID(), urlPattern: 'https://www.facebook.com/messages/*', selector: '[aria-label="Stay in Group"]', label: 'Stay in Group', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasBackToProjects = existing.autoClickRules.some(r => r.label && r.label.toLowerCase().includes('back to projects'));
      if (!hasBackToProjects) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://flow.google.com/404*', selector: '.not-found-back-to-projects-button', label: 'Back to projects', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasSignInWithGoogle = existing.autoClickRules.some(r => r.label && r.label.toLowerCase().includes('sign in with google'));
      if (!hasSignInWithGoogle) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://accounts.google.com/*', selector: 'button.button', label: 'Sign in with Google', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasCookieAgree = existing.autoClickRules.some(r => r.selector && r.selector.includes('glue-cookie-notification-bar__accept') && r.label && r.label.toLowerCase().includes('agree'));
      if (!hasCookieAgree) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://flow.google.com/*', selector: 'button.glue-cookie-notification-bar__accept', label: 'Agree', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasCookieOkGotIt = existing.autoClickRules.some(r => r.selector && r.selector.includes('glue-cookie-notification-bar__accept') && r.label && r.label.toLowerCase().includes('ok, got it'));
      if (!hasCookieOkGotIt) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://flow.google.com/*', selector: 'button.glue-cookie-notification-bar__accept', label: 'OK, got it', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasDismissAnnouncement = existing.autoClickRules.some(r => r.selector && r.selector.includes('announcement-banner-dismiss-button') && r.label && r.label.toLowerCase().includes('dismiss announcement'));
      if (!hasDismissAnnouncement) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://flow.google.com/*', selector: 'button.announcement-banner-dismiss-button', label: 'Dismiss announcement', enabled: true, delayEnabled: false, delay: 1 }
        );
      }
      const hasRetentionDialogCancel = existing.autoClickRules.some(r => r.selector && r.selector.includes('flow-retention-optin-dialog-panel') && r.label && r.label.toLowerCase().includes('cancel'));
      if (!hasRetentionDialogCancel) {
        existing.autoClickRules.push(
          { id: crypto.randomUUID(), urlPattern: 'https://flow.google.com/*', selector: '.flow-retention-optin-dialog-panel button', label: 'Cancel', enabled: true, delayEnabled: false, delay: 1, once: true }
        );
      }
    }
    if (existing.extRules && existing.extRules.length > 0) {
      const migrated = migrateExtRules(existing.extRules);
      const merge = { extRules: migrated.length > 0 ? migrated : EXT_DEFAULTS };
      await chrome.storage.local.set(merge);
    } else if (existing.vpnEnabled !== undefined || existing.vpnIds) {
      const oldVpnEnabled = existing.vpnEnabled !== false;
      const oldVpnIds = (existing.vpnIds || []).filter(id => id);
      if (oldVpnIds.length > 0) {
        const migratedRules = EXT_DEFAULTS.map(r => ({ ...r, id: crypto.randomUUID(), extensionIds: [...oldVpnIds] }));
        await chrome.storage.local.set({ extEnabled: oldVpnEnabled, extRules: migratedRules });
        await logMsg('Migrated old VPN settings to new Extension Rules format');
      }
    }
    const merge = {};
    if (existing.autoClickRules) merge.autoClickRules = existing.autoClickRules;
    if (existing.extEnabled === undefined && existing.vpnEnabled === undefined) merge.extEnabled = true;
    if ((!existing.extRules || existing.extRules.length === 0) && (!existing.vpnIds || existing.vpnIds.length === 0)) {
      merge.extRules = EXT_DEFAULTS;
    }
    if (Object.keys(merge).length) await chrome.storage.local.set(merge);
  }
  await syncRedirectRules();
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tabs[0]) {
    chrome.sidePanel.open({ tabId: tabs[0].id }).catch(() => {});
  }
  scanAndSyncExts();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.redirectRules || changes.redirectEnabled) {
    syncRedirectRules();
  }
  if (changes.autoClickRules || changes.autoClickEnabled) {
    notifyFlowMateContentScripts();
    queueAutoClickWatchdog(reconcileAutoClickLoadWatchdogs);
  }
  if (changes.extEnabled || changes.extRules) {
    logMsg(`Extension rules changed in storage.`);
    scanAndSyncExts();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  msg = msg || {};
  if (msg && msg.type === 'autoClickLoadWatchdogTimer') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if (tabId !== null && tabId !== undefined) {
      queueAutoClickWatchdog(() => handleAutoClickLoadTimer(tabId, msg.startedAt));
    }
    return;
  }
  if (msg && msg.type === 'getAutoClickGateState') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    getAutoClickGateState(tabId).then(state => sendResponse(state)).catch(() => sendResponse({ paused: true, aboutFocused: false, targetTabId: null }));
    return true;
  }
  if (msg && msg.action === "getZoom") {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if (tabId) {
      chrome.tabs.getZoom(tabId).then(zoomFactor => {
        sendResponse({ zoomFactor: zoomFactor || 1.0 });
      }).catch(() => {
        sendResponse({ zoomFactor: 1.0 });
      });
      return true;
    }
    sendResponse({ zoomFactor: 1.0 });
    return;
  }
  if (msg.action === "setZoom") {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if (tabId && typeof msg.zoomFactor === 'number') {
      const zoom = Math.max(0.25, Math.min(5.0, msg.zoomFactor));
      chrome.tabs.setZoom(tabId, zoom).then(() => {
        sendResponse({ ok: true, zoomFactor: zoom });
      }).catch(err => {
        sendResponse({ ok: false, error: err?.message });
      });
      return true;
    }
    sendResponse({ ok: false });
    return;
  }
  if (msg.action === "getTabId") {
    sendResponse({ tabId: (sender && sender.tab) ? sender.tab.id : null });
    return;
  }
  if (msg.action === "fetchStylesheet") {
    fetch(msg.url)
      .then(response => response.text())
      .then(text => {
        let absoluteCss = makeCssUrlsAbsolute(text, msg.url);
        sendResponse({ success: true, css: absoluteCss });
      })
      .catch(error => {
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }
  if (msg.type === 'syncRedirect') {
    syncRedirectRules().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'notifyContent') {
    notifyFlowMateContentScripts();
    sendResponse({ ok: true });
  }
  if (msg.type === 'extUpdated') {
    scanAndSyncExts()
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }
  if (msg.type === 'instantVpnToggle') {
    toggleVpnExtensionsInstant()
      .then(r => sendResponse({ ok: true, ...r }))
      .catch(err => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }
  if (msg.type === 'ADD_LOG') {
    logMsg(msg.msg || msg.text || '', msg.level || 'activity').then(() => sendResponse({ ok: true }));
    return true;
  }
});

function makeCssUrlsAbsolute(cssText, baseUrl) {
  return cssText.replace(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g, (match, path) => {
    if (/^(https?:|data:|blob:|mailto:|\/\/)/i.test(path)) return match;
    try {
      const absoluteUrl = new URL(path, baseUrl).href;
      return `url("${absoluteUrl}")`;
    } catch (e) { return match; }
  });
}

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

async function logMsg(msg, level = 'info') {
  try {
    const now = Date.now();
    const timeStr = new Date(now).toLocaleTimeString();
    const entry = {
      id: 'log_' + now + '_' + Math.random().toString(36).substr(2, 5),
      timestamp: now,
      time: timeStr,
      level: (level || 'info').toLowerCase(),
      msg: msg
    };
    const { logs = [] } = await chrome.storage.local.get('logs');
    let list = Array.isArray(logs) ? logs.map(l => typeof l === 'string' ? { id: 'log_' + now, timestamp: now, time: l.substring(1, 9) || timeStr, level: 'info', msg: l.replace(/^\[.*?\]\s*/, '') } : l) : [];
    list = purgeExpiredLogs(list);
    list.push(entry);
    const updated = list.slice(-500);
    await chrome.storage.local.set({ logs: updated });
    chrome.runtime.sendMessage({ type: 'LOG_ENTRY', entry }).catch(() => {});
  } catch {}
}

function matchRedirect(currentUrl, sourceUrl, destUrl) {
  if (!currentUrl || !sourceUrl || !destUrl) return false;
  const curr = currentUrl.trim();
  const src = sourceUrl.trim();
  let dst = destUrl.trim();
  if (!/^https?:\/\//i.test(dst)) dst = 'https://' + dst;

  // Never redirect if already on destination or subpath of destination
  if (curr === dst || curr.startsWith(dst) || (dst.endsWith('/') && curr === dst.slice(0, -1))) {
    return false;
  }

  // Never redirect auth callbacks / accounts endpoints (unless rule explicitly targets auth error or auth endpoint)
  const isAuthError = curr.includes('/fx/api/auth/error') || src.includes('/fx/api/auth/error');
  if (!isAuthError && (curr.includes('/fx/api/auth') || curr.includes('accounts.google.com') || curr.includes('/oauth'))) {
    return false;
  }

  try {
    const parsedCurr = new URL(curr);
    const currHost = parsedCurr.hostname.replace(/^www\./i, '').toLowerCase();
    const currPath = parsedCurr.pathname.replace(/\/+$/, '').toLowerCase();

    let srcHost = '';
    let srcPath = '';
    if (src.includes('://')) {
      const parsedSrc = new URL(src);
      srcHost = parsedSrc.hostname.replace(/^www\./i, '').toLowerCase();
      srcPath = parsedSrc.pathname.replace(/\/+$/, '').toLowerCase();
    } else {
      let cleanSrc = src.replace(/^www\./i, '').toLowerCase();
      if (cleanSrc.includes('/')) {
        const parts = cleanSrc.split('/');
        srcHost = parts[0];
        srcPath = '/' + parts.slice(1).join('/').replace(/\/+$/, '');
      } else {
        srcHost = cleanSrc.replace(/\/+$/, '');
        srcPath = '';
      }
    }

    if (currHost !== srcHost) return false;

    // Special case for labs.google root & fx landing
    if (currHost === 'labs.google' && (srcPath === '' || srcPath === '/' || srcPath === '/fx' || srcPath === '/fx/tools/flow')) {
      return currPath === '' || currPath === '/fx' || currPath === '/fx/tools/flow';
    }

    if (srcPath === '' || srcPath === '/') {
      return currPath === '' || currPath === '/';
    }

    return currPath === srcPath;
  } catch (e) {
    return false;
  }
}

async function checkTabRedirect(tabId, url) {
  if (!url || !url.startsWith('http')) return;
  try {
    const { redirectRules = [], redirectEnabled = true } = await chrome.storage.local.get(['redirectRules', 'redirectEnabled']);
    if (redirectEnabled === false || !redirectRules.length) return;
    for (const r of redirectRules) {
      if (r.enabled && r.sourceUrl && r.destUrl) {
        if (matchRedirect(url, r.sourceUrl, r.destUrl)) {
          let dst = r.destUrl.trim();
          if (!/^https?:\/\//i.test(dst)) dst = 'https://' + dst;
          await logMsg(`Tab ${tabId} navigation fallback redirect: ${url} -> ${dst}`);
          chrome.tabs.update(tabId, { url: dst }).catch(() => {});
          break;
        }
      }
    }
  } catch (e) {}
}

async function scanAndRedirectOpenTabs() {
  try {
    const { redirectRules = [], redirectEnabled = true } = await chrome.storage.local.get(['redirectRules', 'redirectEnabled']);
    if (redirectEnabled === false || !redirectRules.length) return;
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (tab.id && tab.url) {
        checkTabRedirect(tab.id, tab.url);
      }
    }
  } catch (e) {}
}

function buildRuleCondition(src) {
  const trimmed = src.trim();
  if (trimmed.includes('://')) {
    try {
      const urlObj = new URL(trimmed);
      let host = urlObj.hostname;
      if (host.startsWith('www.')) {
        host = host.substring(4);
      }
      const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const path = urlObj.pathname;
      let cleanPath = path.replace(/\/+$/, '');

      if (host === 'labs.google' && (cleanPath === '' || cleanPath === '/' || cleanPath === '/fx' || cleanPath === '/fx/tools/flow')) {
        return {
          regexFilter: `^https?://(www\\.)?labs\\.google(/(fx(/tools/flow)?)?)?/?(\\?.*)?$`,
          resourceTypes: ['main_frame']
        };
      }

      if (cleanPath === '' || cleanPath === '/') {
        return {
          regexFilter: `^https?://(www\\.)?${escapedHost}/?(\\?.*)?$`,
          resourceTypes: ['main_frame']
        };
      }
      const escapedPath = cleanPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return {
        regexFilter: `^https?://(www\\.)?${escapedHost}${escapedPath}/?(\\?.*)?$`,
        resourceTypes: ['main_frame']
      };
    } catch (e) {
      const base = trimmed.replace(/\/+$/, '');
      return {
        urlFilter: `|${base}^`,
        resourceTypes: ['main_frame']
      };
    }
  }

  let cleanSrc = trimmed.replace(/\/+$/, '');
  if (cleanSrc.startsWith('www.')) {
    cleanSrc = cleanSrc.substring(4);
  }
  if (!cleanSrc.includes('/')) {
    const escapedHost = cleanSrc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escapedHost === 'labs\\.google') {
      return {
        regexFilter: `^https?://(www\\.)?labs\\.google(/(fx)?)?/?(\\?.*)?$`,
        resourceTypes: ['main_frame']
      };
    }
    return {
      regexFilter: `^https?://(www\\.)?${escapedHost}/?(\\?.*)?$`,
      resourceTypes: ['main_frame']
    };
  }

  const [h, ...pParts] = cleanSrc.split('/');
  const p = '/' + pParts.join('/');
  const escapedHost = h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cleanP = p.replace(/\/+$/, '');
  if (escapedHost === 'labs\\.google' && (cleanP === '' || cleanP === '/fx' || cleanP === '/fx/tools/flow')) {
    return {
      regexFilter: `^https?://(www\\.)?labs\\.google(/(fx(/tools/flow)?)?)?/?(\\?.*)?$`,
      resourceTypes: ['main_frame']
    };
  }
  const escapedPath = cleanP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    regexFilter: `^https?://(www\\.)?${escapedHost}${escapedPath}/?(\\?.*)?$`,
    resourceTypes: ['main_frame']
  };
}

let isSyncingRedirectRules = false;
let pendingSyncRedirect = false;

async function syncRedirectRules() {
  if (isSyncingRedirectRules) {
    pendingSyncRedirect = true;
    return;
  }
  isSyncingRedirectRules = true;
  try {
    do {
      pendingSyncRedirect = false;
      const { redirectRules, redirectEnabled } = await chrome.storage.local.get(['redirectRules', 'redirectEnabled']);
      const rules = redirectRules || [];
      const enabled = redirectEnabled !== false;

      // 1. Get existing DNR dynamic rules
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const existingIds = existing.map(r => r.id);

      let netRules = [];
      if (enabled && rules.length > 0) {
        // 2. Prepare active rules
        const active = rules.filter(r => r.enabled && r.sourceUrl && r.destUrl);
        netRules = active.map((r, i) => {
          const src = r.sourceUrl.trim();
          let dst = r.destUrl.trim();
          if (!/^https?:\/\//i.test(dst)) {
            dst = 'https://' + dst;
          }
          return {
            id: i + 1,
            priority: 1,
            action: { type: 'redirect', redirect: { url: dst } },
            condition: buildRuleCondition(src)
          };
        });
      }

      // 3. Atomically update dynamic rules to prevent collisions
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: existingIds,
        addRules: netRules
      });

      if (netRules.length > 0) {
        await logMsg(`Redirect synced: ${netRules.length} active rules (${existingIds.length} old removed). ${netRules.map(r => r.condition.regexFilter || r.condition.urlFilter).join(', ')}`);
      } else {
        await logMsg(`Redirect rules disabled or empty. Removed ${existingIds.length} existing rules.`);
      }
    } while (pendingSyncRedirect);

    // Also check open tabs to redirect any currently matching open pages
    scanAndRedirectOpenTabs();
  } catch (err) {
    await logMsg(`Redirect sync ERROR: ${err.message}`);
    console.error('OmniAI: sync redirect error', err);
  } finally {
    isSyncingRedirectRules = false;
  }
}

async function notifyFlowMateContentScripts() {
  try {
    await broadcastAutoClickGate();
    const tabs = await chrome.tabs.query({});
    await Promise.all(tabs.map(tab => {
      if (!tab || tab.id === undefined || tab.id === null) return Promise.resolve();
      return chrome.tabs.sendMessage(tab.id, { type: 'rulesUpdated' }).catch(() => {});
    }));
  } catch (e) {}
}

async function scanAndSyncExts() {
  const { extEnabled = true, extRules = [], deactivatedExtIds = [], manualVpnDisabled = false } = await chrome.storage.local.get(['extEnabled', 'extRules', 'deactivatedExtIds', 'manualVpnDisabled']);
  if (manualVpnDisabled) return;
  if (extEnabled === false) {
    await logMsg(`Extension Rules disabled: Re-enabling only the VPNs we turned off...`);
    await restoreOwnedForMasterOff();
    return;
  }
  if (!extRules || extRules.length === 0) {
    // No rules left, but something may still be ours. Restoring is the only thing
    // that can release it — returning here used to strand it forever.
    await checkAndRestoreDeactivatedExts();
    return;
  }
  await logMsg(`Checking the focused tab against extension rules...`);
  // Only the tab in front may switch an extension off (see tabOwnsFocus). Walking
  // every open tab meant a restricted page sitting in the background turned the VPN
  // off while the user was reading something else entirely.
  const focused = await getFocusedTab();
  if (focused && focused.url) {
    await applyExtRules(focused.url, extRules, { requireFocus: true, tabId: focused.id });
  }
  await checkAndRestoreDeactivatedExts();
}

async function applyExtForUrl(url, opts = {}) {
  const { extEnabled = true, extRules = [] } = await chrome.storage.local.get(['extEnabled', 'extRules']);
  if (extEnabled === false) {
    await restoreOwnedForMasterOff();
    return;
  }
  if (!extRules || extRules.length === 0) return;
  await applyExtRules(url, extRules, opts);
  await checkAndRestoreDeactivatedExts();
}

async function applyExtForTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab && tab.url) await applyExtForUrl(tab.url, { requireFocus: true, tabId });
  } catch {}
}

function matchExtUrl(tabUrl, ruleUrl) {
  if (!tabUrl || !ruleUrl) return false;
  let target = tabUrl.trim();
  let pattern = ruleUrl.trim();
  if (!pattern) return false;

  if (pattern.includes('*')) {
    let wildcardPattern = pattern;
    if (!/^https?:\/\//i.test(wildcardPattern)) wildcardPattern = 'https://' + wildcardPattern;
    const escaped = wildcardPattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp('^' + escaped + '$', 'i');
    if (regex.test(target)) return true;
  }

  try {
    let normPattern = pattern;
    if (!/^https?:\/\//i.test(normPattern)) {
      normPattern = 'https://' + normPattern;
    }
    const patternObj = new URL(normPattern);
    const targetObj = new URL(target);

    const patternHost = patternObj.hostname.toLowerCase();
    const targetHost = targetObj.hostname.toLowerCase();

    const hostMatched = targetHost === patternHost ||
                        targetHost.endsWith('.' + patternHost) ||
                        patternHost.endsWith('.' + targetHost);

    if (hostMatched) {
      if (patternObj.pathname === '/' || patternObj.pathname === '' || patternHost === 'accounts.google.com' || patternHost === 'studio.youtube.com') {
        return true;
      }
      const cleanPatternPath = patternObj.pathname.replace(/\/+$/, '');
      if (!cleanPatternPath || targetObj.pathname.startsWith(cleanPatternPath)) {
        return true;
      }
      return true;
    }
  } catch {}

  let prefixPattern = pattern;
  if (!/^https?:\/\//i.test(prefixPattern)) {
    prefixPattern = 'https://' + prefixPattern;
  }
  if (target.toLowerCase().startsWith(prefixPattern.toLowerCase())) return true;

  return false;
}

// Every change to `deactivatedExtIds` goes through this chain. MV3 event handlers
// await between reading the list and writing it back; two tab events could both
// read [] and the later write would silently drop the earlier claim.
let extOwnershipChain = Promise.resolve();
function withExtOwnershipLock(fn) {
  const run = extOwnershipChain.then(fn, fn);
  extOwnershipChain = run.catch(() => {});
  return run;
}

// ===== ONLY TOUCH WHAT WE TURNED OFF =====
// Rule: a VPN that was already OFF before we got involved is left alone. A VPN that
// was ON gets turned off for the page, and only that one is turned back on later.
//
// The previous code called setEnabled(id, false) on every id in the rule and then
// re-enabled the whole lot, so an extension the user had switched off by hand came
// back to life after visiting accounts.google.com. It also had no idea whether a
// VPN was on to begin with. Both are fixed by recording, per extension, the state we
// found it in — `deactivatedExtIds` now only ever contains extensions WE turned off.
async function isExtEnabled(id) {
  try {
    const info = await chrome.management.get(id);
    return !!(info && info.enabled);
  } catch (e) {
    return null; // not installed / cannot read — treat as "unknown, do not touch"
  }
}

// Urban VPN is opt-in: only target it when the user switched it on in the panel.
async function getRuleExtensionIds(rule) {
  const ids = (rule.extensionIds || []).filter(id => id !== URBAN_VPN_EXT_ID);
  const { urbanVpnAutoDisable = false } = await chrome.storage.local.get('urbanVpnAutoDisable');
  if (urbanVpnAutoDisable === true && (rule.extensionIds || []).includes(URBAN_VPN_EXT_ID)) {
    ids.push(URBAN_VPN_EXT_ID);
  }
  return ids;
}

async function applyExtRulesLocked(url, extRules, opts = {}) {
  if (!url) return;
  const matched = extRules.filter(r => {
    const urls = getRuleUrls(r);
    return urls.some(u => u && matchExtUrl(url, u));
  });
  if (matched.length === 0) return;

  // A 'disable' rule is about the page the user is LOOKING at. Chrome fires
  // onUpdated for every tab, so a restricted page opened in the background used to
  // switch the VPN off while the user was reading something else. Callers that know
  // which tab they are reporting pass `requireFocus`; a background tab is skipped.
  const focusOk = opts.requireFocus ? await tabOwnsFocus(opts.tabId) : true;

  for (const rule of matched) {
    const isDisable = rule.action === 'disable';
    if (isDisable && !focusOk) {
      await logMsg(`Skip disable rule for ${url.substring(0, 60)}...: that tab is not in focus`, 'activity');
      continue;
    }
    await logMsg(`Ext rule matched! URL: ${url.substring(0, 70)}... Rule action: ${rule.action}`, 'activity');

    const targetIds = await getRuleExtensionIds(rule);

    if (isDisable) {
      const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
      const owned = new Set(deactivatedExtIds);

      for (const id of targetIds) {
        // Already ours from an earlier page? Nothing to do.
        if (owned.has(id)) continue;

        const wasEnabled = await isExtEnabled(id);
        if (wasEnabled === null) {
          await logMsg(`Skip ${id}: not installed or unreadable`, 'activity');
          continue;
        }
        if (wasEnabled === false) {
          // Proton is the one exception: the standing rule says it comes back ON
          // when you leave a restricted page, so an already-off Proton is claimed
          // (no setEnabled call, it is already off) instead of being forgotten.
          if (id === PROTON_VPN_EXT_ID) {
            owned.add(id);
            await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
            await logMsg(`Proton was already OFF — claimed it so it comes back ON when this page is left`, 'activity');
            continue;
          }
          // It was off before we arrived. Leave it off and do NOT claim ownership,
          // so nothing will switch it on later.
          await logMsg(`Skip ${id}: already OFF before the rule ran — leaving it alone`, 'activity');
          continue;
        }

        // Claim BEFORE switching off. If this worker dies between the two calls the
        // worst case is that we own an extension that is still ON — restore finds it
        // already on and drops the claim. The other order leaves a real disable with
        // no record of it, and then nothing can ever turn that extension back on.
        owned.add(id);
        await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });

        try {
          await chrome.management.setEnabled(id, false);
          await logMsg(`Turned OFF ${id} for ${url} (it was ON)`, 'activity');
        } catch (err) {
          owned.delete(id);
          await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
          await logMsg(`FAIL: could not turn off ${id}. ${err.message}`, 'error');
        }
      }

      await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });

      // Schedule 30-second check timer (both setTimeout and chrome.alarms for service worker reliability)
      setTimeout(() => {
        checkAndRestoreDeactivatedExts();
      }, 30000);
      chrome.alarms.create('checkVpnRestoreTimer', { delayInMinutes: 0.5 });
    } else {
      // An "enable" rule is an explicit instruction, so it turns things on even if
      // they were off — but anything it turns on stops being ours to restore.
      const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
      const owned = new Set(deactivatedExtIds);
      for (const id of targetIds) {
        try {
          await chrome.management.setEnabled(id, true);
          owned.delete(id);
          await logMsg(`Turned ON ${id} by enable rule`, 'activity');
        } catch (err) {
          await logMsg(`FAIL: could not turn on ${id}. ${err.message}`, 'error');
        }
      }
      await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
    }
  }
}

async function applyExtRules(url, extRules, opts = {}) {
  return withExtOwnershipLock(() => applyExtRulesLocked(url, extRules, opts));
}

// Does this tab own the focus right now? Read through the same focused-window
// lookup the restore path uses, so "in focus" means one thing everywhere.
async function tabOwnsFocus(tabId) {
  if (tabId === undefined || tabId === null) return false;
  const focused = await getFocusedTab();
  return !!(focused && focused.id === tabId);
}

// The restore decision is about the tab the user is LOOKING at. `currentWindow`
// can keep resolving to the window with the watched tab after focus moved to a
// different Chrome window or a different application, which left the VPN off
// while no watched tab was in focus. getFocusedTab() reads the focused window
// explicitly and returns null when no Chrome window is focused.
async function focusMatchesDisableRule(disableRules) {
  const focusedTab = await getFocusedTab();
  const matched = !!(focusedTab && focusedTab.url && disableRules.some(rule =>
    getRuleUrls(rule).some(u => u && matchExtUrl(focusedTab.url, u))));
  return { focusedTab, matched };
}

async function checkAndRestoreDeactivatedExtsLocked() {
  try {
    const { extEnabled = true, extRules = [], deactivatedExtIds = [], manualVpnDisabled = false } = await chrome.storage.local.get(['extEnabled', 'extRules', 'deactivatedExtIds', 'manualVpnDisabled']);
    if (manualVpnDisabled || extEnabled === false || !deactivatedExtIds || deactivatedExtIds.length === 0) {
      return;
    }

    // Only extensions WE turned off are in deactivatedExtIds, so this list is exactly
    // what may be turned back on. Anything that was already off never entered it.
    const disableRules = extRules.filter(r => r.action === 'disable' && getRuleUrls(r).some(u => u && u.trim()));
    if (disableRules.length === 0) {
      await restoreExtsLocked(deactivatedExtIds);
      return;
    }

    const { focusedTab, matched } = await focusMatchesDisableRule(disableRules);
    if (!matched) {
      await logMsg(`Focused tab (${focusedTab?.url?.substring(0, 50) || 'no focused window'}) is not a 'disable' rule website. Restoring ${deactivatedExtIds.length} extension(s)...`, 'activity');
      await restoreExtsLocked(deactivatedExtIds);
    }
  } catch (err) {
    console.error("Error in checkAndRestoreDeactivatedExts:", err);
  }
}

// The ownership read and the restore must share the lock with the rule pass that
// claims a VPN. Unlocked, a check could read [] before a queued disable landed and
// skip the restore until the alarm — or race a newer claim and clear it while the
// extension is still off, which orphans it forever.
async function checkAndRestoreDeactivatedExts() {
  return withExtOwnershipLock(() => checkAndRestoreDeactivatedExtsLocked());
}

// ===== PROTON VPN IS ON BY DEFAULT =====
// Runs at every Chrome launch (and on install/update). Proton is the one extension
// with a standing rule: it is ON unless a restricted page is the tab in focus, so an
// install found switched off is a defect, not a preference. Chrome cannot say who
// switched it off (chrome.management exposes only the current state), which is why
// this checks the state itself instead of trusting deactivatedExtIds.
async function ensureProtonOnLocked() {
  const { extEnabled = true, manualVpnDisabled = false } = await chrome.storage.local.get(['extEnabled', 'manualVpnDisabled']);
  if (extEnabled === false || manualVpnDisabled) {
    // The panel switches mean "stop managing extensions". They are the user's own
    // decision and outrank the default.
    await logMsg('Proton launch check skipped: extension control is switched off in the panel', 'activity');
    return { skipped: true };
  }

  const state = await isExtEnabled(PROTON_VPN_EXT_ID);
  if (state === null) {
    await logMsg('Proton launch check skipped: Proton VPN is not installed in this profile', 'activity');
    return { missing: true };
  }
  if (state === true) return { alreadyOn: true };

  // A restricted page in front is the one case where Proton is allowed to be off.
  const { extRules = [] } = await chrome.storage.local.get('extRules');
  const disableRules = (extRules || []).filter(r => r.action === 'disable');
  const { matched } = await focusMatchesDisableRule(disableRules);
  if (matched) {
    // Keep the ownership record even though no setEnabled call is needed here.
    // Without it a Proton that was already off at launch stays off forever when
    // the focus moves to an ordinary page: the restore pass only releases IDs
    // we have claimed. This matches the rule pass, which claims an already-off
    // Proton for exactly the same reason.
    const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
    const owned = new Set(Array.isArray(deactivatedExtIds) ? deactivatedExtIds : []);
    if (!owned.has(PROTON_VPN_EXT_ID)) {
      owned.add(PROTON_VPN_EXT_ID);
      await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
    }
    await logMsg('Proton is off and a restricted page is in focus — claimed it so leaving the page restores it', 'activity');
    return { watched: true };
  }

  try {
    await chrome.management.setEnabled(PROTON_VPN_EXT_ID, true);
  } catch (err) {
    await logMsg(`FAIL: could not turn Proton VPN on at launch. ${err.message}`, 'error');
  }

  const nowOn = await isExtEnabled(PROTON_VPN_EXT_ID);
  const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
  const owned = new Set(Array.isArray(deactivatedExtIds) ? deactivatedExtIds : []);

  if (nowOn === true) {
    if (owned.has(PROTON_VPN_EXT_ID)) {
      owned.delete(PROTON_VPN_EXT_ID);
      await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
    }
    await logMsg('Proton VPN was OFF at launch — turned it back ON', 'activity');
    return { turnedOn: true };
  }

  // Still off after a successful-looking call. Keep a claim so the 30-second check
  // retries instead of forgetting about it (the 4.25.2 orphan).
  owned.add(PROTON_VPN_EXT_ID);
  await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
  await logMsg('Proton VPN is still OFF after setEnabled(true) — keeping a claim so the next check retries', 'error');
  return { turnedOn: false };
}

async function ensureProtonOn() {
  return withExtOwnershipLock(() => ensureProtonOnLocked());
}

// Turns `ids` back on and returns the subset of `ownedIds` that is STILL off.
// A claim is dropped only once Chrome confirms the extension is on again. Clearing
// the whole list after a failed call is how a VPN gets orphaned: it stays disabled,
// we forget we did it, and every later rule match logs "already OFF" forever.
async function enableExtsAndKeepFailures(ids, ownedIds) {
  const owned = new Set(ownedIds || []);
  const stillOff = [];
  for (const id of ids) {
    let nowOn = null;
    try {
      await chrome.management.setEnabled(id, true);
      nowOn = await isExtEnabled(id);
    } catch (err) {
      await logMsg(`FAIL: could not turn on ${id}. ${err.message}`, 'error');
      nowOn = await isExtEnabled(id);
    }
    if (nowOn === null) {
      // Uninstalled or unreadable. There is nothing left to restore, so do not keep
      // the claim forever — it would fail on every future pass.
      await logMsg(`Drop ${id}: not installed any more — nothing to restore`, 'activity');
      continue;
    }
    if (nowOn === true) {
      if (owned.has(id)) {
        await logMsg(`Auto-Restore SUCCESS: turned extension ${id} back ON (we had turned it off)`, 'activity');
      }
      continue;
    }
    if (owned.has(id)) {
      stillOff.push(id);
      await logMsg(`Auto-Restore FAIL for ${id}: still OFF after setEnabled(true) — keeping the claim so the next check retries`, 'error');
    }
  }
  return stillOff;
}

// Master switch OFF only releases what we own. It must never switch on a VPN the
// user disabled by hand just because that id appears in a rule.
async function restoreOwnedForMasterOffLocked() {
  const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
  const owned = Array.isArray(deactivatedExtIds) ? deactivatedExtIds : [];
  const stillOwned = await enableExtsAndKeepFailures(owned, owned);
  await chrome.storage.local.set({ deactivatedExtIds: stillOwned });
  if (stillOwned.length === 0) chrome.alarms.clear('checkVpnRestoreTimer').catch(() => {});
  return stillOwned;
}

async function restoreOwnedForMasterOff() {
  return withExtOwnershipLock(() => restoreOwnedForMasterOffLocked());
}

async function getInstantVpnTargetIds() {
  const { instantVpnExtIds = [], extRules = [] } = await chrome.storage.local.get(['instantVpnExtIds', 'extRules']);
  const ids = new Set();
  if (Array.isArray(instantVpnExtIds) && instantVpnExtIds.length > 0) {
    instantVpnExtIds.forEach(id => ids.add(id));
  } else {
    (extRules || []).forEach(r => (r.extensionIds || []).forEach(id => ids.add(id)));
  }
  return ids;
}

// The header's instant toggle must run under the same lock as the rule engine,
// otherwise its whole-array write can erase a claim made a moment earlier.
async function toggleVpnExtensionsInstantLocked() {
  const targetIds = await getInstantVpnTargetIds();
  if (targetIds.size === 0) return { ok: false, reason: 'no-targets', turnedOff: 0, turnedOn: 0, owned: [] };

  const states = new Map();
  for (const id of targetIds) {
    const state = await isExtEnabled(id);
    if (state !== null) states.set(id, state);
  }
  const anyEnabled = Array.from(states.values()).some(Boolean);
  const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
  const owned = new Set(Array.isArray(deactivatedExtIds) ? deactivatedExtIds : []);

  if (anyEnabled) {
    // Claim each extension only after confirming we are the one turning it off.
    // An extension that was already off is left alone and never added to the list.
    const toDisable = Array.from(states.entries()).filter(([, on]) => on).map(([id]) => id);
    let turnedOff = 0;
    for (const id of toDisable) {
      if (owned.has(id)) continue;
      owned.add(id);
      await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
      try {
        await chrome.management.setEnabled(id, false);
        turnedOff++;
        await logMsg(`Instant Toggle: turned OFF ${id}`, 'activity');
      } catch (err) {
        owned.delete(id);
        await chrome.storage.local.set({ deactivatedExtIds: Array.from(owned) });
        await logMsg(`Instant Toggle: FAIL turning off ${id}. ${err.message}`, 'error');
      }
    }
    await chrome.storage.local.set({ manualVpnDisabled: true, deactivatedExtIds: Array.from(owned) });
    return { ok: true, turnedOff, turnedOn: 0, owned: Array.from(owned) };
  }

  // All targets are off. Enable them, but keep the claim on any that stay off.
  const idsToEnable = Array.from(states.keys());
  const stillOwned = await enableExtsAndKeepFailures(idsToEnable, Array.from(owned));
  await chrome.storage.local.set({ manualVpnDisabled: false, deactivatedExtIds: stillOwned });
  if (stillOwned.length === 0) chrome.alarms.clear('checkVpnRestoreTimer').catch(() => {});
  const turnedOn = idsToEnable.length - stillOwned.length;
  await logMsg(`Instant Toggle: turned ON ${turnedOn} extension(s); ${stillOwned.length} still held for retry`, 'activity');
  return { ok: true, turnedOff: 0, turnedOn, owned: stillOwned };
}

async function toggleVpnExtensionsInstant() {
  return withExtOwnershipLock(() => toggleVpnExtensionsInstantLocked());
}

async function restoreExtsLocked(extIds) {
  // Re-read inside the lock: a claim made while the caller was waiting must survive.
  const { deactivatedExtIds = [] } = await chrome.storage.local.get('deactivatedExtIds');
  const owned = Array.isArray(deactivatedExtIds) ? deactivatedExtIds : [];
  const requested = Array.isArray(extIds) && extIds.length ? extIds : owned;
  const ids = requested.filter(id => owned.includes(id));
  const stillOff = await enableExtsAndKeepFailures(ids, owned);
  const stillOwned = owned.filter(id => stillOff.includes(id));
  await chrome.storage.local.set({ deactivatedExtIds: stillOwned });
  if (stillOwned.length === 0) chrome.alarms.clear('checkVpnRestoreTimer').catch(() => {});
  return stillOwned;
}

async function restoreExts(extIds) {
  return withExtOwnershipLock(() => restoreExtsLocked(extIds));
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
  'scrollBottomEnabled', 'claudeEnterDisable', 'qwenCustomColors',
  'scrollZoomEnabled', 'scrollZoomSpeed', 'ytShortcutsEnabled',
  'seekVolumeSites', 'fishAudioEnabled',
  'hotkeyDuplicateEnabled', 'copyCount', 'copyDirection',
  'copySkip', 'copyTrim', 'copyGaps', 'copyIncludeUser',
  'copyAutoDownload', 'quietTime', 'gapTime', 'autoFetchUniversal'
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

async function checkUniversalSettingsSync(force = false) {
  try {
    const { autoFetchUniversal = true, lastUniversalSyncTime = 0, lastUniversalSettingsHash = '' } = await chrome.storage.sync.get(['autoFetchUniversal', 'lastUniversalSyncTime', 'lastUniversalSettingsHash']);
    if (!force && !autoFetchUniversal) return;

    const fileResult = await fetchSettingsJsonFile();
    if (!fileResult || !fileResult.data) return;

    const fileHash = simpleHash(fileResult.rawText);
    const normalized = normalizeUniversalSettings(fileResult.data);
    if (!normalized) return;

    const jsonTime = normalized.lastUpdated || 0;
    if (force || jsonTime > lastUniversalSyncTime || fileHash !== lastUniversalSettingsHash) {
      if (normalized.local && Object.keys(normalized.local).length > 0) {
        await chrome.storage.local.set(normalized.local);
        if (normalized.local.redirectRules || normalized.local.redirectEnabled !== undefined) {
          await syncRedirectRules();
        }
        if (normalized.local.extRules || normalized.local.extEnabled !== undefined) {
          await scanAndSyncExts();
        }
        if (normalized.local.autoClickRules || normalized.local.autoClickEnabled !== undefined) {
          notifyFlowMateContentScripts();
        }
      }
      if (normalized.sync && Object.keys(normalized.sync).length > 0) {
        const syncToSet = { ...normalized.sync };
        if (!force) delete syncToSet.autoFetchUniversal;
        syncToSet.lastUniversalSyncTime = jsonTime || Date.now();
        syncToSet.lastUniversalSettingsHash = fileHash;
        await chrome.storage.sync.set(syncToSet);
      }
      chrome.runtime.sendMessage({ type: 'UNIVERSAL_SETTINGS_SYNCED' }).catch(() => {});
    }
  } catch (e) {
    console.error('Universal settings sync error in background:', e);
  }
}

// ===== PROFILE SYNC (cross-profile settings sharing) =====
// Replaces the legacy extension-folder polling below, which could not work: it read
// chrome-extension://<id>/settings.json but settings were written to a separately
// picked file, so the two paths never agreed — and Chrome caches extension-file reads.
// It also ran on a 3s setInterval in the service worker, which MV3 kills after ~30s
// idle, so it barely ran at all. Worse, it would apply a STALE file over live settings.

// Pull on browser startup — this is the "on Chrome reload" sync point.
chrome.runtime.onStartup.addListener(() => {
  try { ProfileSync.syncNow(false); } catch (e) {}
});

// Also pull whenever the worker wakes for any other reason.
try { ProfileSync.syncNow(false); } catch (e) {}

// Rules changed by a profile-sync pull need the same activation a manual sync gets.
chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === 'PROFILE_SYNC_RULES_CHANGED') {
    try { syncRedirectRules(); } catch (e) {}
    try { scanAndSyncExts(); } catch (e) {}
    try { notifyFlowMateContentScripts(); } catch (e) {}
  }
  return false;
});

// Auto-migrate old google accountchooser rule URLs in storage
chrome.storage.local.get(['extRules']).then(async (res) => {
  if (res.extRules && res.extRules.length > 0) {
    let updated = false;
    res.extRules.forEach(r => {
      if (r.url && r.url.includes('accounts.google.com/v3/signin/accountchooser')) {
        r.url = 'https://accounts.google.com/';
        updated = true;
      }
    });
    if (updated) {
      await chrome.storage.local.set({ extRules: res.extRules });
    }
  }
});

// 4. Token & Cost Consumption Analytics Message Handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'RECORD_TOKEN_USAGE') {
    const { model, modelName, promptChars, responseChars, inputTokens, outputTokens } = message.data || {};
    if (!model) return;

    chrome.storage.local.get(['tokenAnalyticsData'], (res) => {
      const analytics = res.tokenAnalyticsData || {
        history: [],
        totals: { promptTokens: 0, responseTokens: 0, totalTokens: 0, estimatedCost: 0 }
      };

      const now = Date.now();
      const todayStr = new Date(now).toISOString().split('T')[0];

      // Cost estimation factors (per 1k tokens)
      const costRates = {
        claude: { input: 0.003, output: 0.015 },
        chatgpt: { input: 0.0025, output: 0.01 },
        deepseek: { input: 0.00014, output: 0.00028 },
        gemini: { input: 0.00125, output: 0.005 },
        qwen: { input: 0.0005, output: 0.002 }
      };
      
      const rate = costRates[model] || { input: 0.002, output: 0.008 };
      const inCost = (inputTokens / 1000) * rate.input;
      const outCost = (outputTokens / 1000) * rate.output;
      const sessionCost = inCost + outCost;

      const record = {
        id: crypto.randomUUID(),
        timestamp: now,
        date: todayStr,
        model: model,
        modelName: modelName || model,
        promptChars: promptChars || 0,
        responseChars: responseChars || 0,
        inputTokens: inputTokens || 0,
        outputTokens: outputTokens || 0,
        totalTokens: (inputTokens || 0) + (outputTokens || 0),
        cost: sessionCost
      };

      analytics.history.unshift(record);
      // Keep max 500 records
      if (analytics.history.length > 500) analytics.history.pop();

      analytics.totals.promptTokens += record.inputTokens;
      analytics.totals.responseTokens += record.outputTokens;
      analytics.totals.totalTokens += record.totalTokens;
      analytics.totals.estimatedCost += sessionCost;

      chrome.storage.local.set({ tokenAnalyticsData: analytics }, () => {
        chrome.runtime.sendMessage({ type: 'TOKEN_ANALYTICS_UPDATED', analytics }).catch(() => {});
        sendResponse({ success: true, record });
      });
    });
    return true;
  }

  if (message && message.type === 'OPEN_BACKGROUND_TAB') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    const rawUrl = typeof message.url === 'string' ? message.url.trim() : '';
    let url = null;
    try { url = new URL(rawUrl); } catch (e) {}
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || tabId === null || tabId === undefined) {
      sendResponse({ ok: false, error: 'Invalid background tab request' });
      return true;
    }
    const createProperties = {
      url: url.href,
      active: false,
      openerTabId: tabId
    };
    if (sender.tab && typeof sender.tab.index === 'number') {
      createProperties.index = sender.tab.index + 1;
    }
    chrome.tabs.create(createProperties).then(newTab => {
      sendResponse({ ok: true, tabId: newTab && newTab.id });
    }).catch(error => {
      logMsg(`Background tab open failed: ${error.message}`, 'error');
      sendResponse({ ok: false, error: error.message });
    });
    return true;
  }

  if (message && message.type === 'BACKGROUND_TAB_READY') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if (tabId !== null && tabId !== undefined) replaySpaBackgroundClick(tabId).catch(() => {});
    return;
  }

  if (message && message.type === 'OPEN_SPA_BACKGROUND_TAB') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    const rawUrl = typeof message.url === 'string' ? message.url.trim() : '';
    const signature = message.signature || {};
    let url = null;
    try { url = new URL(rawUrl); } catch (e) {}
    const text = typeof signature.text === 'string' ? signature.text.trim().slice(0, 300) : '';
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || tabId === null || tabId === undefined || !text) {
      sendResponse({ ok: false, error: 'Invalid background replay request' });
      return true;
    }
    const safeSignature = {
      selector: typeof signature.selector === 'string' ? signature.selector.slice(0, 2000) : '',
      text,
      tagName: typeof signature.tagName === 'string' ? signature.tagName.slice(0, 40) : '*',
      role: typeof signature.role === 'string' ? signature.role.slice(0, 80) : ''
    };
    const createProperties = {
      url: url.href,
      active: false,
      openerTabId: tabId
    };
    if (sender.tab && typeof sender.tab.index === 'number') {
      createProperties.index = sender.tab.index + 1;
    }
    chrome.tabs.create(createProperties).then(async newTab => {
      if (!newTab || newTab.id === undefined || newTab.id === null) throw new Error('Background replay tab was not created');
      await writeSpaBackgroundReplay(newTab.id, {
        signature: safeSignature,
        sourceUrl: url.href,
        createdAt: Date.now()
      });
      await new Promise(resolve => setTimeout(resolve, 300));
      const createdTab = await chrome.tabs.get(newTab.id).catch(() => null);
      if (createdTab && createdTab.status === 'complete') await replaySpaBackgroundClick(newTab.id);
      sendResponse({ ok: true, tabId: newTab.id });
    }).catch(error => {
      logMsg(`Background replay tab open failed: ${error.message}`, 'error');
      sendResponse({ ok: false, error: error.message });
    });
    return true;
  }

  // ===== DUPLICATE TAB SHORTCUT HANDLER =====
  if (message && message.type === 'DUPLICATE_TAB') {
    if (sender && sender.tab && sender.tab.id) {
      const activeTabId = sender.tab.id;
      chrome.tabs.duplicate(activeTabId, (newTab) => {
        if (newTab) {
          // Keep focus on the active tab so user can spam Ctrl+Alt+D!
          chrome.tabs.update(activeTabId, { active: true }).catch(() => {});
        }
      });
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: 'No active tab sender' });
    }
    return true;
  }
});

// Initial sync on service worker wake-up
syncRedirectRules();

