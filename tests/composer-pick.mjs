// Guards composerFor(), the "which composer owns this keystroke" picker.
//
//   node tests/composer-pick.mjs
//
// The bug this file exists for (measured 2 Nov 2026 on one long chat): FOUR
// elements matched the chatgpt composer selector, findTextarea() returned the
// first visible one (index 1), and the caret was in another one. Both keydown
// guards were written as `!ta.contains(e.target)`, so every Ctrl+Enter
// returned early: nothing sent, nothing swallowed, nothing logged. A fresh
// chat holds a single composer, which is why only that conversation broke.
//
// Like the other suites, this reads the real source and runs the real
// function in a vm. Only the DOM is faked, and only what composerFor touches.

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
  slice('function composerFor(target) {', '\n  // ===== FIND SUBMIT/SEND BUTTON ====='),
  'globalThis.__api = { composerFor };'
].join('\n');

// ---------- fake DOM ----------
const withContains = (node) => {
  node.children = [];
  node.contains = (t) => {
    let p = t;
    while (p) { if (p === node) return true; p = p.parentElement; }
    return false;
  };
  return node;
};

function body() {
  return withContains({
    tagName: 'BODY',
    parentElement: null,
    getAttribute: () => null
  });
}

function el({ tag = 'DIV', ce = null, parent = null } = {}) {
  const node = withContains({
    tagName: tag,
    parentElement: parent,
    getAttribute: (n) => (n === 'contenteditable' ? ce : null)
  });
  if (parent) parent.children.push(node);
  return node;
}

function build(docBody, findTextarea = () => null) {
  const ctx = { document: { body: docBody }, findTextarea, console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  return ctx.__api;
}

// ---------- tiny runner ----------
let passed = 0;
const failures = [];
const check = (label, cond, extra) => {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
};
const section = (name) => console.log(`\n${name}`);

// ---------- tests ----------
section('The measured long chat: four composers, caret in the third');
{
  const b = body();
  const c = [0, 1, 2, 3].map(() => el({ ce: 'true', parent: b }));
  const caret = el({ tag: 'P', parent: c[2] });
  // findTextarea() as it really behaved: first visible match, index 1.
  const api = build(b, () => c[1]);

  check('the composer holding the caret wins', api.composerFor(caret) === c[2]);
  check('not the first composer', api.composerFor(caret) !== c[0]);
  check('not the one findTextarea() returns', api.composerFor(caret) !== c[1]);
}

section('A keystroke outside every composer is left alone');
{
  const b = body();
  const composer = el({ ce: 'true', parent: b });
  const stray = el({ tag: 'SPAN', parent: b });
  const api = build(b, () => composer);
  check('outside input -> null, so the key is not swallowed', api.composerFor(stray) === null);
}

section('The fallback still accepts a composer it really owns');
{
  const b = body();
  const wrapper = el({ tag: 'DIV', parent: b }); // not contenteditable, e.g. role=textbox
  const caret = el({ tag: 'P', parent: wrapper });
  const api = build(b, () => wrapper);
  check('composer without contenteditable is accepted when it owns the caret', api.composerFor(caret) === wrapper);
}
{
  const b = body();
  const wrapper = el({ tag: 'DIV', parent: b });
  const other = el({ tag: 'DIV', parent: b });
  const caret = el({ tag: 'P', parent: wrapper });
  const api = build(b, () => other);
  check('a findTextarea() node that does not own the caret is rejected', api.composerFor(caret) === null);
}

section('Textarea sites');
{
  const b = body();
  const ta = el({ tag: 'TEXTAREA', parent: b });
  const api = build(b);
  check('target IS the textarea -> the textarea', api.composerFor(ta) === ta);
}

section('contenteditable="false" is not a composer');
{
  const b = body();
  const outer = el({ ce: 'true', parent: b });
  const inner = el({ ce: 'false', parent: outer });
  const caret = el({ tag: 'SPAN', parent: inner });
  const api = build(b);
  check('the walk continues past contenteditable="false"', api.composerFor(caret) === outer);
}

section('Nothing to resolve');
{
  const b = body();
  const api = build(b, () => null);
  check('body itself is never a composer', api.composerFor(b) === null);
  check('null target -> null', api.composerFor(null) === null);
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
