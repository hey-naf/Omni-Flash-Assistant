// ============================================================================
// PROFILE SYNC — share settings between Chrome profiles via ONE file on disk.
//
// Chrome hard-isolates profiles: an extension in profile 3 cannot see profile 5's
// storage. So the only transport is a file outside the browser. This module uses
// the File System Access API, and — this is the important part — it READS AND
// WRITES THROUGH THE SAME DIRECTORY HANDLE.
//
// Why that matters: the previous attempt (v2.4.0) read via
// `fetch(chrome.runtime.getURL('settings.json'))` but wrote via a separate file
// picker. Two different paths, so they could never agree — plus Chrome caches
// extension-resource reads, so even the right path would have served stale bytes.
// One handle for both directions removes both failure modes.
//
// Stage 1 conflict rule: whole-file, last write wins, but we always pull first so
// a write can never silently discard someone else's newer change.
// ============================================================================

// Assigned to `self` (not declared with const) so this file can be loaded by BOTH
// the side panel (via <script>) and the service worker (via importScripts) without
// a redeclaration error on the second load.
self.ProfileSync = (() => {
  const DB_NAME = 'OmniProfileSyncDB';
  const STORE = 'handles';
  const HANDLE_KEY = 'sharedDir';
  const FILE_NAME = 'omniai-profile-sync.json';

  let dirHandle = null;        // in-memory cache of the chosen directory
  let pollTimer = null;
  let pushTimer = null;
  let busy = false;            // prevents overlapping sync runs
  let lastStatus = 'Not linked';
  let lastApplyAt = 0;         // when we last wrote REMOTE settings into storage

  // Echo guard. Applying remote settings changes chrome.storage, which would fire the
  // storage watcher, which would push, which the next profile would apply... an endless
  // write loop between profiles. So anything that lands right after an apply is ignored.
  function wasRecentlyApplied(withinMs = 4000) {
    return lastApplyAt > 0 && (Date.now() - lastApplyAt) < withinMs;
  }

  // ---------- tiny IndexedDB helper (also readable from the service worker) ----------
  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        if (!e.target.result.objectStoreNames.contains(STORE)) {
          e.target.result.createObjectStore(STORE);
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e);
    });
  }

  async function saveHandle(handle) {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  async function loadHandle() {
    if (dirHandle) return dirHandle;
    try {
      const db = await openDB();
      dirHandle = await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) { dirHandle = null; }
    return dirHandle;
  }

  // ---------- per-profile identity + switch (chrome.storage.local = never shared) ----------
  async function getProfileId() {
    const { profileSyncId } = await chrome.storage.local.get({ profileSyncId: '' });
    if (profileSyncId) return profileSyncId;
    const id = 'p-' + Math.random().toString(36).slice(2, 8);
    await chrome.storage.local.set({ profileSyncId: id });
    return id;
  }

  async function isEnabled() {
    const { profileSyncEnabled } = await chrome.storage.local.get({ profileSyncEnabled: false });
    return profileSyncEnabled === true;
  }

  async function setStatus(text) {
    lastStatus = text;
    try { await chrome.storage.local.set({ profileSyncStatus: text }); } catch (e) {}
    // `document` is absent in the service worker — storage above is the shared source.
    try {
      if (typeof document !== 'undefined') {
        const el = document.getElementById('profile-sync-status');
        if (el) el.textContent = text;
      }
    } catch (e) {}
  }

  function getStatus() { return lastStatus; }

  // ---------- permission ----------
  async function ensurePermission(interactive) {
    const h = await loadHandle();
    if (!h) return { ok: false, reason: 'no-folder' };
    const opts = { mode: 'readwrite' };
    try {
      let state = await h.queryPermission(opts);
      if (state === 'granted') return { ok: true };
      if (!interactive) return { ok: false, reason: 'needs-reconnect' };
      state = await h.requestPermission(opts);
      return state === 'granted' ? { ok: true } : { ok: false, reason: 'denied' };
    } catch (e) {
      return { ok: false, reason: 'error', error: e.message };
    }
  }

  // ---------- file I/O — both directions, one path ----------
  async function readShared() {
    const perm = await ensurePermission(false);
    if (!perm.ok) return { ok: false, reason: perm.reason };
    try {
      const fh = await dirHandle.getFileHandle(FILE_NAME);
      const file = await fh.getFile();
      const text = await file.text();
      if (!text || !text.trim()) return { ok: true, data: null };
      return { ok: true, data: JSON.parse(text) };
    } catch (e) {
      // File simply does not exist yet on the first run — not an error.
      if (e && (e.name === 'NotFoundError' || e.name === 'NotAllowedError')) {
        return { ok: true, data: null };
      }
      return { ok: false, reason: 'read-error', error: e.message };
    }
  }

  async function writeShared(payload) {
    const perm = await ensurePermission(false);
    if (!perm.ok) return { ok: false, reason: perm.reason };
    try {
      const fh = await dirHandle.getFileHandle(FILE_NAME, { create: true });
      const w = await fh.createWritable();
      await w.write(JSON.stringify(payload, null, 2));
      await w.close();
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'write-error', error: e.message };
    }
  }

  // ---------- collect / apply ----------
  async function collect() {
    // exportSettingsData() lives in sidepanel.js and already returns {local, sync}
    const data = await exportSettingsData();
    return { local: data.local || {}, sync: data.sync || {} };
  }

  async function apply(remote) {
    const local = remote.local || {};
    const sync = remote.sync || {};
    lastApplyAt = Date.now();        // arm the echo guard BEFORE storage changes land
    if (Object.keys(local).length) await chrome.storage.local.set(local);
    if (Object.keys(sync).length) await chrome.storage.sync.set(sync);

    // Rules and redirects need an explicit nudge once their storage changed.
    try {
      if (local.redirectRules || local.redirectEnabled !== undefined) {
        chrome.runtime.sendMessage({ type: 'PROFILE_SYNC_RULES_CHANGED' }).catch(() => {});
      }
    } catch (e) {}
  }

  async function getMarkers() {
    return chrome.storage.local.get({ profileSyncLastApplied: 0, profileSyncWriter: '' });
  }

  // Adopt the file's settings if they are newer than the last thing we applied
  // AND were not written by us.
  async function pullIfNewer() {
    const res = await readShared();
    if (!res.ok) return res;
    if (!res.data) return { ok: true, applied: false, reason: 'empty' };

    const { profileSyncLastApplied, profileSyncWriter } = await getMarkers();
    const stamp = Number(res.data.lastUpdated) || 0;
    const me = await getProfileId();

    if (res.data.writer === me) return { ok: true, applied: false, reason: 'own-write' };
    if (stamp <= Number(profileSyncLastApplied || 0)) {
      return { ok: true, applied: false, reason: 'up-to-date' };
    }

    await apply(res.data);
    await chrome.storage.local.set({
      profileSyncLastApplied: stamp,
      profileSyncWriter: res.data.writer || ''
    });
    return { ok: true, applied: true, stamp };
  }

  // ---------- public entry points ----------

  // Pull-only. `interactive` must be true when called from a click so Chrome will
  // re-grant folder access after a restart.
  async function syncNow(interactive) {
    if (busy) return { ok: false, reason: 'busy' };
    if (!(await isEnabled())) { await setStatus('Off for this profile'); return { ok: false, reason: 'disabled' }; }
    busy = true;
    try {
      const perm = await ensurePermission(!!interactive);
      if (!perm.ok) {
        await setStatus(perm.reason === 'no-folder'
          ? 'No folder linked yet — click "Choose shared folder"'
          : 'Folder access expired — click "Reconnect"');
        return perm;
      }
      const r = await pullIfNewer();
      if (!r.ok) { await setStatus('Sync error: ' + (r.reason || 'unknown')); return r; }
      if (r.applied) await setStatus('Pulled newer settings (' + new Date(r.stamp).toLocaleTimeString() + ')');
      else if (r.reason === 'empty') await setStatus('Shared file not created yet');
      else await setStatus('Up to date (' + new Date().toLocaleTimeString() + ')');
      return r;
    } finally {
      busy = false;
    }
  }

  // Push current settings. Pulls first so we never overwrite a newer remote change
  // with our own stale copy — that is the whole-file-last-write-wins safety net.
  async function pushChanges() {
    if (busy) return { ok: false, reason: 'busy' };
    if (!(await isEnabled())) return { ok: false, reason: 'disabled' };
    busy = true;
    try {
      const perm = await ensurePermission(false);
      if (!perm.ok) return perm;

      await pullIfNewer();                    // adopt anything newer first

      const me = await getProfileId();
      const data = await collect();
      const payload = {
        app: 'Omni-Flash Assistant',
        format: 1,
        lastUpdated: Date.now(),
        writer: me,
        local: data.local,
        sync: data.sync
      };
      const w = await writeShared(payload);
      if (!w.ok) { await setStatus('Write failed: ' + (w.reason || 'unknown')); return w; }
      await chrome.storage.local.set({
        profileSyncLastApplied: payload.lastUpdated,
        profileSyncWriter: me
      });
      await setStatus('Shared at ' + new Date(payload.lastUpdated).toLocaleTimeString());
      return { ok: true };
    } finally {
      busy = false;
    }
  }

  // Debounced push — called after any local settings change.
  function schedulePush() {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushChanges(); }, 1500);
  }

  // ---------- folder linking (needs a user gesture) ----------
  async function chooseFolder() {
    if (!('showDirectoryPicker' in window)) {
      await setStatus('This Chrome build has no File System Access API');
      return false;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'omniaiProfileSync' });
      dirHandle = handle;
      await saveHandle(handle);
      await chrome.storage.local.set({ profileSyncDirName: handle.name || '' });
      await setStatus('Linked to folder "' + (handle.name || '?') + '"');
      return true;
    } catch (e) {
      if (e && e.name !== 'AbortError') await setStatus('Link failed: ' + e.message);
      return false;
    }
  }

  async function forgetFolder() {
    dirHandle = null;
    try {
      const db = await openDB();
      await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(HANDLE_KEY);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (e) {}
    await chrome.storage.local.remove(['profileSyncDirName', 'profileSyncLastApplied', 'profileSyncWriter']);
    await setStatus('Folder unlinked');
  }

  async function setEnabled(on) {
    await chrome.storage.local.set({ profileSyncEnabled: !!on });
    if (on) {
      await setStatus('On — checking…');
      syncNow(true);
    } else {
      await setStatus('Off for this profile');
    }
  }

  // ---------- polling while the side panel is open ----------
  // The side panel is a real page, so timers here actually run. The service worker
  // is NOT reliable for this (MV3 kills it after ~30s idle) — which is one reason
  // the previous attempt looked dead.
  function startPolling(intervalMs = 4000) {
    stopPolling();
    pollTimer = setInterval(() => { syncNow(false); }, intervalMs);
  }

  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  return {
    syncNow, pushChanges, schedulePush, chooseFolder, forgetFolder,
    setEnabled, isEnabled, startPolling, stopPolling, getStatus, ensurePermission,
    wasRecentlyApplied
  };
})();
