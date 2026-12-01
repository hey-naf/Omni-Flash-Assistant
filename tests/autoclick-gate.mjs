// Guards the Auto Click master gate.
//
//   node tests/autoclick-gate.mjs
//
// The requirement, in Naf's words: one quick switch that stops every click
// rule, and "my auto click settings are preserved". The old master switch did
// the opposite — it set every rule's own `enabled` to false and restored them
// from `_savedClickStates` on the way back, so any rule you had deliberately
// switched off came back armed. `setAutoClickMaster()` must never touch the
// rules array; this file proves it by deep-comparing the array across a full
// off/on cycle.
//
// Like the other suites, this runs the real function from source in a vm.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIDEPANEL = readFileSync(join(HERE, '..', 'sidepanel.js'), 'utf8');
const HTML = readFileSync(join(HERE, '..', 'sidepanel.html'), 'utf8');
const FLOWMATE = readFileSync(join(HERE, '..', 'flowmate-content.js'), 'utf8');

function slice(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker.slice(0, 60)}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker.slice(0, 60)}`);
  return src.slice(s, e);
}

const CODE = [
  slice(SIDEPANEL, 'async function setAutoClickMaster(', 'async function updateHeaderVpnButtonState()'),
  'globalThis.__api = { setAutoClickMaster };'
].join('\n');

// ---------- fake panel ----------
const writes = [];
const logs = [];
const rules = [
  { id: 'a', label: 'New project', enabled: true, selector: 'button.x' },
  { id: 'b', label: 'Agree', enabled: false, selector: 'button.y' },
  { id: 'c', label: 'Cancel', enabled: true, selector: 'button.z' }
];
const before = JSON.stringify(rules);

const ctx = {
  console,
  fleam: { autoClickEnabled: true, autoClickRules: rules },
  masterClick: { checked: true },
  updateHeaderAutoClickButton: () => {},
  addLogEntry: (kind, msg) => logs.push([kind, msg]),
  autoSaveUniversalSettings: () => {},
  save: async (key, value) => { writes.push([key, value]); },
  msgBg: async () => {}
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(CODE, ctx);
const api = ctx.__api;

// ---------- tiny runner ----------
let passed = 0;
const failures = [];
const check = (label, cond, extra) => {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
};
const section = (name) => console.log(`\n${name}`);

// ---------- tests ----------
section('Turning the gate OFF stops clicking without touching a single rule');
{
  await api.setAutoClickMaster(false);
  check('flag is off', ctx.fleam.autoClickEnabled === false);
  check('the panel switch follows', ctx.masterClick.checked === false);
  check('autoClickEnabled is what got written',
    writes.some(([k, v]) => k === 'autoClickEnabled' && v === false), writes);
  check('NOTHING was written to autoClickRules',
    !writes.some(([k]) => k === 'autoClickRules'), writes);
  check('every rule survived byte-for-byte', JSON.stringify(rules) === before, rules);
  check('a rule the user had switched off stays off', rules[1].enabled === false);
  check('an armed rule stays armed', rules[0].enabled === true && rules[2].enabled === true);
  check('the switch is explained in the log', logs.length === 1 && /left exactly as it was/.test(logs[0][1]), logs);
}

section('Turning it back ON restores the gate, still without touching rules');
{
  await api.setAutoClickMaster(true);
  check('flag is on', ctx.fleam.autoClickEnabled === true);
  check('the panel switch follows', ctx.masterClick.checked === true);
  check('every rule still byte-for-byte identical', JSON.stringify(rules) === before, rules);
  check('the rule the user had switched off did NOT come back armed', rules[1].enabled === false);
  check('the same key was written', writes.filter(([k]) => k === 'autoClickEnabled').length === 2, writes);
}

section('A no-op call does not rewrite storage');
{
  const count = writes.length;
  await api.setAutoClickMaster(true);
  check('nothing new was written', writes.length === count, writes.slice(count));
}

section('Wiring that must not drift');
{
  check('the header button exists in the panel', HTML.includes('id="header-autoclick-btn"'));
  check('it carries the pressed state for screen readers', HTML.includes('aria-pressed'));
  check('the click handler is registered',
    SIDEPANEL.includes("getElementById('header-autoclick-btn')?.addEventListener('click'"));
  check('the More panel switch routes through the same gate',
    slice(SIDEPANEL, "if (masterClick) {", 'if (toggleAutorefreshCrash)').includes('setAutoClickMaster('));
  check('the destructive save/restore ladder is gone', !SIDEPANEL.includes('_savedClickStates'));
  check('the gate function never mentions the rules array',
    !slice(SIDEPANEL, 'async function setAutoClickMaster(', 'async function updateHeaderVpnButtonState()')
      .includes('autoClickRules'));
  check('a storage change repaints the header button',
    slice(SIDEPANEL, 'if (changes.autoClickEnabled) {', 'if (fleam.activeMore ===').includes('updateHeaderAutoClickButton()'));
  check('Flow content scripts react to the flag themselves (no sleeping worker in the path)',
    FLOWMATE.includes('chrome.storage.onChanged.addListener') &&
    slice(FLOWMATE, 'chrome.storage.onChanged.addListener', 'chrome.runtime.onMessage.addListener')
      .includes('autoClickEnabled'));
  const simulate = slice(FLOWMATE, 'function simulateClick(', 'function detectClientSideCrash(');
  check('one auto-click rule fires one click, not two',
    !simulate.includes("new MouseEvent('click'") && /el\.click\(\)/.test(simulate), simulate.slice(-220));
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
