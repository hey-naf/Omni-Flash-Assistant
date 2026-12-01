// Guards the ChatGPT composer bug: a message that was already sent kept coming
// back into the message box.
//
//   node tests/draft-restore.mjs
//
// Measured from the live profile on 27 Nov 2026: the composer text was stored as
// `chatgptDraft_default_1408920511` — the TAB-WIDE fallback key — and
// restoreDraft() painted that key into whatever chat was open, including a brand
// new one. It was then written back as `chatgptDraft_<conversation>` by the
// `input` event setNativeValue() dispatches, which is how one message spread to
// every conversation in the tab and survived being sent.
//
// These checks fail if the fallback returns, if the echo is saved, or if a text
// that left this chat can be restored again.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const SAVER_SRC = readFileSync(join(HERE, '..', 'content', '02-draft-saver.js'), 'utf8').replace(/\r\n/g, '\n');

function between(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  if (s < 0) throw new Error(`marker not found: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  if (e < 0) throw new Error(`end marker not found after: ${startMarker}`);
  return src.slice(s, e);
}

const CODE = [
  between(SAVER_SRC, 'const MAX_DRAFTS = 30;', '\n  function handleSendAction('),
  between(SAVER_SRC, 'function handleSendAction(', '\n  function getElementText('),
  'globalThis.__api = { saveDraft, restoreDraft, clearDraft, handleSendAction, pruneDrafts, wasSentInThisTab, rememberSentText };'
].join('\n');

let passed = 0;
const failures = [];
function check(label, cond, extra) {
  if (cond) { passed++; return; }
  failures.push(label + (extra !== undefined ? `  (got: ${JSON.stringify(extra)})` : ''));
}

const store = new Map();
const session = new Map();
const ctx = {
  console,
  // Timers run at once: the 3-second send window would otherwise swallow every
  // later save in the same file. clearDraft() is already synchronous.
  setTimeout: (fn) => { if (typeof fn === 'function') fn(); return 0; },
  clearTimeout: () => {},
  siteType: 'chatgpt',
  tabId: 42,
  lastSendActionAt: 0,
  draftSaverEnabled: true,
  draftIgnoredKeywords: 'Ready?, veo, ok, hi, hello',
  currentTextarea: null,
  findTextarea: () => ctx.currentTextarea,
  getElementText: (el) => (el ? (el.value || el.textContent || '') : ''),
  setNativeValue: (el, val) => {
    el.value = val;
    // What the real helper does: dispatch `input` so React picks the text up.
    ctx.__api.saveDraft(val, { isTrusted: false });
  },
  chrome: {
    storage: {
      local: {
        get: async (keys) => {
          const out = {};
          (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (store.has(k)) out[k] = store.get(k); });
          return out;
        },
        set: async (obj) => { Object.entries(obj).forEach(([k, v]) => store.set(k, v)); },
        remove: async (keys) => { (Array.isArray(keys) ? keys : [keys]).forEach(k => store.delete(k)); }
      }
    }
  },
  sessionStorage: {
    getItem: (k) => (session.has(k) ? session.get(k) : null),
    setItem: (k, v) => session.set(k, v)
  }
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(CODE, ctx);
const api = ctx.__api;

let chatId = 'default_42';
ctx.getChatId = () => chatId;
const composer = () => ({ value: '', textContent: '' });
const typed = { isTrusted: true };
const synthetic = { isTrusted: false };

// ---------- the reported bug ----------
{
  // Typed once on the site's home page, never sent.
  chatId = 'default_42';
  await api.saveDraft('hello from the home page', typed);
  check('a typed message is saved for its own chat', store.get('chatgptDraft_default_42') === 'hello from the home page', [...store.keys()]);

  // Opening a conversation must not paint it there.
  chatId = 'abc-123';
  const box = composer();
  await api.restoreDraft(box);
  check('the tab-wide draft is NOT restored into a conversation', box.value === '', box.value);
  check('no copy was written under the conversation key', !store.has('chatgptDraft_abc-123'), [...store.keys()]);

  // The home page still gets its own draft back.
  chatId = 'default_42';
  const home = composer();
  await api.restoreDraft(home);
  check('the home page still restores its own draft', home.value === 'hello from the home page', home.value);
  check('restoring did not rewrite the draft through the synthetic input',
    store.get('chatgptDraft_default_42') === 'hello from the home page', store.get('chatgptDraft_default_42'));
}

// ---------- a sent message must not come back ----------
{
  store.clear();
  session.clear();
  chatId = 'conv-1';
  store.set('chatgptDraft_conv-1', 'already sent text');
  const box = composer();
  box.value = 'already sent text';
  ctx.currentTextarea = box;
  api.handleSendAction('enter_send');
  await new Promise(r => setTimeout(r, 0));
  check('sending clears the draft for that chat', !store.has('chatgptDraft_conv-1'), [...store.keys()]);
  check('the send is remembered', api.wasSentInThisTab('conv-1', 'already sent text'), session.get('omniai_sent_drafts'));

  // A stale copy (storage write that raced the send, restored backup, old build)
  // must be refused instead of painted back in.
  store.set('chatgptDraft_conv-1', 'already sent text');
  const after = composer();
  await api.restoreDraft(after);
  check('a stale copy of a sent message is not restored', after.value === '', after.value);
  check('the stale copy is deleted rather than left to be retried', !store.has('chatgptDraft_conv-1'), [...store.keys()]);
}

// ---------- manual clear sticks ----------
{
  store.clear();
  session.clear();
  chatId = 'conv-2';
  await api.saveDraft('delete me', typed);
  check('draft saved before the clear', store.get('chatgptDraft_conv-2') === 'delete me');
  await api.saveDraft('', typed);
  check('emptying the composer deletes the draft', !store.has('chatgptDraft_conv-2'), [...store.keys()]);
  const box = composer();
  await api.restoreDraft(box);
  check('nothing is restored after the manual clear', box.value === '', box.value);
}

// ---------- the echo is not typing ----------
{
  store.clear();
  session.clear();
  chatId = 'conv-3';
  const box = composer();
  await api.saveDraft('restored text', typed);
  await api.restoreDraft(box);
  check('the draft is restored into an empty composer', box.value === 'restored text', box.value);
  check('the synthetic input did not create a second copy', store.size === 1, [...store.keys()]);

  // The user edits the restored text: a trusted event is a real draft again.
  await api.saveDraft('restored text, edited', typed);
  check('a trusted edit is saved', store.get('chatgptDraft_conv-3') === 'restored text, edited', store.get('chatgptDraft_conv-3'));

  // Same text, still in the box, route changed: the site's synthetic input must not
  // turn our restore into a draft for the chat we just landed in.
  chatId = 'conv-3b';
  await api.saveDraft('restored text', synthetic);
  check('an echo of our own text is not copied into the next chat', !store.has('chatgptDraft_conv-3b'), [...store.keys()]);

  // An untrusted echo of text the user did NOT type here must not be saved.
  store.clear();
  chatId = 'conv-4';
  await api.saveDraft('pasted by the site itself', synthetic);
  check('an untrusted write that is not our own echo still saves', store.get('chatgptDraft_conv-4') === 'pasted by the site itself', [...store.keys()]);
}

// ---------- clearDraft only touches the chat it is told about ----------
{
  store.clear();
  session.clear();
  store.set('chatgptDraft_conv-5', 'conversation draft');
  store.set('chatgptDraft_default_42', 'unsent home page draft');
  chatId = 'conv-5';
  await api.clearDraft('conv-5');
  check('the conversation draft is gone', !store.has('chatgptDraft_conv-5'), [...store.keys()]);
  check('the unsent home page draft survives', store.get('chatgptDraft_default_42') === 'unsent home page draft', [...store.keys()]);
}

// ---------- non-empty composer is never overwritten ----------
{
  store.clear();
  session.clear();
  chatId = 'conv-6';
  store.set('chatgptDraft_conv-6', 'stored draft');
  const box = composer();
  box.value = 'text the user is typing right now';
  await api.restoreDraft(box);
  check('a composer that already has text is left alone', box.value === 'text the user is typing right now', box.value);
}

console.log('');
if (failures.length === 0) {
  console.log(`PASS  ${passed} checks`);
  process.exit(0);
}
console.log(`FAIL  ${failures.length} of ${passed + failures.length} checks failed:`);
for (const f of failures) console.log('  - ' + f);
process.exit(1);
