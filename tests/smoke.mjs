// Smoke test for the Extension Rules engine.
//
//   node tests/smoke.mjs
//
// It does not re-implement the logic it tests. It reads background.js, extracts the
// real functions, runs them in a vm with a fake chrome.* API, and asserts behaviour.
// That matters because the bugs this file guards against were all "the code did
// something reasonable-looking but wrong": re-enabling a VPN the user had switched
// off by hand, and touching an extension that was never opted into.
//
// No dependencies. Node 18+.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const BG = join(HERE, '..', 'background.js');
const src = readFileSync(BG, 'utf8');

const PROTON = 'jplgfhpmjnbigmhklmmbgecoobifkmpa';
const CYBER = 'ffbkglfijbcbgblgflchnbphjdllaogb';
const URBAN = 'eppiocemhmnlbhjplcgkofciiegomcon';
const ACCOUNTS = 'https://accounts.google.com/signin/v2/identifier';

// ---------- extract the real code ----------
function slice(startMarker, endMarker, trailer = 0) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker.slice(0, 60)}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker.slice(0, 60)}`);
  return src.slice(s, e + trailer);
}

function buildEngine() {
  const parts = [
    src.slice(src.indexOf('const EXT_DEFAULTS = ['), src.indexOf('function getRuleUrls(rule, onlyActive = true) {')),
    slice('function getRuleUrls(rule, onlyActive = true) {', '\n}\n', 3),
    slice('function matchExtUrl(tabUrl, ruleUrl) {', '\n}\n', 3),
    slice('async function isExtEnabled(id) {', '\n}\n', 3),
    slice('async function getRuleExtensionIds(rule) {', '\n}\n', 3),
    slice('async function getFocusedTab() {', '\n}\n', 3),
    slice('let extOwnershipChain = Promise.resolve();', '\n}\n', 3),
    slice('async function applyExtRulesLocked(', '\n}\n', 3),
    slice('async function applyExtRules(', '\n}\n', 3),
    slice('async function tabOwnsFocus(', '\n}\n', 3),
    slice('async function enableExtsAndKeepFailures(', '\n}\n', 3),
    slice('async function restoreOwnedForMasterOffLocked(', '\n}\n', 3),
    slice('async function restoreOwnedForMasterOff(', '\n}\n', 3),
    slice('async function getInstantVpnTargetIds(', '\n}\n', 3),
    slice('async function toggleVpnExtensionsInstantLocked(', '\n}\n', 3),
    slice('async function toggleVpnExtensionsInstant(', '\n}\n', 3),
    slice('async function restoreExtsLocked(', '\n}\n', 3),
    slice('async function restoreExts(', '\n}\n', 3),
    slice('async function focusMatchesDisableRule(disableRules) {', '\n}\n', 3),
    slice('async function checkAndRestoreDeactivatedExtsLocked() {', '\n}\n', 3),
    slice('async function checkAndRestoreDeactivatedExts() {', '\n}\n', 3),
    slice('async function ensureProtonOnLocked() {', '\n}\n', 3),
    slice('async function ensureProtonOn() {', '\n}\n', 3),
    slice('async function scanAndSyncExts() {', '\n}\n', 3),
    `globalThis.__api = { EXT_DEFAULTS, URBAN_VPN_EXT_ID, PROTON_VPN_EXT_ID, migrateExtRules, getRuleUrls, matchExtUrl, getFocusedTab, focusMatchesDisableRule, isExtEnabled, getRuleExtensionIds, applyExtRules, tabOwnsFocus, enableExtsAndKeepFailures, restoreOwnedForMasterOff, getInstantVpnTargetIds, toggleVpnExtensionsInstant, restoreExts, checkAndRestoreDeactivatedExts, ensureProtonOn, scanAndSyncExts };`
  ];
  return parts.join('\n');
}

const ENGINE_SRC = buildEngine();

function makeEnv({ extRules, activeUrl, focusedWindows = null, focusedTabs = null, deactivated = [], urbanVpnAutoDisable = false, manualVpnDisabled = false, extEnabled = true, enabledState = {}, stubborn = [], throwOn = [] }) {
  const storage = {
    extEnabled,
    extRules: JSON.parse(JSON.stringify(extRules)),
    deactivatedExtIds: [...deactivated],
    urbanVpnAutoDisable,
    manualVpnDisabled
  };
  const state = { ...enabledState };
  const calls = [];
  const ctx = {
    chrome: {
      storage: {
        local: {
          get: (keys) => {
            const out = {};
            (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (k in storage) out[k] = JSON.parse(JSON.stringify(storage[k])); });
            return Promise.resolve(out);
          },
          set: async (obj) => { Object.assign(storage, JSON.parse(JSON.stringify(obj))); }
        }
      },
      // Real focus is a window + its active tab. `activeUrl` models the stale
      // currentWindow query; focusedTabs models where the user actually is.
      tabs: {
        query: async (q) => {
          if (q && q.windowId !== undefined && focusedTabs && focusedTabs[q.windowId]) {
            return [{ id: 1, url: focusedTabs[q.windowId] }];
          }
          return activeUrl ? [{ id: 1, url: activeUrl }] : [];
        }
      },
      windows: focusedWindows ? { getAll: async () => focusedWindows } : undefined,
      management: {
        get: async (id) => {
          if (!(id in state)) throw new Error('no such extension');
          return { id, enabled: state[id] };
        },
        setEnabled: async (id, on) => {
          if (!(id in state)) throw new Error('no such extension');
          if (throwOn.includes(id)) throw new Error('simulated management failure');
          calls.push({ id, on });
          if (!stubborn.includes(id)) state[id] = on;
        }
      },
      alarms: { create: () => {}, clear: async () => {} }
    },
    console,
    setTimeout: () => {},
    logMsg: async () => {}
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(ENGINE_SRC, ctx);
  return { api: ctx.__api, storage, calls, state };
}

const ruleWith = (ids) => [{
  id: 'r1',
  action: 'disable',
  url: 'https://accounts.google.com/',
  urls: [{ url: 'https://accounts.google.com/', enabled: true }],
  extensionIds: ids
}];

// ---------- tiny test runner ----------
let passed = 0;
const failures = [];
function check(label, cond, extra) {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
}
function section(name) { console.log(`\n${name}`); }

// ---------- tests ----------
section('Defaults are opt-out for Urban VPN');
{
  const env = makeEnv({ extRules: [] });
  const def = env.api.EXT_DEFAULTS[0];
  check('EXT_DEFAULTS does not include Urban VPN', !def.extensionIds.includes(URBAN), def.extensionIds);
  check('EXT_DEFAULTS keeps Proton + CyberGhost', def.extensionIds.length === 2, def.extensionIds);
  check('URBAN_VPN_EXT_ID matches the Chrome page id', env.api.URBAN_VPN_EXT_ID === URBAN, env.api.URBAN_VPN_EXT_ID);
}

section('migrateExtRules leaves extensionIds alone');
{
  const env = makeEnv({ extRules: [] });
  const stored = [{ id: 'r1', action: 'disable', urls: ['https://accounts.google.com/'], extensionIds: [PROTON, CYBER] }];
  const out = env.api.migrateExtRules(JSON.parse(JSON.stringify(stored)));
  check('migration does not inject Urban VPN', !out[0].extensionIds.includes(URBAN), out[0].extensionIds);
  const same = JSON.parse(JSON.stringify(out));
  check('already-clean input returned by reference (no needless write)', env.api.migrateExtRules(same) === same);
}

section('Retired VPN auto-off hosts are purged from stored rules');
{
  const env = makeEnv({ extRules: [] });
  const retired = [
    'https://app.notion.com/', 'https://claude.ai/', 'https://chat.qwen.ai/',
    'https://gemini.google.com/', 'https://chat.deepseek.com/', 'https://chat.z.ai/',
    'https://ridomovies.su/'
  ];
  const old = [{
    id: 'r-old', action: 'disable', url: retired[0],
    urls: [
      { url: 'https://accounts.google.com/', enabled: true },
      { url: 'https://studio.youtube.com/', enabled: true },
      ...retired.map(url => ({ url, enabled: true })),
      { url: 'https://elevenlabs.io/app', enabled: true }
    ],
    extensionIds: [PROTON, CYBER]
  }];
  const out = env.api.migrateExtRules(JSON.parse(JSON.stringify(old)));
  const kept = out[0].urls.map(u => typeof u === 'string' ? u : u.url);
  check('all seven retired VPN hosts are gone', retired.every(u => !kept.includes(u)), kept);
  check('accounts, studio and elevenlabs rules survive',
    ['https://accounts.google.com/', 'https://studio.youtube.com/', 'https://elevenlabs.io/app'].every(u => kept.includes(u)), kept);
  check('rule.url is repointed to a surviving URL', !retired.includes(out[0].url) && kept.includes(out[0].url), out[0].url);
  check('migration still preserves extension IDs', out[0].extensionIds.join(',') === [PROTON, CYBER].join(','), out[0].extensionIds);

  const onlyRetired = [{ id: 'r-retired', action: 'disable', url: retired[0], urls: [retired[0]], extensionIds: [PROTON] }];
  check('a rule containing only retired hosts is dropped entirely', env.api.migrateExtRules(onlyRetired).length === 0);

  const deadLab = [{ id: 'r-lab', action: 'disable', url: 'https://labs.google/fx/tools/flow', urls: ['https://labs.google/fx/tools/flow'], extensionIds: [PROTON] }];
  check('dead labs.google rules are still purged', env.api.migrateExtRules(deadLab).length === 0);
}

section('Urban VPN gating');
{
  const listed = ruleWith([PROTON, URBAN]);
  const off = makeEnv({ extRules: listed, urbanVpnAutoDisable: false, enabledState: { [PROTON]: true, [URBAN]: true } });
  const offTargets = await off.api.getRuleExtensionIds(listed[0]);
  check('toggle OFF -> Urban excluded even when listed in the rule', !offTargets.includes(URBAN), offTargets);
  check('toggle OFF -> Proton still targeted', offTargets.includes(PROTON), offTargets);

  const on = makeEnv({ extRules: listed, urbanVpnAutoDisable: true, enabledState: { [PROTON]: true, [URBAN]: true } });
  const onTargets = await on.api.getRuleExtensionIds(listed[0]);
  check('toggle ON + listed -> Urban targeted', onTargets.includes(URBAN), onTargets);

  const notListed = ruleWith([PROTON]);
  const onOnly = makeEnv({ extRules: notListed, urbanVpnAutoDisable: true, enabledState: { [PROTON]: true, [URBAN]: true } });
  const onOnlyTargets = await onOnly.api.getRuleExtensionIds(notListed[0]);
  check('toggle ON but not listed -> Urban still not targeted', !onOnlyTargets.includes(URBAN), onOnlyTargets);
}

section('An extension that was already OFF is left alone — Proton excepted');
{
  const env = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 1 }],
    focusedTabs: { 1: ACCOUNTS },
    enabledState: { [PROTON]: true, [CYBER]: false }
  });
  await env.api.applyExtRules(ACCOUNTS, env.storage.extRules, { requireFocus: true, tabId: 1 });
  check('already-off CyberGhost receives no setEnabled call', !env.calls.some(c => c.id === CYBER), env.calls);
  check('already-off CyberGhost is not claimed as ours', !env.storage.deactivatedExtIds.includes(CYBER), env.storage.deactivatedExtIds);
  check('Proton (was ON) is turned off', env.calls.some(c => c.id === PROTON && c.on === false), env.calls);
  check('Proton is claimed as ours', env.storage.deactivatedExtIds.includes(PROTON), env.storage.deactivatedExtIds);

  const offProton = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 1 }],
    focusedTabs: { 1: ACCOUNTS },
    enabledState: { [PROTON]: false }
  });
  await offProton.api.applyExtRules(ACCOUNTS, offProton.storage.extRules, { requireFocus: true, tabId: 1 });
  check('an already-off Proton gets no setEnabled call', offProton.calls.length === 0, offProton.calls);
  check('an already-off Proton is still claimed, so leaving the page turns it back on',
    offProton.storage.deactivatedExtIds.includes(PROTON), offProton.storage.deactivatedExtIds);
}

section('Restore touches only what we turned off');
{
  const env = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [CYBER],
    enabledState: { [PROTON]: false, [CYBER]: false }
  });
  await env.api.checkAndRestoreDeactivatedExts();
  check('CyberGhost turned back ON', env.calls.some(c => c.id === CYBER && c.on === true), env.calls);
  check('Proton untouched during restore', !env.calls.some(c => c.id === PROTON), env.calls);
  check('Proton still disabled at the end', env.state[PROTON] === false, env.state);
  check('ownership list cleared', env.storage.deactivatedExtIds.length === 0, env.storage.deactivatedExtIds);
}

section('Full round trip keeps a hand-disabled CyberGhost disabled');
{
  const visit = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 1 }],
    focusedTabs: { 1: ACCOUNTS },
    enabledState: { [PROTON]: true, [CYBER]: false }
  });
  await visit.api.applyExtRules(ACCOUNTS, visit.storage.extRules, { requireFocus: true, tabId: 1 });
  check('no restore while still on a watched page', visit.calls.filter(c => c.on === true).length === 0, visit.calls);
  check('Proton was switched off for the page', visit.state[PROTON] === false, visit.state);

  const away = makeEnv({
    extRules: visit.storage.extRules,
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    deactivated: visit.storage.deactivatedExtIds,
    enabledState: visit.state
  });
  await away.api.checkAndRestoreDeactivatedExts();
  check('CyberGhost (hand-disabled) stays off after leaving', away.state[CYBER] === false, away.state);
  check('Proton comes back on after leaving', away.state[PROTON] === true, away.state);
}

section('A failed restore keeps the claim instead of orphaning the VPN');
{
  const thrown = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [PROTON],
    enabledState: { [PROTON]: false },
    throwOn: [PROTON]
  });
  await thrown.api.checkAndRestoreDeactivatedExts();
  check('thrown setEnabled keeps Proton in the ownership list', thrown.storage.deactivatedExtIds.includes(PROTON), thrown.storage.deactivatedExtIds);
  check('Proton is still off', thrown.state[PROTON] === false, thrown.state);

  const silent = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [PROTON],
    enabledState: { [PROTON]: false },
    stubborn: [PROTON]
  });
  await silent.api.checkAndRestoreDeactivatedExts();
  check('a no-op setEnabled keeps Proton in the ownership list', silent.storage.deactivatedExtIds.includes(PROTON), silent.storage.deactivatedExtIds);
  check('Proton is still off after a no-op enable', silent.state[PROTON] === false, silent.state);
}

section('The claim is written before the disable');
{
  const env = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    enabledState: { [PROTON]: true },
    throwOn: [PROTON]
  });
  await env.api.applyExtRules(ACCOUNTS, env.storage.extRules);
  check('a disable that failed leaves no claim behind', !env.storage.deactivatedExtIds.includes(PROTON), env.storage.deactivatedExtIds);
}

section('An empty rule list still releases what we own');
{
  const env = makeEnv({
    extRules: [],
    activeUrl: 'https://flow.google.com/',
    deactivated: [PROTON],
    enabledState: { [PROTON]: false }
  });
  await env.api.scanAndSyncExts();
  check('owned Proton restored even with zero rules', env.state[PROTON] === true, env.state);
  check('ownership released', env.storage.deactivatedExtIds.length === 0, env.storage.deactivatedExtIds);
}

section('Overlapping rule passes cannot overwrite each other');
{
  const env = makeEnv({
    extRules: [],
    activeUrl: ACCOUNTS,
    enabledState: { [PROTON]: true, [CYBER]: true }
  });
  await Promise.all([
    env.api.applyExtRules(ACCOUNTS, ruleWith([PROTON])),
    env.api.applyExtRules(ACCOUNTS, ruleWith([CYBER]))
  ]);
  check('both VPNs are still owned after two overlapping passes',
    env.storage.deactivatedExtIds.includes(PROTON) && env.storage.deactivatedExtIds.includes(CYBER),
    env.storage.deactivatedExtIds);
  check('both VPNs were actually turned off', env.state[PROTON] === false && env.state[CYBER] === false, env.state);
}

section('Master switch OFF leaves extensions we never owned alone');
{
  const env = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [],
    enabledState: { [PROTON]: false, [CYBER]: false }
  });
  env.storage.extEnabled = false;
  await env.api.scanAndSyncExts();
  check('no extension was switched on', env.calls.length === 0, env.calls);
  check('ownership stays empty', env.storage.deactivatedExtIds.length === 0, env.storage.deactivatedExtIds);
}

section('Instant toggle claims only what it actually switched off');
{
  const env = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [],
    enabledState: { [PROTON]: true, [CYBER]: false }
  });
  const result = await env.api.toggleVpnExtensionsInstant();
  check('Proton was turned off by the toggle', env.state[PROTON] === false && result.turnedOff === 1, env.state);
  check('a hand-disabled CyberGhost was not touched', !env.calls.some(c => c.id === CYBER), env.calls);
  check('only Proton is claimed', env.storage.deactivatedExtIds.length === 1 && env.storage.deactivatedExtIds[0] === PROTON, env.storage.deactivatedExtIds);

  const failed = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    deactivated: [PROTON],
    enabledState: { [PROTON]: false },
    throwOn: [PROTON]
  });
  const failedResult = await failed.api.toggleVpnExtensionsInstant();
  check('a failed re-enable keeps the claim', failed.storage.deactivatedExtIds.includes(PROTON), failed.storage.deactivatedExtIds);
  check('the failure is reported back to the panel', failedResult.turnedOn === 0, failedResult);
}

section('Edge cases');
{
  const missing = makeEnv({
    extRules: ruleWith([PROTON, 'notinstalled0000000000000000000000']),
    activeUrl: ACCOUNTS,
    enabledState: { [PROTON]: true }
  });
  await missing.api.applyExtRules(ACCOUNTS, missing.storage.extRules);
  check('uninstalled extension skipped without being claimed', !missing.storage.deactivatedExtIds.includes('notinstalled0000000000000000000000'), missing.storage.deactivatedExtIds);
  check('installed extension still handled', missing.storage.deactivatedExtIds.includes(PROTON), missing.storage.deactivatedExtIds);

  const owned = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    deactivated: [PROTON],
    enabledState: { [PROTON]: false }
  });
  await owned.api.applyExtRules(ACCOUNTS, owned.storage.extRules);
  check('already-owned extension gets no redundant call', owned.calls.length === 0, owned.calls);

  const enableRules = [{ id: 'e1', action: 'enable', urls: ['https://example.com/'], extensionIds: [PROTON] }];
  const en = makeEnv({ extRules: enableRules, activeUrl: 'https://example.com/', deactivated: [PROTON], enabledState: { [PROTON]: false } });
  await en.api.applyExtRules('https://example.com/', enableRules);
  check('enable rule turns it on', en.state[PROTON] === true, en.state);
  check('enable rule drops ownership', !en.storage.deactivatedExtIds.includes(PROTON), en.storage.deactivatedExtIds);

  const offEnv = makeEnv({ extRules: ruleWith([PROTON]), activeUrl: 'https://flow.google.com/', deactivated: [PROTON], enabledState: { [PROTON]: false } });
  offEnv.storage.extEnabled = false;
  await offEnv.api.scanAndSyncExts();
  check('master switch OFF restores owned extensions', offEnv.state[PROTON] === true, offEnv.state);
  check('master switch OFF clears ownership', offEnv.storage.deactivatedExtIds.length === 0, offEnv.storage.deactivatedExtIds);
}

section('Restore follows the focused tab, not the stale current window');
{
  // Watched tab still in front: keep the VPN off (activeUrl deliberately points
  // somewhere else to prove the old currentWindow query was the wrong signal).
  const watching = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 7 }],
    focusedTabs: { 7: ACCOUNTS },
    deactivated: [PROTON],
    enabledState: { [PROTON]: false }
  });
  await watching.api.checkAndRestoreDeactivatedExts();
  check('a focused watched tab keeps Proton off', watching.state[PROTON] === false, watching.state);
  check('the claim is kept while the watched tab is in focus', watching.storage.deactivatedExtIds.includes(PROTON), watching.storage.deactivatedExtIds);

  // Focus moved to a different Chrome window: the watched tab is still open in
  // the background, but the VPN must come back on.
  const moved = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    deactivated: [PROTON],
    enabledState: { [PROTON]: false }
  });
  await moved.api.checkAndRestoreDeactivatedExts();
  check('focus in another window restores Proton', moved.state[PROTON] === true, moved.state);
  check('the claim is released after a cross-window restore', moved.storage.deactivatedExtIds.length === 0, moved.storage.deactivatedExtIds);

  // No focused Chrome window (another app is in front) counts as "not in focus".
  const away = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    focusedWindows: [],
    deactivated: [PROTON],
    enabledState: { [PROTON]: false }
  });
  await away.api.checkAndRestoreDeactivatedExts();
  check('no focused window restores Proton', away.state[PROTON] === true, away.state);
}

section('A restore cannot overtake a queued disable');
{
  const env = makeEnv({
    extRules: [],
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    enabledState: { [PROTON]: true }
  });
  await Promise.all([
    env.api.applyExtRules(ACCOUNTS, ruleWith([PROTON])),
    env.api.checkAndRestoreDeactivatedExts()
  ]);
  check('Proton ends up back ON after disable + restore race', env.state[PROTON] === true, env.state);
  check('no stale claim is left behind', env.storage.deactivatedExtIds.length === 0, env.storage.deactivatedExtIds);
}

section('A background tab never switches the VPN off');
{
  // The restricted page is open, but the user is looking at another tab of the same
  // window (focused tab id 1). Chrome reports the background tab as id 2.
  const bg = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 1 }],
    focusedTabs: { 1: 'https://flow.google.com/' },
    enabledState: { [PROTON]: true, [CYBER]: true }
  });
  await bg.api.applyExtRules(ACCOUNTS, bg.storage.extRules, { requireFocus: true, tabId: 2 });
  check('a background restricted tab leaves Proton ON', bg.state[PROTON] === true, bg.state);
  check('a background restricted tab claims nothing', bg.storage.deactivatedExtIds.length === 0, bg.storage.deactivatedExtIds);

  const front = makeEnv({
    extRules: ruleWith([PROTON, CYBER]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 1 }],
    focusedTabs: { 1: ACCOUNTS },
    enabledState: { [PROTON]: true, [CYBER]: true }
  });
  await front.api.applyExtRules(ACCOUNTS, front.storage.extRules, { requireFocus: true, tabId: 1 });
  check('the focused restricted tab still switches Proton off', front.state[PROTON] === false, front.state);

  const noWindow = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    focusedWindows: [],
    enabledState: { [PROTON]: true }
  });
  await noWindow.api.applyExtRules(ACCOUNTS, noWindow.storage.extRules, { requireFocus: true, tabId: 1 });
  check('no focused Chrome window counts as "not in focus"', noWindow.state[PROTON] === true, noWindow.state);
}

section('Proton is switched back on at launch');
{
  const off = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    enabledState: { [PROTON]: false }
  });
  const res = await off.api.ensureProtonOn();
  check('a disabled Proton is switched ON at launch', off.state[PROTON] === true, off.state);
  check('the heal is reported', res.turnedOn === true, res);
  check('no claim is left behind after the heal', !off.storage.deactivatedExtIds.includes(PROTON), off.storage.deactivatedExtIds);

  const on = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    enabledState: { [PROTON]: true }
  });
  await on.api.ensureProtonOn();
  check('an already-on Proton gets no setEnabled call', on.calls.length === 0, on.calls);

  const watched = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: ACCOUNTS,
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: ACCOUNTS },
    enabledState: { [PROTON]: false }
  });
  const watchedRes = await watched.api.ensureProtonOn();
  check('a restricted page in front keeps Proton off', watched.state[PROTON] === false, watched.state);
  check('and the check says why', watchedRes.watched === true, watchedRes);
  check('an already-off Proton is claimed at launch, so leaving that page restores it',
    watched.storage.deactivatedExtIds.includes(PROTON), watched.storage.deactivatedExtIds);

  const manual = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    manualVpnDisabled: true,
    enabledState: { [PROTON]: false }
  });
  await manual.api.ensureProtonOn();
  check('the panel VPN switch outranks the default', manual.state[PROTON] === false, manual.state);

  const masterOff = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    extEnabled: false,
    enabledState: { [PROTON]: false }
  });
  await masterOff.api.ensureProtonOn();
  check('the extension-rules master switch outranks the default', masterOff.state[PROTON] === false, masterOff.state);

  const stubborn = makeEnv({
    extRules: ruleWith([PROTON]),
    activeUrl: 'https://flow.google.com/',
    focusedWindows: [{ id: 9 }],
    focusedTabs: { 9: 'https://flow.google.com/' },
    enabledState: { [PROTON]: false },
    stubborn: [PROTON]
  });
  await stubborn.api.ensureProtonOn();
  check('a Proton that refuses to start is claimed for the retry', stubborn.storage.deactivatedExtIds.includes(PROTON), stubborn.storage.deactivatedExtIds);
}

section('The launch rule and the focus gate are wired');
{
  const startupStart = src.indexOf('chrome.runtime.onStartup.addListener');
  const startupHandler = src.slice(startupStart, src.indexOf('\n});', startupStart));
  check('Chrome launch runs the Proton check', /ensureProtonOn\(\)/.test(startupHandler));
  check('onUpdated reports the tab id to the rule engine',
    /applyExtForUrl\(tab\.url, \{ requireFocus: true, tabId \}\)/.test(src));
  const forTab = src.slice(src.indexOf('async function applyExtForTab'), src.indexOf('async function applyExtForTab') + 400);
  check('applyExtForTab asks for a focus check', /requireFocus: true, tabId/.test(forTab));
  check('scanAndSyncExts only checks the focused tab',
    /async function scanAndSyncExts\(\)[\s\S]{0,1200}?getFocusedTab\(\)/.test(src));
}

section('Window focus changes are wired to the restore check');
{
  const focusStart = src.indexOf('chrome.windows.onFocusChanged.addListener');
  const focusHandler = src.slice(focusStart, src.indexOf('\n  });', focusStart));
  check('windows.onFocusChanged calls the restore check',
    /checkAndRestoreDeactivatedExts\(\)/.test(focusHandler));
  check('windows.onFocusChanged re-applies rules when focus returns',
    /applyExtForTab\(/.test(focusHandler));
  check('the restore decision uses getFocusedTab, not currentWindow',
    /async function checkAndRestoreDeactivatedExtsLocked\(\)[\s\S]*?focusMatchesDisableRule/.test(src));
  check('the restore check runs under the ownership lock',
    /async function checkAndRestoreDeactivatedExts\(\) \{\s*return withExtOwnershipLock\(\(\) => checkAndRestoreDeactivatedExtsLocked\(\)\);/.test(src));
}

// ---------- report ----------
console.log('');
if (failures.length === 0) {
  console.log(`PASS  ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL  ${failures.length} of ${passed + failures.length} checks failed:`);
for (const f of failures) console.log('  - ' + f);
process.exit(1);
