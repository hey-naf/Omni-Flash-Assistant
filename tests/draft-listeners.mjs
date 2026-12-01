// Guards the draft/auto-send listener wiring in the content scripts.
//
//   node tests/draft-listeners.mjs
//
// Qwen and Gemini re-render their composers. The observer can hand the same
// textarea back to initDraftForTextarea() several times; before the WeakSet
// guards, every visit added another input/keyup/change/paste listener and
// another auto-send timer.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SAVER_SRC = readFileSync(join(HERE, '..', 'content', '02-draft-saver.js'), 'utf8').replace(/\r\n/g, '\n');
const OBS_SRC = readFileSync(join(HERE, '..', 'content', '10-observers.js'), 'utf8').replace(/\r\n/g, '\n');

function slice(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker}`);
  // end markers begin with the function's own closing brace: "\n  }"
  return src.slice(s, e + 4);
}

const CODE = [
  slice(SAVER_SRC, 'const draftSaverWired = new WeakSet();', '\n  }\n\n  let globalSendListenersRegistered'),
  slice(OBS_SRC, 'const autoSendWatchers = new WeakSet();', '\n  }\n\n  function watchForTextarea()'),
  'globalThis.__api = { initDraftForTextarea };'
].join('\n');

let passed = 0;
const failures = [];
function check(label, cond, extra) {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
}

function makeTextarea() {
  const listeners = {};
  return {
    tagName: 'TEXTAREA',
    value: 'draft text',
    listeners,
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    }
  };
}

let timerId = 0;
const cleared = [];
const ctx = {
  WeakSet,
  WeakMap,
  console,
  currentTextarea: null,
  isSendingDraftSuppression: false,
  getElementText: (el) => el.value,
  saveDraft: () => { ctx.saves++; },
  saves: 0,
  restoreDraft: () => {},
  autoSendEnabled: true,
  runAutoSendCheck: () => {},
  setTimeout: () => ++timerId,
  clearTimeout: (id) => cleared.push(id)
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(CODE, ctx);
const api = ctx.__api;

const first = makeTextarea();
api.initDraftForTextarea(first);
const afterFirst = JSON.stringify(Object.fromEntries(Object.entries(first.listeners).map(([k, v]) => [k, v.length])));
api.initDraftForTextarea(first);
check('the same textarea is not wired twice',
  JSON.stringify(Object.fromEntries(Object.entries(first.listeners).map(([k, v]) => [k, v.length]))) === afterFirst,
  first.listeners);

first.listeners.input[0]();
check('one input fires exactly one draft save', ctx.saves === 1, ctx.saves);
first.listeners.input[1]();

const second = makeTextarea();
api.initDraftForTextarea(second);
check('a new textarea still gets its own listeners', (second.listeners.input || []).length === 2, second.listeners);

api.initDraftForTextarea(first);
check('returning to an old textarea does not duplicate listeners', (first.listeners.input || []).length === 2, first.listeners);
check('the old auto-send timer was cleared when the composer changed', cleared.length >= 1, cleared);

console.log('');
if (failures.length === 0) {
  console.log(`PASS  ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL  ${failures.length} of ${passed + failures.length} checks failed:`);
for (const f of failures) console.log('  - ' + f);
process.exit(1);
