// Guards the send-button resolver.
//
//   node tests/send-button.mjs
//
// The bug this file exists for: on chatgpt.com the ONLY element matching the
// send selector was a legacy `button[aria-label="Send"]` that is hidden and
// disabled, and it sits earlier in the DOM than the real composer button. The
// old code did `document.querySelector(...) || findSendButton()`, so the hidden
// node won, the click landed on nothing, and Ctrl+Enter silently did nothing
// while the text stayed in the composer.
//
// Like smoke.mjs, this reads the real source and runs the real functions in a
// vm. Only the DOM is faked — and only the four things the resolver touches.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = readFileSync(join(HERE, '..', 'content', '01-dom-utils.js'), 'utf8');

function slice(startMarker, endMarker) {
  const s = SRC.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker.slice(0, 60)}`);
  const e = SRC.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker.slice(0, 60)}`);
  return SRC.slice(s, e);
}

const CODE = [
  slice('function isUsableSendControl(el) {', '\n  function resolveSendButton('),
  slice('function resolveSendButton(composer) {', '\n  // ===== CHECK IF AI IS ACTIVELY RESPONDING'),
  'globalThis.__api = { isUsableSendControl, resolveSendButton };'
].join('\n');

// ---------- fake DOM ----------
function node(id, opts = {}) {
  const { disabled = false, ariaDisabled = false, visible = true, w = 20, h = 20, inForm = false } = opts;
  return {
    id,
    disabled,
    _inForm: inForm,
    offsetParent: visible ? { id: 'parent' } : null,
    getAttribute: (name) => (name === 'aria-disabled' ? (ariaDisabled ? 'true' : null) : null),
    getBoundingClientRect: () => ({ x: 0, y: 0, width: w, height: h })
  };
}

const makeForm = (buttons) => ({
  contains: (el) => el && el._inForm === true,
  querySelectorAll: () => buttons
});

function build({ siteType = 'chatgpt', selectorMatches = [], form = null, finder = null, anySelector = false }) {
  const ctx = {
    sel: { sendButton: 'SEND' },
    siteType,
    deepQueryAll: (selector) => ((anySelector || selector === 'SEND') ? selectorMatches : []),
    findSendButton: () => finder,
    findTextarea: () => ({ closest: () => form }),
    console
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return ctx.__api;
}

const composer = (form) => ({ closest: () => form });

// ---------- tiny runner ----------
let passed = 0;
const failures = [];
const check = (label, cond, extra) => {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
};
const section = (name) => console.log(`\n${name}`);

// ---------- tests ----------
section('The measured chatgpt.com DOM');
{
  // Exactly what the 26 Oct 2026 probe returned: one match, hidden + disabled.
  const legacy = node('legacy-send', { disabled: true, visible: false });
  const realSend = node('composer-submit', { inForm: true });
  const api = build({
    selectorMatches: [legacy],
    form: makeForm([realSend]),
    finder: legacy
  });
  const got = api.resolveSendButton(composer(makeForm([realSend])));
  check('hidden+disabled legacy match is skipped', got !== legacy, got && got.id);
  check('the composer form submit button is pressed instead', got === realSend, got && got.id);
}

section('Nothing pressable is ever returned');
{
  const legacy = node('legacy-send', { disabled: true, visible: false });
  const api = build({ selectorMatches: [legacy], form: null, finder: null });
  check('no form, nothing usable -> null (not the hidden node)', api.resolveSendButton(composer(null)) === null);
}
{
  const zeroSized = node('zero', { w: 0, h: 0 });
  const api = build({ selectorMatches: [zeroSized], form: null, finder: null });
  check('zero-sized match -> null', api.resolveSendButton(composer(null)) === null);
}
{
  const ariaOff = node('aria-off', { ariaDisabled: true });
  const api = build({ selectorMatches: [ariaOff], form: null, finder: null });
  check('aria-disabled="true" -> null', api.resolveSendButton(composer(null)) === null);
}

section('Form ownership decides between two visible matches');
{
  const outside = node('outside');
  const inside = node('inside', { inForm: true });
  const form = makeForm([inside]);
  const api = build({ selectorMatches: [outside, inside], form });
  check('the one inside the composer form wins', api.resolveSendButton(composer(form)) === inside);
}
{
  const a = node('a');
  const b = node('b');
  const api = build({ selectorMatches: [a, b], form: makeForm([]) });
  check('no form-owned match -> first visible match', api.resolveSendButton(composer(makeForm([]))) === a);
}

section('Fallback ladder');
{
  const submit = node('submit', { inForm: true });
  const form = makeForm([submit]);
  const api = build({ selectorMatches: [], form });
  check('selector empty -> submit button inside the form', api.resolveSendButton(composer(form)) === submit);
}
{
  const found = node('finder');
  const api = build({ selectorMatches: [], form: null, finder: found });
  check('no selector, no form -> findSendButton() result', api.resolveSendButton(composer(null)) === found);
}
{
  const deadFinder = node('dead', { disabled: true });
  const api = build({ selectorMatches: [], form: null, finder: deadFinder });
  check('a disabled findSendButton() result is rejected', api.resolveSendButton(composer(null)) === null);
}

section('DeepSeek keeps its own selector');
{
  const dsBtn = node('ds-primary');
  const api = build({ siteType: 'deepseek', selectorMatches: [dsBtn], anySelector: true });
  check('deepseek primary button is used', api.resolveSendButton(composer(null)) === dsBtn);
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
