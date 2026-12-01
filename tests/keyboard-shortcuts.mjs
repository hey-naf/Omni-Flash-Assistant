// Tests for keyboard-shortcuts.js - the "/" search shortcut.
//
//   node tests/keyboard-shortcuts.mjs
//
// Both site entries are pinned to markup that was measured on the real pages,
// so a "cleaned up" selector fails here instead of silently doing nothing in
// the browser. The decision function is pure on purpose: swallowing "/" on a
// page with nothing to focus is the failure mode worth guarding.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC_PATH = join(HERE, '..', 'keyboard-shortcuts.js');
const src = readFileSync(SRC_PATH, 'utf8');

function slice(startMarker, endMarker, trailer = 0) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker.slice(0, 60)}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker.slice(0, 60)}`);
  return src.slice(s, e + trailer);
}

const PURE = slice('// ---- pure core', '// ---- end pure core ----');

let passed = 0;
const failures = [];
function check(label, cond, extra) {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
}
function section(name) { console.log(`\n${name}`); }

const ctx = { console };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(PURE + '\nglobalThis.__k = { SITES, siteFor, isTypingTarget, scoreSearchBox, pickSearchBox, anyVisible, decideAction, isUsableTrigger };', ctx);
const K = ctx.__k;

section('Host table');
{
  check('pixabay.com matches', K.siteFor('pixabay.com')?.name === 'pixabay', K.siteFor('pixabay.com')?.name);
  check('www.pixabay.com matches', K.siteFor('www.pixabay.com')?.name === 'pixabay');
  check('a pixabay subdomain matches', K.siteFor('cdn.pixabay.com')?.name === 'pixabay');
  check('fitgirl-repacks.site matches', K.siteFor('fitgirl-repacks.site')?.name === 'fitgirl');
  check('www.fitgirl-repacks.site matches', K.siteFor('www.fitgirl-repacks.site')?.name === 'fitgirl');
  check('uppercase host still matches', K.siteFor('PIXABAY.COM')?.name === 'pixabay');

  check('lookalike domain rejected', K.siteFor('notpixabay.com') === null, K.siteFor('notpixabay.com')?.name);
  check('suffix trick rejected', K.siteFor('pixabay.com.evil.com') === null, K.siteFor('pixabay.com.evil.com')?.name);
  check('unlisted site rejected', K.siteFor('example.com') === null);
  check('empty host rejected', K.siteFor('') === null);
  check('null host rejected', K.siteFor(null) === null);
}

section('Site entries match the measured markup');
{
  const pb = K.siteFor('pixabay.com');
  const fg = K.siteFor('fitgirl-repacks.site');

  check('pixabay needs no opener (box is already in the header)', pb.open === '', pb.open);
  check('pixabay box selector covers type=search', /input\[type="search"\]/.test(pb.box), pb.box);
  check('pixabay box selector covers role=searchbox', /role="searchbox"/.test(pb.box), pb.box);
  check('pixabay box selector covers name=search', /name="search"/.test(pb.box), pb.box);

  check('fitgirl has an opener', typeof fg.open === 'string' && fg.open.length > 0, fg.open);
  check('fitgirl opener is the search toggle', /search-toggle/.test(fg.open), fg.open);
  check('fitgirl box is scoped to #search-container', /#search-container/.test(fg.box), fg.box);
  check('fitgirl box is scoped to form.search-form', /form\.search-form/.test(fg.box), fg.box);
}

section('Search box scoring');
{
  // Copied from Naf's console dump, 27 Oct 2026.
  const pixabayReal = {
    tagName: 'INPUT', type: 'search', name: 'search', placeholder: 'Search Pixabay', inputMode: 'search',
    getAttribute: (k) => (k === 'role' ? 'searchbox' : null), closest: () => null
  };
  const vendor = { tagName: 'INPUT', type: 'text', name: 'vendor-search-handler', placeholder: 'Search…', id: 'vendor-search-handler' };
  // Copied from the fitgirl-repacks.site HTML, 27 Oct 2026.
  const fitgirlField = { tagName: 'INPUT', type: 'search', name: 's', placeholder: 'Search …', closest: (s) => (s.includes('form') ? {} : null) };

  check('pixabay box is usable', K.scoreSearchBox(pixabayReal) > 0, K.scoreSearchBox(pixabayReal));
  check('pixabay box beats Chrome\'s vendor-search-handler', K.scoreSearchBox(pixabayReal) > K.scoreSearchBox(vendor), [K.scoreSearchBox(pixabayReal), K.scoreSearchBox(vendor)]);
  check('pick returns the pixabay box', K.pickSearchBox([vendor, pixabayReal]) === pixabayReal);
  check('fitgirl field is usable', K.scoreSearchBox(fitgirlField) > 0, K.scoreSearchBox(fitgirlField));

  check('hidden input rejected', K.scoreSearchBox({ tagName: 'INPUT', type: 'hidden', name: 's' }) === -1);
  check('disabled input rejected', K.scoreSearchBox({ tagName: 'INPUT', type: 'search', disabled: true }) === -1);
  check('readonly input rejected', K.scoreSearchBox({ tagName: 'INPUT', type: 'search', readOnly: true }) === -1);
  check('non-input rejected', K.scoreSearchBox({ tagName: 'DIV' }) === -1);
  check('null rejected', K.scoreSearchBox(null) === -1);
  check('pick tolerates an empty list', K.pickSearchBox([]) === null);
}

section('Typing targets are left alone');
{
  check('input', K.isTypingTarget({ tagName: 'INPUT' }) === true);
  check('textarea', K.isTypingTarget({ tagName: 'TEXTAREA' }) === true);
  check('select', K.isTypingTarget({ tagName: 'SELECT' }) === true);
  check('contenteditable', K.isTypingTarget({ tagName: 'DIV', isContentEditable: true }) === true);
  check('plain div', K.isTypingTarget({ tagName: 'DIV' }) === false);
  check('null', K.isTypingTarget(null) === false);
}

section('A hidden dialog must not block "/"');
{
  const vis = (el) => el.id === 'shown';
  check('no dialogs -> not blocking', K.anyVisible([], vis) === false);
  check('one hidden dialog -> not blocking', K.anyVisible([{ id: 'hidden' }], vis) === false);
  check('two hidden dialogs -> not blocking', K.anyVisible([{ id: 'hidden' }, { id: 'hidden' }], vis) === false);
  check('a visible dialog -> blocking', K.anyVisible([{ id: 'hidden' }, { id: 'shown' }], vis) === true);
  check('null list -> not blocking', K.anyVisible(null, vis) === false);
}

section('What "/" should do');
{
  const pb = K.siteFor('pixabay.com');
  const fg = K.siteFor('fitgirl-repacks.site');

  check('unlisted host -> nothing', K.decideAction(null, true, true) === 'none');
  check('visible box -> focus', K.decideAction(pb, true, false) === 'focus');
  check('visible box wins even if an opener exists', K.decideAction(fg, true, true) === 'focus');
  check('hidden box + opener -> open then focus', K.decideAction(fg, false, true) === 'open');
  check('hidden box, no opener on the page -> nothing', K.decideAction(fg, false, false) === 'none');
  check('site without an opener never opens', K.decideAction(pb, false, true) === 'none');
}

section('The opener must not need to be visible');
{
  // FitGirl's opener is <a href="#search-container" class="screen-reader-text">:
  // 1x1 px, clipped, and the only thing that opens the box.
  const srOnly = { tagName: 'A', className: 'screen-reader-text', getAttribute: () => null };
  check('screen-reader-only anchor is a usable trigger', K.isUsableTrigger(srOnly) === true);
  check('plain anchor is usable', K.isUsableTrigger({ tagName: 'A' }) === true);
  check('disabled button is not usable', K.isUsableTrigger({ tagName: 'BUTTON', disabled: true }) === false);
  check('aria-disabled is not usable', K.isUsableTrigger({ tagName: 'A', getAttribute: (k) => (k === 'aria-disabled' ? 'true' : null) }) === false);
  check('missing trigger is not usable', K.isUsableTrigger(null) === false);
}

section('Source shape');
{
  check('listens on window in the capture phase', /window\.addEventListener\('keydown', onKeydown, true\)/.test(src));
  check('binds the key exactly once', (src.match(/addEventListener\('keydown'/g) || []).length === 1, (src.match(/addEventListener\('keydown'/g) || []).length);
  check('bails out on child frames', /window\.top !== window\.self/.test(src));
  check('the whole file is one strict-mode IIFE', /^\(function \(\) \{\n  'use strict';/m.test(src) && /^\}\)\(\);\s*$/m.test(src));
  check('only "/" is intercepted', /if \(e\.key !== '\/'\) return;/.test(src));
  check('modifier combos are ignored', /e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey/.test(src));
  check('the opener is not gated on visibility', !/isVisible\(trigger\)/.test(src));
  check('focus after open retries instead of betting on one delay', /OPEN_RETRY_MS/.test(src) && /focusAfterOpen\(site, 0\)/.test(src));
  check('the opener is dispatched, not clicked (no hash jump)', /dispatchEvent\(new MouseEvent\('click'/.test(src));
}

console.log('');
if (failures.length === 0) {
  console.log(`PASS  ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL  ${failures.length} of ${passed + failures.length} checks failed:`);
for (const f of failures) console.log('  - ' + f);
process.exit(1);
