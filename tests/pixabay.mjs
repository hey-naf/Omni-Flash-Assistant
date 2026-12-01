// Tests for pixabay-content.js - the promo-popup half only.
//
//   node tests/pixabay.mjs
//
// The "/" search shortcut moved to keyboard-shortcuts.js in 4.23.0 and is
// tested in tests/keyboard-shortcuts.mjs. What stays here is the part that can
// hurt someone: closing a dialog the user opened on purpose, or fighting the
// page forever because a dialog refuses to close.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(HERE, '..', 'pixabay-content.js');
const src = readFileSync(SRC_PATH, 'utf8');

function slice(startMarker, endMarker, trailer = 0) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker.slice(0, 60)}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker.slice(0, 60)}`);
  return src.slice(s, e + trailer);
}

const PURE = slice('// ---- pure core', '// ---- end pure core ----');
const DISMISS = slice('// ---- dismiss core', '// ---- end dismiss core ----');
const PRESS = slice('function pressEscape(node) {', '\n  }\n', 4);
const CLICK = slice('function clickClose(node) {', '\n  }\n', 4);

let passed = 0;
const failures = [];
function check(label, cond, extra) {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
}
function section(name) { console.log(`\n${name}`); }

// ---------- pure core ----------
function pureEnv() {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(PURE + '\nglobalThis.__p = { isPromoText, ESC_INIT, DIALOG_SEL, CLOSE_SEL };', ctx);
  return ctx.__p;
}
const P = pureEnv();

section('Promo fingerprints');
{
  const promo = [
    'Nice one! Say "thanks" to Coverr! This helps keep the creative spirit going',
    'Turn your image into an editable layout with Magic Layers Try Canva Pro for free',
    'Effortlessly create your next video with trending templates'
  ];
  const notPromo = [
    '6,537 royalty-free tap water sound effects',
    'Download tap water royalty-free sound effects to use in your next project',
    'Sound effect by freesound_community from Pixabay',
    'Tap water',
    'Water Tap Sound',
    ''
  ];
  promo.forEach(t => check(`promo text detected: ${t.slice(0, 40)}`, P.isPromoText(t) === true));
  notPromo.forEach(t => check(`ordinary text ignored: ${t.slice(0, 40) || '(empty)'}`, P.isPromoText(t) === false));
  check('null is not promo text', P.isPromoText(null) === false);
}

section('Escape payload');
{
  check('key is Escape', P.ESC_INIT.key === 'Escape');
  check('code is Escape', P.ESC_INIT.code === 'Escape');
  check('legacy keyCode is 27', P.ESC_INIT.keyCode === 27 && P.ESC_INIT.which === 27);
  check('event bubbles and is cancelable', P.ESC_INIT.bubbles === true && P.ESC_INIT.cancelable === true);
  check('dialog selector covers role/aria/dialog', /role="dialog"/.test(P.DIALOG_SEL) && /aria-modal/.test(P.DIALOG_SEL) && /dialog\[open\]/.test(P.DIALOG_SEL));
  check('close selector is scoped by label/title/class', /aria-label\*="close"/.test(P.CLOSE_SEL) && /title\*="close"/.test(P.CLOSE_SEL));
}

// ---------- dismiss core ----------
function dismissEnv({ staysVisible = true } = {}) {
  const timers = [];
  const calls = [];
  const ctx = {
    console,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    pressEscape: () => calls.push('esc'),
    clickClose: () => calls.push('close'),
    isVisible: (node) => (node._visible !== undefined ? node._visible : staysVisible)
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(DISMISS + '\nglobalThis.__d = { dismiss, MAX_TRIES, CLOSE_DELAY_MS };', ctx);
  return { api: ctx.__d, timers, calls };
}

function fakeNode(visible) {
  const attrs = new Map();
  return {
    _visible: visible,
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    attrs
  };
}

section('Dismiss is capped and stops fighting');
{
  const env = dismissEnv();
  const node = fakeNode(true);
  check('first dismiss reports work done', env.api.dismiss(node) === true);
  check('attempt counter written to the node', node.attrs.get('data-omniai-esc-tries') === '1', [...node.attrs]);
  check('exactly one Escape replayed', env.calls.filter(c => c === 'esc').length === 1, env.calls);
  check('one delayed verification scheduled', env.timers.length === 1, env.timers.length);
  check('verification waits ~700ms', env.timers[0].ms === env.api.CLOSE_DELAY_MS, env.timers[0].ms);

  env.api.dismiss(node);
  env.api.dismiss(node);
  check('third attempt still allowed', node.attrs.get('data-omniai-esc-tries') === '3', node.attrs.get('data-omniai-esc-tries'));

  const before = env.calls.length;
  const fourth = env.api.dismiss(node);
  check('fourth attempt refused', fourth === false, fourth);
  check('fourth attempt sends nothing', env.calls.length === before, env.calls.length - before);
  check('max tries is 3', env.api.MAX_TRIES === 3);
}

section('Close button only after Escape visibly failed');
{
  const env = dismissEnv();
  env.api.dismiss(fakeNode(true));
  env.timers[0].fn();
  check('still-visible dialog gets one close click', env.calls.filter(c => c === 'close').length === 1, env.calls);

  const gone = dismissEnv();
  gone.api.dismiss(fakeNode(false));
  gone.timers[0].fn();
  check('vanished dialog gets no close click', gone.calls.filter(c => c === 'close').length === 0, gone.calls);
}

// ---------- Escape dispatch ----------
section('Escape reaches every listener layer');
{
  const log = [];
  const mk = (id) => ({ id, dispatchEvent: (e) => { log.push(`${id}:${e.type}`); return true; } });
  const active = mk('active');
  const body = mk('body');
  const html = mk('html');
  const doc = mk('document');
  const win = mk('window');
  const dialog = mk('dialog');
  doc.activeElement = active;
  doc.body = body;
  doc.documentElement = html;

  class FakeKeyboardEvent {
    constructor(type, init) { this.type = type; Object.assign(this, init); }
  }

  const ctx = { console, document: doc, window: win, KeyboardEvent: FakeKeyboardEvent };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(PURE + '\n' + PRESS + '\nglobalThis.__press = pressEscape;', ctx);
  ctx.__press(dialog);

  const down = log.filter(l => l.endsWith(':keydown'));
  check('keydown sent to 6 targets', down.length === 6, down);
  check('keyup sent to 6 targets', log.filter(l => l.endsWith(':keyup')).length === 6, log);
  ['active', 'dialog', 'body', 'html', 'document', 'window'].forEach(t => {
    check(`keydown reaches ${t}`, down.includes(`${t}:keydown`), down);
  });
}

section('Close click stays inside the dialog');
{
  const clicked = [];
  const btn = { click: () => clicked.push('btn') };
  const dialog = { querySelector: () => btn };
  const ctx = { console, isVisible: () => true };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(PURE + '\n' + CLICK + '\nglobalThis.__click = clickClose;', ctx);
  check('close button is clicked', ctx.__click(dialog) === true && clicked.length === 1, clicked);

  check('no button, no click', ctx.__click({ querySelector: () => null }) === false);

  const ctx2 = { console, isVisible: () => false };
  ctx2.globalThis = ctx2;
  vm.createContext(ctx2);
  vm.runInContext(PURE + '\n' + CLICK + '\nglobalThis.__click = clickClose;', ctx2);
  check('invisible button is not clicked', ctx2.__click({ querySelector: () => ({ click: () => clicked.push('hidden') }) }) === false && clicked.length === 1, clicked);
}

// ---------- source shape ----------
section('Source shape');
{
  check('never deletes page nodes', !/\.remove\(\)/.test(src) && !/removeChild/.test(src));
  check('the only click in the file is the dialog close button', (src.match(/\.click\(\)/g) || []).length === 1, (src.match(/\.click\(\)/g) || []).length);
  check('bails out on child frames', /window\.top !== window\.self/.test(src));
  check('the whole file is one strict-mode IIFE', /^\(function \(\) \{\n  'use strict';/m.test(src) && /^\}\)\(\);\s*$/m.test(src));
  check('no longer binds the "/" key (keyboard-shortcuts.js owns it)', !/addEventListener\('keydown'/.test(src));
}

console.log('');
if (failures.length === 0) {
  console.log(`PASS  ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL  ${failures.length} of ${passed + failures.length} checks failed:`);
for (const f of failures) console.log('  - ' + f);
process.exit(1);
