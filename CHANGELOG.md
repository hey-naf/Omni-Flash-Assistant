# Omni-Flash Assistant - Changelog

## [4.27.2]
### Removed - Seven VPN Auto-Off Links
- **Gone from Extension Rules:** `app.notion.com`, `claude.ai`, `chat.qwen.ai`, `gemini.google.com`, `chat.deepseek.com`, `chat.z.ai`, and `ridomovies.su`. They are no longer in `Settings.json`, `Settings - Copy.json`, or the profile-sync template, so a settings sync cannot bring them back.
- **Stored rules are cleaned on startup/update:** `migrateExtRules()` now removes those hosts from every saved rule, repoints `rule.url` to a surviving link, and drops a rule that has no links left. Old `labs.google` rules are still purged. CyberGhost, Proton, and the selected extensions are untouched.
- **Not removed elsewhere:** these domains remain supported as chat/media sites for drafts, lazy copy, seek/volume keys, and the side panel. Only the VPN auto-off rule links were removed, as asked. `accounts.google.com`, `studio.youtube.com`, and `elevenlabs.io/app` were left alone because they were not in your list.
- `tests/smoke.mjs` is up to **81 checks**. The new section proves all seven hosts are purged, surviving links and extension IDs are preserved, a retired-only rule is dropped, and dead `labs.google` rules still go.
- **After updating:** press **Reload** on `chrome://extensions` if Chrome keeps the old worker. The next startup migration will scrub the saved rules in each profile.

## [4.27.1]
### Fixed - Proton Could Still Be Off After A Chrome Launch
- **What you saw:** Chrome opened with Proton VPN disabled even though it should default to ON. The live log from Profile 3 showed `chrome_update` followed by the old `Scanning all tabs for extension rules...` and `Skip jplg…: already OFF before the rule ran — leaving it alone` lines. The 4.27.0 source contains neither line, so the browser was running a stale service worker — an unpacked extension is not guaranteed to reload its worker just because the source files changed.
- **Why it stayed off:** that old build never claimed a Proton it found already disabled. With no entry in `deactivatedExtIds`, the restore pass had nothing to switch back on when focus moved from YouTube Studio to Flow. `chrome://extensions` correctly reported `Extension disabled by Omni-Flash Assistant` because the disable reason was still ours.
- **The remaining gap in 4.27.0:** at launch, if a restricted page was already in front, `ensureProtonOn()` left Proton off but did not claim it. If the rule pass did not run for that same tab, the VPN stayed orphaned. The launch check now claims an already-off Proton in that case too — no `setEnabled` call, only the ownership record the restore pass needs.
- This is a bug fix inside the 4.27.0 default, not a new feature: Proton is still ON unless a restricted page is the focused tab, and both panel switches still outrank the default.
- `tests/smoke.mjs` is up to **75 checks**. The new one asserts that the launch check leaves Proton off on a restricted page *and* claims it for later restore; removing the claim fails it.
- **Action needed once:** if Chrome still shows the old build after updating, open `chrome://extensions` and press **Reload** on Omni-Flash Assistant. The version bump asks Chrome to refresh the unpacked extension, but a manual reload is the reliable way to evict a cached service worker.

## [4.27.0]
### Added - Proton VPN Is ON Unless A Restricted Page Is In Front
- **The standing rule, in code.** Proton VPN is switched back on at every Chrome launch, in every profile. `ensureProtonOn()` runs from `runtime.onStartup` (and `onInstalled`, so an update that lands on a disabled Proton fixes it immediately), reads the extension's real state through `chrome.management`, and turns it on when it is off — no rule match, no ownership record needed. That also heals the orphaned installs 4.25.2 could not: a Proton switched off with an empty `deactivatedExtIds` is back on at the next launch.
- **It does not fight your own switches.** If the Extension Rules master switch is off, or the header VPN toggle left `manualVpnDisabled` set, the launch check logs why and leaves Proton alone. Those are deliberate "stop managing this" signals; say the word and the launch check overrides them instead.
- **A background tab can no longer switch the VPN off.** `tabs.onUpdated` fires for every tab, so a restricted page opened in the background used to disable Proton while you were reading something else. `applyExtRules()` now takes `{ requireFocus, tabId }` and skips `disable` rules for a tab that does not own the focus; `tabs.onActivated`, `windows.onFocusChanged` and `scanAndSyncExts()` (which used to walk every tab) all pass it. CyberGhost and Urban VPN sit in the same rule and get the same gate — a background tab no longer switches anything off.
- **An already-off Proton is claimed now.** The old policy was "it was off before we arrived, leave it alone", which meant a Proton that was off when you opened a restricted page stayed off after you left. Proton is claimed without a `setEnabled` call, so leaving restores it. Every other extension keeps the old rule; `tests/smoke.mjs` asserts both halves.
- The restore side was already in place from 4.26.1 (focus changes, tab close, navigation, another window/profile), so the round trip is now: leave a restricted page → Proton back on, immediately.
- `tests/smoke.mjs` grew from 54 to **74 checks**: a background restricted tab leaves Proton on and claims nothing, the focused one still switches it off, no focused Chrome window counts as "not in focus", launch heals a disabled Proton, an already-on one gets no call, a restricted page in front keeps it off, both panel switches outrank the default, a Proton that refuses to start is claimed for the retry, and the wiring is asserted by source. Removing the focus gate fails 3 of them; removing the launch call fails 1; removing the Proton claim fails 1.

### Fixed - A Sent ChatGPT Message Came Back Into The Composer
- **What you saw:** open `chatgpt.com` and the message box already held a message you had sent — in a brand-new chat as well as inside a conversation — and deleting it brought it back later.
- **Measured cause (live profile storage, 27 Nov 2026):** the text was stored as `chatgptDraft_default_1408920511` — the **tab-wide** key — with a second copy under the conversation's own key. `restoreDraft()` looked up the chat's draft and then fell back to `${siteType}Draft_default_<tabId>` and `${siteType}Draft_default`, so a message typed once followed you into every conversation in that tab, including a brand-new chat. It also wrote itself back: `setNativeValue()` dispatches an `input` event to wake the site's React state, the draft saver listens to `input`, so the restored text was saved again under whatever chat was open. That is how one message multiplied across chats, and why it survived being sent.
- **Restore is per chat now.** Only `${siteType}Draft_<chatId>` is read. A draft typed on the site's home page stays on the home page — same tab, same key, so a reload still gets it back — and never appears inside a conversation.
- **Our own insertion is not typing.** A synthetic `input` whose text is exactly what `restoreDraft()` just painted is ignored, so a restore can no longer become a draft for the next chat it lands in. A trusted event carrying the same text is still saved.
- **A sent message is remembered per tab.** `handleSendAction()` stores a hash of the text that left each chat in `sessionStorage` (20 entries, dies with the tab). If a copy of it ever turns up as a stored draft, `restoreDraft()` deletes it instead of painting it back — reload included.
- **`clearDraft()` only clears its own chat.** It used to delete the tab-wide and `default` keys too, which threw away a genuinely unsent draft left on the home page because you sent something in a conversation.
- **Enter during IME composition no longer clears the draft.** A `keydown` with `isComposing` (or `keyCode 229`) is a commit, not a send; treating it as one threw the draft away mid-sentence.
- **The send-button click check uses `resolveSendButton()`.** ChatGPT's first send control in DOM order is a hidden, disabled legacy button; `findSendButton()` skipped it, so a click on the real button never matched here and the draft was never cleared.
- `tests/draft-restore.mjs` added: **20 checks** built on the measured key names. Re-introducing the tab-wide fallback fails "the tab-wide draft is NOT restored into a conversation" with the exact reported symptom; removing the echo guard fails "an echo of our own text is not copied into the next chat"; restoring the old `clearDraft()` sweep fails "the unsent home page draft survives". `npm test` now runs eight suites (74 + 11 + 10 + 43 + 60 + 5 + 23 + 20).
- **One-off, not cleaned up for you:** the stale key behind this may still sit in that tab's storage, so its home page can show the old text once. It is a normal draft now — delete it from Drafts (or it ages out of the 30) and nothing will repaint it.

## [4.26.1]
### Fixed - VPN Stayed Off After You Left A Watched Tab
- **What you saw:** Proton VPN switched off on the watched links (e.g. `accounts.google.com`, `chat.qwen.ai`) but did not come back on when those tabs were no longer in focus.
- **Cause 1 — the wrong tab was checked.** The restore pass asked for `chrome.tabs.query({ active: true, currentWindow: true })`. When focus moved to another Chrome window or another application — normal with several profiles open — that query could still resolve to the watched tab, so the extension decided a watched page was in focus and never restored. It now uses the same focused-window lookup as the Auto Click gate (`getFocusedTab()`): a tab in another window, or no focused Chrome window at all, counts as "not in focus" and releases the VPN. `windows.onFocusChanged` now triggers the check directly, so the restore is immediate instead of waiting for the 30-second alarm.
- **Cause 2 — the restore could overtake the disable.** `checkAndRestoreDeactivatedExts()` read `deactivatedExtIds` outside the ownership lock. A tab event could read an empty list while a disable was still queued, skip the restore entirely, and leave Proton off with no later trigger; another interleaving could clear a claim while the VPN was still off. The decision and its restore now run inside `withExtOwnershipLock()` alongside the rule pass.
- `tests/smoke.mjs` grew from 43 to **54 checks**: a focused watched tab keeps the VPN off, focus in another window restores it, no focused window restores it, focus back onto a watched tab re-applies the disable rule, and a restore cannot overtake a queued disable. Reverting the fix fails 11 of them.
- **Already-orphaned installs are still not self-healing:** if Proton is off with an empty `deactivatedExtIds` record, Chrome does not expose who disabled it through `chrome.management`, so flip Proton on once. This release stops the recurrence.

## [4.26.0]
### Fixed - Two VPN Jobs Could Erase Each Other's Ownership
- `deactivatedExtIds` is the only record of "we switched this VPN off, so we must switch it back on". Every path used to read the whole list, wait on `chrome.management`, then write the whole list back. With two tabs hitting watched URLs together, both could read `[]` and the second write threw away the first claim. That is the 4.25.2 orphan bug coming back under a different trigger.
- All ownership changes now go through one chain in `background.js` (`withExtOwnershipLock`). Rule matching, restore, master-switch-off and the header toggle queue up instead of interleaving. `restoreExts()` re-reads the list under the lock so a claim made while it waited cannot be lost.
- `tests/smoke.mjs` is up to **43 checks**. Removing the lock fails the overlapping-pass check with only CyberGhost left in the list.

### Fixed - The Instant VPN Button Guessed And Wiped Claims
- It used to decide from "is any target on?" and then set **all** targets to that state. Turning off claimed extensions that were already off by hand; turning on wrote `deactivatedExtIds: []` even when `setEnabled()` threw. The master-switch-off path also re-enabled every ID in every rule, including ones the extension never touched.
- The toggle now runs in the worker under the same lock. Each disable is claimed only after confirming it was on; an already-off extension is left alone. Re-enable keeps the claim on anything that stays off. Master-switch-off restores owned IDs only.
- Removing the single-click or ownership guard in the tests fails them; both guards are proven.

### Fixed - Draft And Auto-Send Listeners Piled Up
- `initDraftForTextarea()` could be handed the same element repeatedly when a composer re-rendered. Each visit added another input/keyup/change/paste listener and another auto-send timer, so one keystroke saved the draft several times.
- `WeakSet` guards in `02-draft-saver.js` and `10-observers.js` wire a textarea once, and switching composers clears the previous timer. New `tests/draft-listeners.mjs` (5 checks) fails two of them when the guard is removed.

### Fixed - Auto Click Fired Twice
- `simulateClick()` called `el.click()` and then dispatched a second synthetic `click`. One rule could create two projects or flip a toggle back at once. The synthetic click is gone; `tests/autoclick-gate.mjs` now asserts only one click path remains.

### Removed - Claude Counter
- Removed the `claude-counter/` content scripts, bridge and tokenizer, the panel switch, the export checkbox, the `claudeCounterEnabled` setting from both Settings files and the sync whitelist, and `tests/claude-counter.mjs`. Past CHANGELOG entries are kept as history.

## [4.25.2]
### Fixed - Proton VPN Stayed Off Forever After One Failed Restore
- **What you saw:** open Chrome, find Proton VPN switched off in `chrome://extensions`, although you had turned it on. It is not Proton's bug and not Chrome disabling it. Chrome records the author of a disable in `Secure Preferences` → `extensions.settings.jplgfhpmjnbigmhklmmbgecoobifkmpa`: `disable_reasons: [134217728]` (`DISABLE_BY_ANOTHER_EXTENSION`, `1 << 27`) and `disable_reason_by_extension_id: "hgpklkenkodohnekknocgjelbplifbae"` — this extension. Anything you switch off by hand reads `[1]` (`DISABLE_USER_ACTION`) instead, so the two are never confused. Same finding in all six profiles that have Proton installed.
- **The leak:** `restoreExts()` wrote `deactivatedExtIds: []` after the loop whether or not `setEnabled(id, true)` had worked. One failed or interrupted re-enable left the VPN disabled with no record that we did it. `checkAndRestoreDeactivatedExts()` returns early on an empty list, and `applyExtRules()` deliberately never claims an extension that is already off — so from then on every rule match logged `Skip …: already OFF before the rule ran — leaving it alone` and nothing could ever switch it back on. Naf's stored log shows that line from 1:50 PM to 10:17 PM with zero `Turned OFF` and zero `Auto-Restore` entries, and `deactivatedExtIds: []` while Proton was off.
- **A claim now survives a failed restore.** `enableExtsAndKeepFailures()` re-reads the extension after `setEnabled(id, true)` and drops the claim only once Chrome confirms it is on. A thrown call or a silent no-op keeps the ID in `deactivatedExtIds`, so the next 30-second check retries instead of forgetting. IDs that are no longer installed are dropped, since there is nothing left to restore.
- **The claim is written before the disable.** `applyExtRules()` used to switch the extension off and *then* record it. A worker that died between the two left a real disable with no record — an instant orphan. Ownership is written first and rolled back if the disable throws; the worst case of the new order is owning something that is still on, which restore releases harmlessly.
- **Two more blind clears removed.** The `extEnabled === false` paths in `scanAndSyncExts()` and `applyExtForUrl()` also wiped the list unconditionally. Both go through the same verified helper now, and only keep claims they already held. `scanAndSyncExts()` additionally returned early when `extRules` was empty, before ever reaching the restore pass, so deleting every rule stranded whatever was owned.
- `tests/smoke.mjs` grew from 27 to **34 checks**: a thrown enable and a no-op enable must both keep the claim, a failed disable must leave no claim behind, and an empty rule list must still release an owned extension. Putting the old `set({ deactivatedExtIds: [] })` back fails 2 of them.
- **Already-orphaned installs are not self-healing, by design.** Chrome exposes `disable_reasons` in `Secure Preferences` but not through `chrome.management`, so once the record is gone the extension cannot tell "we left this off" from "the user switched it off by hand" — and force-enabling on that guess is the 4.21.4 bug all over again. Flip Proton VPN back on once; this release is what stops it recurring.

## [4.25.1]
### Changed - Auto Click Icon Is The Pointer Naf Supplied
- The header gate's icon is now the pointer/hand path Naf provided (`M 22 20 L 84 45 L 55 54 L 44 84 Z`, `stroke-width="14"`, round joins) instead of the Lucide mouse-pointer outline. It reads as a click rather than a cursor at 13px, and it still takes its colour from the button, so green/red ON/OFF is unchanged.
- Sized to 13×13 like the other header buttons; the stroke's reach (7 units either side of every vertex) stays inside the 0–100 viewBox, so nothing is clipped.
- No behaviour change — `tests/autoclick-gate.mjs` still passes all 22 checks.

## [4.25.0]
### Added - One-Click Auto Click Gate In The Header
- **A second icon after the gear** toggles Auto Click without opening More → Auto Click. Green means armed, red means nothing is clicked automatically; the tooltip spells out which state you are in. Same flag as the panel switch (`autoClickEnabled`), so the two can never disagree.
- **Your rules are never rewritten.** The old master switch did this on every toggle: `_savedClickStates = rules.map(r => r.enabled)` then `rules.forEach(r => r.enabled = false)`, and on the way back it restored the saved array. Any rule you had deliberately switched off came back armed, and a page reload while it was off could lose the saved array entirely. Both the header button and the More panel switch now go through one function, `setAutoClickMaster()`, which writes the flag and nothing else — the rules array is not touched, not even re-saved.
- **It bites on the click.** `flowmate-content.js` now listens to `chrome.storage.onChanged` for `autoClickEnabled` / `autoClickRules` and re-reads them immediately. Before, the gate was only re-read when the background managed to send `rulesUpdated`, which an idle MV3 worker can delay — a rule could still fire a second after you switched it off.
- Turning it off stops the rules engine only. Auto-Send and a queue you started yourself keep their own switches; say the word and they join the gate too.
- **Fixed on the way through:** `sidepanel.js` called `renderClickRules()`, which does not exist (the function is `renderClicks`). The ReferenceError aborted the rest of the `chrome.storage.onChanged` listener, so a rules change never redrew the list and the `syncKeys → loadSettings()` branch below it never ran.
- `tests/autoclick-gate.mjs` added: **22 checks** — a full off/on cycle deep-compares the rules array byte-for-byte, including the rule the user had already switched off, plus the wiring (button present, both switches routed through the gate, no `_savedClickStates` left, content script listens to storage). Re-adding `rules.forEach(r => r.enabled = false)` fails 4 of them. `npm test` now runs seven suites (27 + 11 + 10 + 43 + 60 + 30 + 22).

## [4.24.0]
### Fixed - The Bar Followed You Into The Next Account
- **Cause:** usage was cached per **org id** only. After a switch, a fresh page can still resolve the *previous* account's org — the `lastActiveOrg` cookie outlives a logout, and the cached org id is trusted whenever `/api/organizations` cannot be fetched (`usable()` fails open on an empty list). `loadScopedUsage()` then loaded that org's cache, so the new account opened on the old account's 83%. Nothing on the page ever disagreed, so the number just sat there.
- **Accounts are now identified by email.** The counter asks the page who is signed in (`/api/account`, falling back to `/api/bootstrap`; both read through the bridge, so cookies go along). The profile button you pointed at is the second source: opening it prints the address in `[data-testid="user-menu-header"]`, and that is adopted as a hint when it disagrees. Every stored number is now keyed `<email>|<orgId>`.
- **A switch wipes before it loads.** `handleAccountChange()` drops the org id, the org list and the live usage state, hides the row, then loads *only* the new account's own cache — the new account starts blank instead of inheriting a mark.
- **Switching back restores the mark, and only until the window ends.** Each entry keeps its own `resets_at`, so returning mid-window shows the old 83% with its original reset time; once that time has passed the stored value reads 0% instead. That is the 5-hour rule you described, and it is decided by the timestamp, not by when the page was opened.
- Pre-4.24 entries sit under the bare org id. They are copied once into the account scope, but only when the org is in that account's own list — an org the account does not list is never adopted.
- **Reset time is absolute now.** The row prints `Session: 83% · resets at 1:40 PM` (your locale's clock, day marker when the reset is not today, e.g. `tomorrow 2:10 AM` / `Thu 3:00 PM` for the weekly bar). The countdown did not disappear: hover either bar and the tooltip still says `Resets at 1:40 PM (in 3h 23m)`. The label is rewritten only when the rendered string actually changes, so it cannot fight the 0% rollover or an at-limit notice.
- `tests/claude-counter.mjs` added: **30 checks** — email normalisation, per-account scoping (same org + different email must not share a scope), the today / tomorrow / weekday branches, and the wiring that must not drift (account resolved before org, switch clears org + org list + row, no countdown left in a row label). Pointing `cacheScopeFor()` back at the bare org id fails 2 of them. `npm test` now runs six suites (27 + 11 + 10 + 43 + 60 + 30).
- **Caveat, not yet measured live:** if both account endpoints refuse (signed out, or a blocker), the counter falls back to the old org-only scoping rather than guessing. The recovery path is the profile menu — open it once and the email is read from the popup.

## [4.23.2]
### Fixed - Ctrl+Enter Died On One Long Chat
- **Measured cause (console probe, 2 Nov 2026):** that chat held **four** elements matching the composer selector. `findTextarea()` returns `candidates[0]`, the first *visible* match, which was index 1, and the caret was in a different one. Both keydown guards were written `if (!ta || !ta.contains(e.target)) return;`, so every Ctrl+Enter returned before the swallow: nothing sent, nothing eaten, nothing logged. A fresh chat holds one composer, which is why every other conversation was fine and only this one was dead. The same chat also has **no `<form>` ancestor** (`hasForm: false`), so the `requestSubmit()` fallback could never have rescued it either.
- `composerFor(target)` (new, `content/01-dom-utils.js`) resolves the editor from the event target: nearest `contenteditable` ancestor, else a textarea/input target, else the site selector **only when it really owns the target**. It returns `null` otherwise, so a keystroke outside every composer is left alone instead of being claimed. `content/11-enter-keys.js` and the draft-saver keydown in `content/02-draft-saver.js` now call it.
- **Swallow order fixed.** `11-enter-keys.js` ran `preventDefault()` and `stopImmediatePropagation()` and only then looked for a send control. It resolves the control first now; when there is none it logs `no usable send control here, key left alone` and leaves the key untouched. A dead shortcut can no longer be silent.
- `tests/composer-pick.mjs` added: 10 assertions built on the measured DOM (four composers, caret in the third, `findTextarea()` pointing at index 1). Pointing `composerFor` back at `findTextarea()` fails 3 of them.
- Repo note: `package.json` was zeroed out (whitespace only), so every `node tests/*.mjs` run died with `ERR_INVALID_PACKAGE_CONFIG`. Rebuilt with `npm test` running all five suites: 27 + 11 + 10 + 43 + 60.
- Open question, not fixed here: the same probe reported `turns: 0` and `authorRoles: 0` on a chat that visibly has messages, so `article[data-testid^='conversation-turn']` and `[data-message-author-role]` no longer match the message list in this build. Nothing on the send path depends on them, but Lazy Copy "All" counts and `msgContainer` are worth a separate pass.

## [4.23.0]
### Added - `keyboard-shortcuts.js`, And "/" Now Works On FitGirl
- **One file owns the key.** The `/` shortcut moved out of `pixabay-content.js` into `keyboard-shortcuts.js`, which keeps a single table of sites. Adding the next site is one entry, not a new content script plus a manifest edit. Two listeners competing for one key is how a shortcut ends up firing twice or not at all, so Pixabay's copy is gone — `tests/pixabay.mjs` asserts that file no longer binds `keydown`.
- **FitGirl needed a second step.** Measured from the site's own HTML: the field is `<input type="search" class="search-field" name="s">` inside `#search-container`, which carries class `hide` until the magnifier is clicked. A hidden input cannot be focused, so the entry has an `open` trigger (`.search-toggle a`): press `/`, the box expands, the caret lands in it. Pixabay needs no opener because its box is already in the header.
- **The decision is pure.** `decideAction(site, hasBox, hasTrigger)` returns `focus` / `open` / `none`, and the key is only swallowed when the answer is not `none`. A site with no visible box and no opener leaves `/` completely alone rather than eating it.
- Host matching is anchored (`/(^|\.)pixabay\.com$/`) so `notpixabay.com` and `pixabay.com.evil.com` are rejected — both are in the tests. The listener sits on `window` in the capture phase, the earliest point available, so a site's own handler cannot beat it to the key. Only `/` is intercepted, never with Ctrl / Cmd / Alt, never while typing, never while a visible dialog is open.
- `tests/keyboard-shortcuts.mjs` added: **52 assertions** — host table, both measured site entries, box scoring, hidden-dialog gate, the three-way decision, and source shape. Making the `open` branch return `none` fails it. `npm test` now runs four suites (27 + 11 + 43 + 52).

## [4.22.1]
### Fixed - "/" Would Not Reach Pixabay's Search Box
- **Measured cause (console probe, 27 Oct 2026):** the search box itself was never the problem. Pixabay's header input is `<input type="search" name="search" role="searchbox" inputmode="search" placeholder="Search Pixabay">`, which the selector already matched, and focusing it worked (`focus took: true`). The shortcut was dying one line earlier: the handler refused to run whenever **any** `[role="dialog"]` node existed, and Pixabay keeps dialog nodes mounted and hidden, so the gate was permanently closed.
- The gate now asks whether a dialog is **visible**, not whether one exists (`anyVisible(...)` over the dialog list). A dialog that is actually on screen still owns the keyboard, as intended.
- The probe also surfaced Chrome's injected `#vendor-search-handler` input (placeholder "Search…") as a competing candidate. Scoring now recognises Pixabay's real markup — `name="search"` (+4), `role="searchbox"` (+3), `inputmode="search"` (+2) — so the vendor box can never win.
- `tests/pixabay.mjs` grew to **68 checks**: the measured markup must beat the vendor box, and a hidden dialog must not block "/". Making `anyVisible` ignore visibility fails 2 of them.

## [4.22.0]
### Added - Pixabay: Popups Close Themselves, "/" Jumps To Search
- **Promo popups.** Pixabay stacks two of them over the page after a download: the "Nice one!" thank-you card (Donate / Follow) and the Canva banner underneath. `pixabay-content.js` now replays the **Escape** key the moment either appears, which is what closes them when a human presses it. If the dialog is still standing ~700 ms later, it clicks that dialog's own close button instead; it never removes page nodes and never clicks a backdrop, so the page's own teardown still runs.
- The key is dispatched on the focused element, the dialog, `body`, `documentElement`, `document` and `window` — React listens on its own root container rather than on `document`, so a single dispatch on `document` would have looked correct and done nothing.
- **Gated on promo fingerprints** ("Nice one!", "This helps keep the creative spirit going", "Canva", "Try Canva Pro", "Effortlessly create"). Pixabay's image lightbox is a dialog too, and closing that under you would be hostile — nothing is touched unless the text matches. At most 3 attempts per dialog, so a popup that refuses to close cannot turn into a key-spam loop.
- **`/` focuses the header search box**, YouTube-style. Ignored while you are typing in any input, textarea, select or contenteditable, while a dialog is open, and whenever Ctrl / Cmd / Alt is held. The box is chosen by score (`type="search"`, `name="q"`, a search placeholder, inside `header`/`nav` or a `/search` form) so a random text field on the page cannot win.
- `tests/pixabay.mjs` added: 58 assertions against the real code extracted from source — fingerprints, typing targets, box ranking, Escape payload, the 3-attempt cap, "close button only after Escape failed", and the 6 dispatch targets. Removing the cap fails 3 of them. Run with `npm test`.
- **Caveat, measured not guessed:** if the Canva panel turns out to be a cross-origin ad iframe, no content script can press Escape inside it. Only an overlay-level Escape closes it. If the Canva banner survives on your screen, send me the console dump from the probe and I will target its real wrapper.

## [4.21.7]
### Fixed - Ctrl+Enter Did Nothing On ChatGPT
- **Measured cause (console probe, 26 Oct 2026):** the only element matching the send selector on `chatgpt.com` is a legacy `button[aria-label="Send"]` that is **hidden and disabled**, and it sits *earlier in the DOM* than the real composer button. The Ctrl+Enter path resolved the button with `document.querySelector(...) || findSendButton()`, so `querySelector` returned that dead node, the `||` meant the visibility-filtered finder never ran, and `sendBtn.click()` landed on nothing. The console logged `Send action detected (ctrl_enter_send)` on every press, which is why this looked like a dead shortcut: the keydown was fine, only the click was dead.
- `resolveSendButton()` (new, `content/01-dom-utils.js`) only ever returns something **visible, sized and enabled**: the site selector filtered to pressable matches, preferring the one inside the composer's own `<form>`; then a `button[type="submit"]` inside that form; then the old `findSendButton()`. If nothing is pressable, Ctrl+Enter falls back to `form.requestSubmit()`, the same path a real click on the send button takes.
- `content/11-enter-keys.js` calls it instead of the `querySelector` shortcut. DeepSeek keeps its own `div.ds-button--primary` selector, now filtered the same way.
- `tests/send-button.mjs` added: 11 assertions against the real resolver extracted from source, built around the measured DOM (one hidden+disabled match, a real submit button in the form). Proven to fail 6 of 11 when the visibility/disabled gate is removed. Run with `node tests/send-button.mjs`.

## [4.21.6]
### Changed - Extension Rules Only Touch What They Turned Off
- **The bug:** a `disable` rule called `setEnabled(id, false)` on every ID in the list, then re-enabled the whole list 30 s after you left the page. If you had switched Proton VPN off by hand, visiting `accounts.google.com` brought it back to life — the extension could not tell "I turned this off" from "it was already off". It also never checked whether a VPN was on to begin with.
- **The fix:** before touching anything the rule reads each extension's real state via `chrome.management.get()`. Already off → left completely alone, and never recorded as ours. On → turned off and recorded in `deactivatedExtIds`. The restore path only ever walks `deactivatedExtIds`, so nothing that was already off can come back on. Uninstalled extensions are skipped instead of throwing. `enable` rules still turn things on, and drop ownership so nothing is restored behind your back.
- **Urban VPN is opt-in and off by default.** It is no longer added to `EXT_DEFAULTS` or injected into stored rules by the migration — 4.21.6's migration now only drops dead `labs.google` URLs. A new **Urban VPN in rules** switch in the Extension Rules panel gates it: the ID is ignored unless that switch is on *and* it is in the rule's own list. Off means the extension never touches it, whatever the rule says.
- `tests/smoke.mjs` added: 27 assertions against the real engine functions extracted from `background.js`, covering hand-disabled VPNs, already-owned extensions, uninstalled IDs, enable rules and the master switch. Run with `npm test` (or `node tests/smoke.mjs`); no dependencies.

## [4.21.5]
### Added - Auto-Click Clears Flow's Creations Expiry Nag
- Flow's announcement banner ("Your oldest creations will expire soon. Opt in to keep them around.") appears on every page under `https://flow.google.com/` — home, project pages, anything — so both built-in rules cover the whole domain. **Dismiss announcement** presses the banner's ✕, **Cancel** closes the retention dialog.
- Why the ✕ and not "Opt in": measured, clicking the banner's Opt in does not opt anyone in — it only opens `flow-retention-optin-dialog` (Cancel / Opt in) and parks a modal on screen. The cross is what actually makes the nag go away, so the cross is what gets pressed. Nothing is opted in by the extension; opting in by hand stays available any time before Nov 20.
- Both rules are narrow. The ✕ rule needs `button.announcement-banner-dismiss-button` **and** the `Dismiss announcement` aria-label, so the banner's Opt in button (a different class) and any future announcement with different wording are left alone. The dialog rule is scoped to `.flow-retention-optin-dialog-panel button`, so no Cancel button anywhere else on the internet gets pressed.
- New `once: true` flag in the auto-click engine: one click per URL, no retry ladder. The dialog rule uses it, because one Cancel closes the dialog and a second click on the same page would only fight a deliberate manual opt-in. Every other rule keeps its 3s/2s/1s ladder up to 50 attempts. Rule cards carry a hover tooltip marking the once-per-page ones.
- Seeded on install, on update and on worker start, with the same dedupe the other built-in rules use. If the earlier build of this rule ("Opt in") already landed in storage, it is converted in place to the ✕ rule so nobody has to flip a switch twice.

## [4.21.4]
### Fixed - No More "GPT-6 (Mini) (Thinking)"
- **Measured cause:** the slug arrived in a variant spelling, missed the name map by exact match, and fell into the prettifier, which produced "(Mini)" — then the thinking flag appended a second suffix. Two suffixes, wrong name.
- All slugs are now normalized (lowercase, underscores and spaces to dashes) before every lookup, save, and catalog merge, so variants always hit the map.
- Thinking now wins over Mini: one suffix only, giving "GPT-6 Luna (Thinking)" as requested. `gpt-6-mini` without Think shows "GPT-6 Luna".
- Side note: OpenAI's own catalog really does list a `gpt-6-mini` slug (your probe proved it) even though it is not a marketed model name — "not marketed" and "not in the API" are different things. Our display maps it to Luna either way.

## [4.21.3]
### Fixed - GPT-6 Shows As "GPT-6 Luna" (And Thinking Variant)
- **Measured cause:** the name list only knew GPT-5 models, and the sniffer guessed `gpt-5-6` in four fallback spots. Correction to my earlier claim: the bare "GPT-6" came from OpenAI's own catalog (its official title is literally "GPT-6"), not from our fallback. Either way the free tier runs Luna, so we now display the family name.
- Added `gpt-6` / `gpt-6-mini` as "GPT-6 Luna", with overrides re-applied after every live catalog merge so OpenAI's plain title cannot win back.
- Thinking display generalized: any thinking slug or an active Think toggle appends "(Thinking)", giving "GPT-6 Luna (Thinking)" as requested. Sniffer fallbacks moved to the GPT-6 era.
- Safety net: unknown future slugs are prettified (`gpt-6-x1` stays readable) instead of echoing raw slugs in the footer.

## [4.21.2]
### Fixed - ChatGPT Model Name In Disclaimer Is Back
- **Measured cause:** the footer line is still on the page, but its old label (`thread-disclaimer`) is gone, so the finder returned nothing and the feature sat idle. Proven by console probe (`oldNameFound: false`).
- The finder now locates the line by its text instead of its label: smallest element whose whole text is the disclaimer sentence. The found node is cached while connected, so the observer stays cheap, and it re-scans once after navigation. Old label kept as a fast path in case it returns.

## [4.21.1]
### Fixed - One ChatGPT Send Was Counted Three Times
- **Measured cause:** one `Ctrl+Enter` fired `handleSendAction` twice (two keydown listeners) and then our own programmatic send-button click fired it a third time through the click listener. Token usage was recorded twice per send, and the console filled with triple logs. Message delivery was always correct (one POST per send, proven by HAR).
- `handleSendAction` now collapses repeats within 800 ms into one clear and one log.
- `11-enter-keys.js` stamps its programmatic click, and the click listeners in `02-draft-saver.js` and `15-token-analytics.js` skip it. One physical send now means one draft clear and one token record.

## [4.21.0]
### Changed - content.js Split Into 16 Files Under content/
- The 3,795-line `content.js` is now 16 ordered files in `content/` (00-bootstrap through 15-token-analytics). Zero behavior change: the split reassembles byte-identical to the original, verified by script, and every file plus the ordered bundle passes syntax checks with no duplicate names.
- Why: one bad line used to kill every feature on every site. Now a broken file only breaks its own features, and the next bug hunt starts in the file named after the broken feature.
- Rollback: the original file is in the Recycle Bin plus a backup at `C:\Users\Naf\AppData\Local\Temp\opencode\content.js.v4.20.5-backup`. Manifest loads the 16 files in original code order.

## [4.20.5]
### Fixed - "No SW" Side Panel Error Is Gone From The Errors Page
- **Measured cause:** `setPanelBehavior` runs at worker startup and can lose a race there, failing with `No SW`. It was logged with `console.error`, which is what paints it red in `chrome://extensions` Errors. Nothing was actually broken: the per-tab `setOptions` path opens the panel anyway.
- Now retries once after 2 s and only logs a `warn` if that fails too, so the Errors page stays clean.

## [4.20.4]
### Fixed - ChatGPT Enter Made A Space Instead Of A New Line
- **Measured cause:** `insertLineBreak` reports success but drops a raw newline character that ProseMirror parses as a plain space. The synthetic Shift+Enter fallback never fired because of that false success.
- Synthetic Shift+Enter now runs first (the exact native path, proven by sent payloads carrying real newlines). A 100 ms check counts paragraphs and breaks, and only if nothing changed does `insertText` with a newline run as fallback, which ProseMirror turns into a real block split.

## [4.20.3]
### Fixed - ChatGPT Enter Sent Instead Of New Line
- **Measured cause:** the ChatGPT composer lost its `id`. It is now a bare `div.ProseMirror` with no `#prompt-textarea`, so the finder returned null and the Enter handler bailed silently. ChatGPT then sent natively.
- Composer address updated to `div.ProseMirror[contenteditable=true]` first, old selectors kept as fallback.
- Dead `insertParagraph` replaced with `insertLineBreak` plus a synthetic Shift+Enter replay for ProseMirror. Own handlers ignore synthetic events.

## [4.20.2]
### Fixed - Claude Copy Returned 2 Replies For Count 8 And 132 Fragments For All
- **Measured cause:** `deepQueryAll` called `querySelectorAll` at every ancestor with no dedupe, so one reply counted many times. Claude also virtualizes history to about 3 `div[role=article]` in the DOM, so Count 8 or 10 could only ever see the last 2 visible replies.
- Claude copy now reads the conversation API (`chat_conversations/...?tree=true`), joins only `type=text` blocks, and skips thinking and tool blocks. No more `Claude responded:` labels and no reasoning leak.
- DOM fallback narrowed to one element per turn (`div[role=article]`) with user-turn filtering and label stripping.
- Download name now says `_all_` when Direction is All, and `$` is sanitized from titles.

## [4.20.1]
### Fixed - resetLiveData Could Leave The Previous Account's Row On Screen
- `resetLiveData` calls `setUsage({}, { fromCache: true })`, but `setUsage` skips from-cache calls once live data has been applied. The skip defeated the reset: the old numbers (or a limit notice) stayed visible, and on an account switch the previous account's row could linger.
- The live flag is now dropped before the clearing call, so the reset always hides the row as documented. Found while verifying the `cc:clear_usage_cache` diagnostic hook end to end.

## [4.20.0]
### Fixed - Counter Rewired For The Current Claude Build (Connect-RPC Streams)
- **Measured cause:** the `/completion` SSE endpoint the counter hooked no longer exists on current claude.ai builds. All assistant streaming now goes through `POST .../ConversationService/StreamTimeline` with `content-type: application/connect+proto` (gzipped protobuf envelopes). The old `data:` line parser could never fire again, so the counter had no live source left.
- The bridge now taps StreamTimeline responses: it parses Connect envelopes incrementally, gunzips frames, and walks each protobuf message generically (no schema assumed).
- A frame is forwarded as a usage candidate ONLY when one submessage contains both a near-future timestamp (a resets_at) and a fraction in (0, 1] (a utilization). Conversation traffic carries past timestamps and no such fractions, so it can never qualify. Candidates reuse the exact SSE `message_limit` wire shape, so the existing strict normalizer applies unchanged and anything misshapen is dropped.
- At-limit error JSON blobs (`limit_resets_at` / `retry_at` / `limit_window`, the same shape the page's own error handling parses) are extracted when present and shown as an honest "Session limited · resets in …" notice — a reset time with NO fabricated percentage. The notice never touches cached usage numbers and clears itself when the window reopens.
- Generation-start detection now includes StreamTimeline POSTs, so pending-cache behavior works on current builds.
- Removed the dead cross-org usage walker: on every account measured, the alternate orgs return null or 403, so the sweep only produced failing requests and console errors.
- Org adoption (traffic, cookie, cache) now requires the `chat` capability when the org list exposes it. The page makes calls under API-only auxiliary orgs (e.g. "Naf's Individual Org", capabilities `api`/`api_individual`), which answer `/usage` with 403; adopting them flapped the counter and spammed 403s every few minutes.
- Added a `cc:clear_usage_cache` diagnostic hook (org-id-guarded) to wipe one org's cached numbers.
- **Honest status:** on the builds and free-plan accounts measured, the server currently delivers no numeric usage windows anywhere client-visible (`/usage` null, stream carries conversation sync only, client code has zero references to utilization windows). The counter therefore stays hidden rather than showing fabricated numbers, lights up automatically if window data flows again, and shows the at-limit reset time when the server reports one. The at-limit notice path is implemented but has not yet been observed live (account was not at its limit during verification).

### Verified
- JavaScript syntax checks pass for all `claude-counter` files.
- Live on the affected account: StreamTimeline tap parses frames with zero usage candidates and zero limit notices on conversation traffic (no false positives), no new console errors, counter stays honestly hidden.
- Synthetic positive-path test: a hand-built usage-shaped frame renders Session/Weekly correctly, then `cc:clear_usage_cache` removes it and the counter hides with clean storage.

## [4.19.0]
### Fixed - The Counter Was Adopting A Non-Existent Organisation Called "discoverable"
- **Measured cause:** claude.ai calls `/api/organizations/discoverable` and `/api/organizations/discoverable/usage` on every single page load. `discoverable` is a literal route segment, not an organisation id.
- The counter's URL matcher read that path segment as an org id, adopted it from the page's own traffic, and then requested `/api/organizations/discoverable/usage`, which always answers HTTP 400 with `path.organization_uuid ... found 'i' at 2`.
- Because the page calls that route on every load, it races the real organisation traffic and can hijack the counter at any moment. This is why the counter intermittently showed nothing on pages where the account does publish usage.
- **Fix 1:** the literal `discoverable` segment is ignored when reading an org id from a URL.
- **Fix 2:** an org id learned from page traffic is now checked against the account's live organisation list before being adopted. Previously traffic bypassed the membership check entirely, which is what let a garbage id through in the first place.
- **Note:** a stored value of `claude_org_id = "discoverable"` was seen in profile storage during earlier diagnosis of this bug. It was real and has now been traced to its source.

### Verified
- JavaScript syntax checks pass for `claude-counter/main.js` and `claude-counter/bridge.js`.
- The `message_limit` stream payload was captured live and the counter's parser was verified against it: `utilization` is a 0 to 1 fraction and `resets_at` is unix seconds, both handled correctly.

## [4.18.9]
### Fixed - Expected Conditions No Longer Fill The Extension Error List
- Chrome collects `console.warn` from content scripts into `chrome://extensions/?errors=`. An account that does not publish usage data was therefore filling that page with repeated `usage HTTP 403` entries, which read as extension faults even though nothing was wrong.
- All counter diagnostics now log at debug level and only once per distinct reason, so a persistent condition produces one line instead of an endless list.
- Probing the account's other organisations is now silent on refusal. A refusal there is the expected answer to a deliberate question, not a fault worth reporting.
- Diagnostics were kept rather than deleted. They remain visible in the page console (enable the Verbose level) for anyone debugging a counter that genuinely is not updating.

### Verified
- No `console.warn` or `console.error` calls remain in the `claude-counter` folder.
- JavaScript syntax checks pass for `claude-counter/main.js`.

## [4.18.8]
### Fixed - Stale Org Id Answered 200 With Empty Windows
- **Measured cause:** the counter queried org `641f11f3-...` from a stale `lastActiveOrg` cookie. That id is not in the account's own org list (`b4610346-...` "nafiwyeasin2022@gmail.com's Organization", `4b297f44-...` "Naf's Individual Org"). Claude answers the ghost id HTTP 200 with all-null windows, which looks exactly like a working call with no data.
- **Fix:** every org candidate (traffic, cookie, cache) is now checked against the account's live org list before use. A stale id falls through to a real org from the list. When the list itself cannot be fetched, candidates are still trusted, so nothing regresses offline.
- The walker from 4.18.6 also ran here and behaved correctly: `b4610346` answers 200-empty, `4b297f44` answers 403 permission denied, so there is genuinely no usage to show on that account.

### Verified
- JavaScript syntax checks pass for `claude-counter/main.js`.

## [4.18.7]
### Fixed - One Account's Numbers Leaked Onto Another Account's Page
- **Symptom:** after switching Claude accounts inside the same Chrome profile, the counter kept showing the first account's cached numbers (e.g. a 5% reading from another account) on the second account's pages, whose own `/usage` was answering HTTP 403.
- **Cause:** the usage cache lived under one profile-wide key, `claude_counter_usage`, shared by every Claude account signed into that profile. The page always loaded it before knowing who was signed in.
- **Fix:** every cache entry is now stored per organisation, `claude_counter_usage_{orgId}`. The page resolves the signed-in org first and only ever reads that org's entry.
- The old profile-wide key is retired on every page load, which removes the stale entry that was actually displayed here.
- When the page's own traffic reveals a different org (account switch), the header, bars and live-data flag are cleared immediately. No cross-account numbers are shown, and the previous account's still-valid cache is preserved rather than wiped.
- Persistence moved from the UI layer into the page entry point so the account scope is exact at every write.

### Verified
- JavaScript syntax checks pass for `claude-counter/ui.js` and `claude-counter/main.js`.

## [4.18.6]
### Fixed - Claude Counter Blank On Accounts With More Than One Organisation
- **Confirmed cause:** not a Chrome profile problem. The same Chrome profile with the same extension works on one Claude account and not another. On the affected account `/usage` answers `{"five_hour":null,"seven_day":null,...}` with every model window null.
- **Additional finding:** that account has more than one organisation. The cached org id on the affected profile (`5d81860f-...`) did not match the org the counter was querying (`641f11f3-...`).
- **Fix:** when the active organisation reports no usage, the counter now walks the account's other organisations, adopts the first one that actually returns usage windows, and remembers it. Previously it queried one org, got nulls, and showed nothing.
- The organisation list is fetched at most once per page, and other organisations are only probed when the active one is silent, so accounts that already work behave exactly as before.
- **Fixed:** a failed organisation lookup no longer leaves the resolver permanently locked. The in-flight guard is released in a `finally` block, so one failure cannot block every later attempt.

### Verified
- JavaScript syntax checks pass for `claude-counter/main.js`.

## [4.18.5]
### Fixed - Claude Counter Stuck At A Fake 0% When Claude Reports No Usage
- **Symptom:** `Session: 0%` and `Weekly: 0%` with empty bars and no reset countdown, permanently, in profiles whose Claude account returns no usage data.
- **Measured cause:** `/usage` on that account answers `{"five_hour":null,"seven_day":null,...}` with every model window null. The parser correctly rejects that, but the cached-value reader did not: when a stored window had no reset time it invented `utilization: 0, resets_at: null` and wrote that invention straight back to storage. Every later load read the fabricated entry, found no reset time, and regenerated the same dead reading, so real data could never displace it.
- **Fixed:** a window with no reset time is now treated as unknown and hidden, instead of being drawn as 0%. A window whose reset time has genuinely passed still correctly shows a fresh 0%.
- **Fixed:** "0% with no reset time" is no longer written to storage at all, which stops the self-poisoning loop for good.
- **Fixed:** a cached reading can no longer overwrite a live one. The cache read is asynchronous, so a real reading arriving mid-read was previously being clobbered by the older cached value.
- **Changed:** a `/usage` response with null windows is now retried every 10 minutes instead of every 2 seconds. That is a valid answer from Claude, not a transport failure, and the streaming `message_limit` event is the working fallback on such accounts.
- **Added:** the bridge now announces each new SSE event type once. If Claude changes the shape of the stream, that shows up immediately instead of silently blanking the counter.
- **Changed:** the usage and organizations responses now check the HTTP status, so a blocked or failing request reports its real reason instead of being swallowed.

### Verified
- JavaScript syntax checks pass for `claude-counter/ui.js`, `claude-counter/main.js`, and `claude-counter/bridge.js`.

## [4.18.4]
### Fixed - Claude Counter Stayed Blank on Profiles Without The `lastActiveOrg` Cookie
- **Symptom:** the usage bars and the `~tokens / cached for` header rendered but stayed empty and never updated, while the exact same extension worked in other Chrome profiles.
- **Cause:** every data call was gated on one cookie, `lastActiveOrg`. That cookie is not present on every account. When it was missing, both the usage request and the conversation request returned immediately, so nothing was ever fetched or cached. Verified on disk: only one of eight Chrome profiles had ever stored a counter reading; the rest had none.
- **Fix:** the Claude org id now resolves through four sources in order: an id already found this session, the `lastActiveOrg` cookie, the id seen in the page's own `/api/organizations/{id}/...` traffic, a per-profile cache, and finally a direct `GET /api/organizations` call. The resolved id is cached in local storage so it survives reloads.
- **Recovery:** a failed load now retries on a bounded backoff (2s up to 60s) instead of waiting for the one-hour safety refresh, so a cookie that is not set yet no longer leaves the counter blank for an hour.
- **Account switching:** when the page's traffic reveals a different org id, the counter re-fetches immediately rather than showing the previous account's numbers.
- The new chat page now fetches usage too. It previously skipped it entirely and only ever showed cached numbers.
- `usage` and `organizations` responses are now checked for HTTP errors, and failures are logged to the page console instead of being swallowed. A blocker extension answering those requests is now visible rather than silent.

### Verified
- JavaScript syntax checks pass for `claude-counter/main.js`, `claude-counter/bridge.js`, and `claude-counter/bridge-client.js`.

## [4.18.3]
### Fixed — Background Service Worker No Longer Loops Every 30 Seconds
- The auto-click rule migration marked itself "changed" on every run, even when it changed nothing. Because it runs on every service worker wake, this rewrote storage, broadcast a message to every open tab, and re-reconciled the crash-watchdog alarms roughly every 30 seconds for the whole browser session. The flag is now only set when a value actually changes.
- The correct version of this logic already existed in the extension's "update" branch; both now match.

### Fixed — Scroll Zoom Can No Longer Get Stuck
- If you right-clicked and your cursor left the browser window before releasing the button, the extension never noticed you had let go, and that page could not scroll again until reloaded. The right-click hold is now also released on pointer cancellation, cursor leaving the page, and window blur.

### Removed — Dead Code That Was Doing Nothing
- Removed a whole-document MutationObserver that watched every change on all five chat sites and stored the result in a variable nothing ever read.
- Removed four clipboard wrappers (`navigator.clipboard.writeText`, `navigator.clipboard.write`, `DataTransfer.setData`, `document.execCommand`) and a capture-phase copy listener that were active on all six chat sites, broadcasting a copy-capture message that had no receiver anywhere in the project.
- Removed a second, unused IndexedDB media-library layer in the background. The working copy in the side panel is unchanged.
- Removed five unused site "Copy" button selectors.
- Removed two message handlers (`getState`, `clearLogs`) that nothing sent.
- Removed a `beforeunload` listener that passed its own unsubscribe function as the handler, making the intended cleanup unreachable.

### Verified
- JavaScript syntax checks pass for every JavaScript file in the project.
- No references remain to any removed function, variable, selector, or message type.
- No feature behaviour changed. Every removal targeted code with zero callers or zero readers.

## [4.18.2]
### Fixed — Removed CSP-Blocked Worker Polling
- Facebook and Messenger no longer trigger repeated `worker-src` Content Security Policy warnings from the Auto Click loop.
- Auto Click polling now uses the normal page interval directly, so a blocked Worker cannot silently stop the rule engine.

### Verified
- JavaScript syntax checks pass for `flowmate-content.js`.
- The Auto Click polling path no longer creates a Worker, Blob URL, or CSP-blocked resource.

## [4.18.1]
### Fixed — Original Tab Never Navigates During No-Reload Replay
- Ctrl+Alt+click now suppresses both the mouse-down and the following click for app-style rows, so the original Qwen or Classroom tab cannot navigate while the background copy replays the action.
- Replay target matching is stricter and retries less aggressively, avoiding accidental clicks on short or duplicate text.
- Background replay now rechecks the new tab after loading, closing a race that could previously leave the new tab idle.

### Verified
- JavaScript syntax checks pass for `background.js` and `scroll-zoom-content.js`.
- Original-tab no-navigation, click suppression, background replay, and tab-creation checks pass.

## [4.18.0]
### Changed — No-Reload Click Replay for App-Style Rows
- Qwen and Google Classroom rows without a real `href` now open in a new background tab by creating a background copy of the current page and replaying the click there.
- The original tab no longer navigates, reloads, or changes its history during Ctrl+Alt+click.
- The replay waits briefly for the matching row to appear and uses its visible text and DOM position as the signature. Normal link handling is unchanged.

### Verified
- JavaScript syntax checks pass for `background.js` and `scroll-zoom-content.js`.
- Original-tab no-navigation, background replay, and background-tab creation checks pass.

## [4.17.1]
### Fixed — Ctrl+Alt+Click on Qwen and Google Classroom App Rows
- Chrome's native Alt+click handling could prevent app-style rows from receiving their normal click. The extension now cancels that native action and replays a normal click for the guarded Qwen/Classroom fallback, allowing the route capture and background-tab opening to complete.
- Normal link handling and non-app websites are unchanged.

### Verified
- JavaScript syntax checks pass for `background.js` and `scroll-zoom-content.js`.
- Ctrl+Alt+click, SPA fallback replay, and background-tab creation checks pass.

## [4.17.0]
### Added — Ctrl+Alt+Click Opens Links in a Background Tab
- **Universal shortcut**: Ctrl+Alt+left-click now opens a link in a new background tab immediately to the right of the current tab, while leaving the current page unchanged.
- **Works across websites**: Uses normal link URLs and common `data-href`, `data-url`, `data-link`, `data-to`, and `data-route` attributes. Qwen and Google Classroom app-style rows without an `href` use a guarded same-site route-capture fallback.
- **Safe by default**: Normal clicks, form fields, text boxes, and non-web links are never intercepted.

### Verified
- JavaScript syntax checks pass for `background.js` and `scroll-zoom-content.js`.
- Ctrl+Alt+click interception and background-tab URL resolution checks pass.

## [4.16.0]
### Added — Focus-Aware Auto Click and Page-Loading Recovery
- **Focused-tab gate**: When `https://flow.google.com/about` is the active tab, Auto Click runs only in that tab and pauses in other Auto Click tabs. The About page remains paused when it is not the active tab; other Auto Click pages resume normally.
- **20-second loading watchdog**: Tabs whose URLs match enabled Auto Click rules are tracked while Chrome reports them as loading. A page-side 20-second timer handles the requested threshold, with a service-worker alarm as a fallback; the extension then performs one cache-bypassing hard refresh and records the event in the activity log.
- **Reload-loop protection**: A navigation is limited to one automatic hard refresh so a permanently stuck page cannot create an endless reload loop. The watchdog is cleared when the page finishes loading, the rule no longer matches, or the tab closes.
- **Reliable state synchronization**: Tab activation, window-focus changes, navigation updates, rule changes, and new content-script instances now refresh the focus gate automatically.

### Verified
- JavaScript syntax checks pass for `background.js` and `flowmate-content.js`.
- `manifest.json` parses successfully.
- Focused-window, URL-matcher, mocked watchdog, 20-second timer, and content-gate checks pass.

## [4.14.3]
### Fixed — Eradicated "Auto" Fallback & Added Thinking Mode Detection
- **Eradicated "Auto" Disclaimer Display**: Fixed issue where new chats or default sessions temporarily showed `"Auto can make mistakes. Check important info."`. Internal routing slug `"auto"` is now strictly blocked from the catalog and resolved to the real underlying model (`GPT-5.6 Luna` or `GPT-5.6 Luna (Thinking)`).
- **Thinking Mode Detection**: 
  - Intercepts outgoing `/backend-api/f/conversation/prepare` and `/backend-api/f/conversation` requests for `system_hints: ["reason"]` to immediately switch to `GPT-5.6 Luna (Thinking)`.
  - Added instant DOM click watcher on the composer `[Think]` button pill so the disclaimer title toggles immediately when clicked.
- **Auto-Recovery**: If `"Auto can make mistakes..."` was already painted in the DOM, the tree walker now automatically strips `"Auto"` and replaces it with the proper model title.

### Verified
- 27 assertions in `_omniai-harness/test-chatgpt-model.js`.
- All 7 test suites in `run-all.js` pass cleanly: **257 assertions, 0 failures**.

## [4.14.2]
### Added — ChatGPT Real Model Reveal in Disclaimer Footer
- **Live Model Name Replacement**: Instead of the generic `"ChatGPT can make mistakes. Check important info."`, the disclaimer now reveals the exact AI model that will be used or replied, formatted with its Official Internal Title (e.g., `"GPT-5.6 Terra can make mistakes. Check important info."` or `"GPT-5.6 Luna can make mistakes. Check important info."`).
- **Dynamic Catalog & Stream Interceptor**: Intercepts `backend-api/models`, `backend-api/conversations/*`, `backend-api/conversation/init`, and live SSE stream chunks (`server_ste_metadata`) to dynamically map internal slugs (like `gpt-5-6`, `gpt-5.6-terra-wm`, `gpt-5-6-t-mini-mini`) to their official internal titles (`GPT-5.6 Luna`, `GPT-5.6 Terra`, `GPT-5.5`, etc.).
- **Interactive Tooltip**: Hovering over the disclaimer displays the exact internal model slug and title (`Active Model: GPT-5.6 Luna (gpt-5-6)`).
- **Persistent & Reactive**: Survives route changes and React DOM re-renders without layout shifts or virtual DOM conflicts.

### Verified
- 21 new assertions in `_omniai-harness/test-chatgpt-model.js`.
- All 7 suites in `run-all.js` pass cleanly: **251 assertions across 7 suites, 0 failures**.

## [4.14.1]
### Changed — the panel now uses your system font
The panel was loading **Inter** from Google Fonts on every open. It now uses the font Windows 11 already ships with — **Segoe UI Variable Text** — which is the one you liked when you looked at the 4.15.0 build. It renders noticeably crisper at the small sizes this panel uses, and it is the font every other Windows app is using, so the panel finally sits alongside them instead of looking like its own thing.

Two side effects worth knowing:
- **The panel no longer waits on a font download.** That Google Fonts request is gone, so the first paint after opening the side panel is not held up by a network round trip. This also means the panel looks right with no internet connection, which it did not before.
- **Text smoothing is now on.** The 4.15.0 build set `-webkit-font-smoothing: antialiased`, which is a large part of why its text looked cleaner. That is now here too.

Inter is still listed as a fallback further down the stack, so nothing breaks on a machine that does not have the newer system font — it will fall back to Segoe UI, then Inter, then Roboto.

### Also
- The monospace stacks (the Logs tab, the shortcut `kbd` chips) were on three different fonts — `'SF Mono'`, `'Consolas'`, and a bare `monospace`. They now all use `ui-monospace` first, which resolves to **Cascadia Mono** on Windows 11, so code and shortcut text finally matches the rest of the panel.
- Three rules re-declared `font-family: 'Inter', sans-serif` for no reason (the version badge, the input placeholder, and one inline style). They now inherit from the body, so there is one font declaration instead of five.

### Verified
- The full harness still passes: **230 assertions across 6 suites, 0 failures** — unchanged.
- Confirmed the file stayed LF, the Google Fonts request is gone, and no stray `'SF Mono'` / `'Monaco'` / bare `monospace` reference is left behind.

## [4.14.0]
### Added
- **A search bar at the top of the More tab.** Type and the matching features appear as you go — no Enter, no waiting, no debounce. Each result shows the setting's name, a short description, and a chip telling you which tab it lives in. Click one and it opens that tab, scrolls to the setting and flashes it so you can see where it landed. Escape clears; Enter opens the top result, but you never have to press it.
  - The search covers **all four top tabs**, not just More, so "queue" or "library" finds those too.
  - Typing a **tab's own name** finds everything inside it. "hotkeys" surfaces the Duplicate Tab switch even though that switch never says "hotkeys".
  - Matching is word-based, so "qwen theme" and "profile sync" work, and a label that *starts* with your word outranks one that merely contains it.
  - Live readouts are kept out of the names — the Profile Sync card searches as "Profile Sync", not "Profile Sync Off".

### Changed — the More tab was reorganised, 12 messy tabs → 11 clear ones
The old set was a jumble: "Lazy Copy" was really Copy Messages, "Send" held one working switch and one dead mirror of it, "Draft" held the saved drafts while the Draft Saver toggle lived under "Chat", and the Data panel had no tab of its own at all.

| Was | Now | Why |
|---|---|---|
| Auto Click | **Auto Click** | unchanged |
| Redirect | **Redirect** | unchanged |
| Chat | **Chat Sites** | it is the chat-page appearance settings — Qwen Tab Title, Classic Theme + colours, Scroll To Bottom |
| Send | *(gone)* | it was two switches mirroring ONE stored setting, so one of them did nothing. Now a single honest "Ctrl+Enter to Send" inside Chat Sites |
| Draft | **Drafts** | the Draft Saver toggle and its ignored-keywords box moved here from Chat, so the whole draft feature is finally in one place |
| Lazy Copy | **Copy Messages** | that is what it does |
| Fish Audio + Claude Counter | **Counters** | both were single-toggle panels; merged with the Qwen Token Counter into one "how much have I used" tab |
| Extensions | **Extensions** | unchanged, minus the Activity Logs block |
| Hotkeys | **Hotkeys** | unchanged |
| Scroll Zoom | **Scroll Zoom** | unchanged |
| Seek / Volume | **Media Keys** | clearer name; the card inside was renamed to match |
| *(hidden behind a header icon)* | **Data** | Profile Sync / Export-Import / Clear Data are now a real tab you can see |

### Fixed
- **The Extensions panel had a dead Activity Logs box.** It never rendered anything: a second `loadLogs()` is declared later in the same scope and always won, so the box stayed empty forever. Removed, along with its Copy / Clear buttons — the top-level **Logs** tab owns logs and already has its own pair.
- **The three separate tab rows are gone.** They were three hand-tuned CSS rows (5 / 5 / 2) that needed editing by hand whenever a tab changed. One wrapping grid now — adding a tab is one button.

### Verified
- New suite `_omniai-harness/more-tab-search.test.js`, **48 assertions**. It parses the real `sidepanel.html` into a small DOM and runs the real search functions from `sidepanel.js` against it:
  - every nav button has a panel and every panel has a button, and the active pair agree;
  - no duplicate element ids anywhere in the file;
  - every `getElementById` target in `sidepanel.js` exists (the 7 pre-existing orphans from the old universal-sync UI are pinned so the list cannot quietly grow);
  - all 11 tabs are searchable, no entry is indexed twice;
  - 14 real search queries find the right thing, ranking puts prefix matches first, and the empty state works;
  - highlight output is escaped, never injected raw;
  - the dead controls really are gone, and the split draft controls really are together.
- All older suites re-run clean. **230 assertions, 0 failures.**

**Version**: 4.13.0 → 4.14.0

## [4.13.0]
### Added
- **The auto-queue now notices when Qwen answers with an error instead of a reply, and re-sends that same prompt.**
  - Qwen sometimes paints a red bubble in the chat instead of an answer:
    `<div class="qwen-messsage-status qwen-alert">`. Two shapes were captured off your live page:
    - **High demand** — "The service is currently experiencing high demand. Please try again later." (this one also shows a Regenerate button)
    - **Content security warning** — "output text data may contain inappropriate content!" (this one has **no** Regenerate button at all)
  - When that bubble appears the prompt was never answered. Until now the queue did not know that: it advanced the cursor and fired the next prompt, so that prompt was **silently lost**.

### The actual bug
- The old check ran **2 seconds after the send** and then gave up. Qwen has not failed yet at that point — the error bubble is painted later, often right as the stream stops. So the check always came back clean and the queue marched on. The timing was the whole problem, not the detection.

### What it does now
- **Detection runs for the entire reply window**, not once. It is scoped to Qwen's own alert bubble (`.qwen-alert`), never a page-wide text sweep — so your own prompt text can never be mistaken for an error.
- **A send is not a delivery.** The cursor no longer advances until Qwen has either streamed a real reply or painted an error. That is the core of the fix.
- **On error:** wait the cooldown (default **15s**), then re-send the same prompt — text and attachments — and leave the cursor where it is.
- **Settle check after streaming stops:** Qwen sometimes paints the bubble a moment *after* the stream ends, so there is a short settle before a prompt is called successful.
- **Old bubbles are stamped as seen** before each send, so an error left over from an earlier prompt can never trigger a re-send.
- **Retry cap:** after 3 re-sends of the same prompt it is skipped with a loud log entry instead of looping forever.
- **Circuit breaker:** if 3 prompts in a row all fail, the queue stops rather than chewing through the rest — Qwen is down, not the prompt.
- **No blind re-sends.** If nothing at all comes back — no reply and no error — the prompt is logged and the queue moves on. Re-sending there would duplicate a message Qwen may already be working on.
- **Your typing is never overwritten.** If the composer holds text that is not the queue prompt, the re-send waits up to a minute and then skips, leaving your draft alone.
- **Quiet Wait is preserved.** Because the watcher now consumes the whole reply window, the "Quiet Wait (sec)" pause was moved into it — otherwise that setting would have silently stopped working on Qwen. It is applied only after a genuine reply, exactly as before.

### New settings (Pacing Delay card)
- **Error Cooldown (sec)** — default 15. How long to sit still before re-sending a failed prompt.
- **Max Re-sends** — default 3. Re-sends allowed for one prompt before it is skipped.

Both are remembered and travel with the rest of the settings through profile sync.

### Removed
- The old "click Regenerate on error" block. Re-sending is used instead, because it is the **only** thing that can recover a Content security warning (that bubble has no Regenerate button), and because a re-send is what you confirmed actually works.

### Verified
- 29 new assertions in `_omniai-harness/qwen-error-recovery.test.js`, run against the real functions pulled out of `content.js`:
  - both captured error payloads detected, and the **inner** bubble nodes (`qwen-alert-icon` / `-content` / `-description`) are proven *not* to match;
  - the late-painted bubble is caught (the reported bug), with exactly one re-send;
  - a normal reply produces **zero** re-sends;
  - retry cap, circuit breaker, user-Stop, silence, stale-bubble, draft-protection and quiet-wait paths.
- All older suites re-run clean: title lock 45, drop-attach 46, profile sync 31, scroll 29. **182 assertions, 0 failures.**

**Version**: 4.12.5 → 4.13.0

## [4.12.5]
### Fixed
- **Dropping a file on a chat page froze the screen white.** Qwen's blurred "Drop any files here to add to the conversation" overlay appeared and could not be dismissed — Esc did nothing.
  - **Cause**: Qwen's overlay is a state machine — `dragenter` shows it, `drop` hides it. The drop handler called `stopPropagation()`, so Qwen's own handler never ran and never hid its overlay. On project folders that was harmless (Qwen's handler is broken there anyway), but **on chat pages Qwen's drop works perfectly well** and was being sabotaged.
  - **Fix 1 (scope)**: the feature now installs on **project folder pages only** — `/p/{id}` with no chat segment. Chat-style pages (`/c/{id}` and `/p/{pid}/c/{cid}`) are left completely alone, because their native drop already works.
  - **Fix 2 (root cause)**: `stopPropagation` / `stopImmediatePropagation` removed. We only `preventDefault()` (to stop the browser navigating to the file) and let Qwen's handler run, so it can always clear its own overlay. Blocking that event was the actual bug — the scoping only narrows the blast radius.

**Version**: 4.12.4 → 4.12.5

## [4.12.4]
### Changed
- **Comments only — no behaviour change. Safe to skip loading if 4.12.3 is working.**
  - Corrected the header comment on the drop-to-attach block. It still claimed Qwen has *no* persistent file input and builds one on demand — which we disproved. It now records the truth: `#filesUpload` **does** exist inside the `+` container, and the real rule is that **an input is only usable if Qwen itself just opened it**; injecting into one merely found by selector is ignored silently. That is the trap that broke 4.12.2, so it is now written down in the code where the next person will read it.
  - Console version marker updated so a stale build is obvious at a glance.

**Version**: 4.12.3 → 4.12.4

## [4.12.3]
### Fixed
- **Drop-to-attach stopped working in 4.12.2** — my regression, one version after getting it right. Do not repeat this mistake.
  - **What I did wrong**: armed with the real markup, I added a "fast path" that injected straight into `#filesUpload` whenever it was found in the DOM, skipping the menu. That input exists, but Qwen has not opened it, so a dispatched `change` on it is **ignored — silently**. The drop was swallowed, the injection reported success, and the menu path never ran. Result: drops did nothing at all.
  - **Why 4.12.1 worked**: it always drove Qwen's own `+` → "Upload attachment" flow, so the input was one Qwen had just opened itself.
  - **Fix**: the fast path now uses **only** an input Qwen opened earlier on this page (captured by hooking `input.click()`). `#filesUpload` found by selector is never used for injection — there is now a comment saying so, and a test that pins it.
  - The exact selectors from 4.12.2 are kept: they make driving the menu precise instead of guessed.

**Version**: 4.12.2 → 4.12.3

## [4.12.2]
### Changed
- **Drop-to-attach now uses Qwen's real selectors instead of guesses.** Naf supplied the live markup, which revealed the thing we had been hunting for: **Qwen does keep a hidden file input** — `<input id="filesUpload" multiple type="file" style="display:none">` — sitting *inside the `+` container*. It is only in the DOM once that container renders, which is why an earlier Elements search for `type="file"` returned `0 of 0`.
  - **`#filesUpload`** is now tried first. When it is present, the drop injects straight into it — **the menu never opens at all**, so there is nothing to hide.
  - **`.mode-select-open` / `[aria-label="Select Mode"]`** is the exact `+` trigger. Worth noting: it is a `role="button"` element, **not** a `<button>` — precisely why the old "leftmost `<button>`" fallback walked onto the microphone.
  - **`[role="menuitem"]` → `.mode-select-dropdown-item-name`** is the exact "Upload attachment" item.
  - Menu-driven discovery is now the *fallback*, not the primary path.
- The exact markup is recorded in comments in `interceptor.js`, so a future fix has the real DOM to work from rather than heuristics. Heuristics are retained only as a safety net.

**Version**: 4.12.1 → 4.12.2

## [4.12.1]
### Fixed
- **The drop handler clicked the microphone.** In 4.12.0, finding Qwen's `+` button fell back to "the leftmost icon-only `<button>` in the composer". Qwen's `+` is **not a plain `<button>`** (it is a `role="button"` element), so the scan skipped it and landed on the next icon-only button — the microphone. Dropping a file popped Chrome's "Permission denied when accessing microphone" prompt. Bad, and entirely my fault.
  - **A denylist now protects against this**: any candidate whose `aria-label`, `title` or text mentions mic / voice / record / speech / audio / speak / send / submit / stop / cancel / close / delete / remove / trash is **never** clicked.
  - **Better way of finding `+`**: walk *backwards in DOM order* from the composer input, since Qwen puts `+` immediately to its left. Positional guessing ("leftmost by x") is gone — that is what walked onto the mic.
  - **When nothing safe is found we do nothing at all.** Returning null means the drop passes through completely untouched. A silent no-op is always better than clicking a random control.
  - Also covers `role="button"` elements, not just `<button>`.

**Version**: 4.12.0 → 4.12.1

## [4.12.0]
### Added
- **True drag & drop on Qwen — no menu, no file dialog.** Drop a file anywhere on a Qwen page and it attaches itself. You never see Qwen's `+` menu open, and you never see a picker.
### Why this shape
- Qwen keeps **no** `<input type="file">` in the page and does **not** use `showOpenFilePicker`. It builds an input on demand, opens the picker, and discards it. So there is nothing to pre-find, and the extension has to drive Qwen's own attach flow instead of feeding a known element.
### How it works, in preference order
1. **Fast path** — once Qwen has opened its picker at least once, we know its input. Later drops inject straight into it. Instant, and nothing opens at all.
2. **First drop** — we click Qwen's `+` button, wait for the "Upload attachment" item, and click it. The instant Qwen calls `input.click()`, we swap in your dropped files and **swallow the click**, so the native file dialog never appears.
3. **Best case** — if the "Upload attachment" item is already in the DOM (hidden), we click it directly and the menu never opens at all.
### The menu is never visible
- While we drive the menu, `<html>` carries an `omniai-drop-busy` class, and an injected stylesheet sets `opacity: 0` on popovers, dropdowns, menus, dialogs and overlays. The menu opens, gets clicked, and closes without ever being painted. The class is cleared immediately afterwards, on every path including failures.
### Safety
- **The drop is only swallowed if we can actually handle it.** The attach controls are located *before* `preventDefault()` is called, so if there is nothing to drive, the event passes through completely untouched — a page we cannot help behaves exactly as it did before.
- **A real click is never hijacked.** The `input.click()` interception only fires while a dropped payload is waiting, and that payload is discarded after 5 seconds so a stale one can never steal a later genuine click.
- Qwen-only.

**Version**: 4.11.1 → 4.12.0

## [4.11.1]
### Fixed
- **Drop-to-attach never worked (4.11.0 was a false start).** The handler required Qwen's file input to still be attached to the page before using it. It never was, so the feature silently did nothing on every drop.
  - **What we learned the hard way**: Qwen keeps **no** persistent `<input type="file">` in the DOM (DevTools Elements search for `type="file"` returns `0 of 0`, before *and* after attaching a file), and it does **not** use `showOpenFilePicker` either (Sources global search: no matches). It builds an input on demand, opens the picker, and **discards it once the dialog closes**. So by the time a drop happens, the remembered input is always detached.
  - **Fix**: keep the detached input instead of rejecting it, and re-attach it inside the React root for the duration of the event — React delegates events at its container, so a detached node's `change` would never reach it. The input is removed again after 3s.
  - Also hooks `HTMLInputElement.prototype.showPicker` (not just `.click()`), since Qwen may open its picker either way.
- **Self-diagnosing console output.** The interceptor now logs `[OmniAI drop] armed (v4.11.1)` on load, `remembered Qwen file input` when it spots one, and either `handed N file(s) to Qwen` or an explicit message when no input is known. No console typing required — just read the Console tab.
- The fail-safe is unchanged: with no input known, the drop event is left **completely untouched**.

**Version**: 4.11.0 → 4.11.1

## [4.11.0]
### Added
- **Drag & Drop on Qwen Project Folders (and everywhere else on Qwen).** Dropping a file onto a Qwen project folder showed Qwen's own "Create file in …" overlay and then did nothing — **zero network requests, confirmed by HAR**. The extension now completes the drop for you.
### How it works
- **We do not reimplement the upload.** Qwen's upload is a four-step dance (`getstsToken` → presigned PUT to Alibaba OSS → `files/parse` → poll `parse/status`). Instead, the dropped files are handed to **Qwen's own `<input type="file">`** — the same one its `+ → Upload attachment` menu opens — and a `change` event is dispatched. Qwen then runs its normal upload path, so we inherit every future change Qwen makes to it. No signing, no API drift.
- **How the input is found**: `HTMLInputElement.prototype.click` is wrapped in the MAIN world to remember any file input Qwen opens, with a DOM scan as fallback.
- **Fails safe**: if no file input can be found, the drop event is left **completely untouched** — no `preventDefault`, no `stopPropagation`. A working page can never be made worse.
- **Capture phase** listener, so it runs before Qwen's own (broken) handler, which is then stopped to prevent a double attempt.
- **Qwen-only**, and only when a file input is known. Multiple files keep their order.

### Notes for testing
- If the very first drop on a freshly loaded page does nothing, click `+ → Upload attachment` once. That is what reveals Qwen's file input to us; drops work from then on. (Logged to the console as `OmniAI: drop-to-attach failed` if it ever misfires.)
- The file lands in the **composer as an attachment**, exactly like the `+` button — that is the only upload destination Qwen exposes on a project page. Send it as usual.

**Version**: 4.10.1 → 4.11.0

## [4.10.1]
### Fixed
- **Profile Sync looked switched-on while doing nothing**: turning the toggle on without linking a folder left the feature in a state that appeared active but could not sync. The toggle now opens the folder picker immediately when no folder is linked yet, so the setup cannot be half-done. Cancelling the picker still leaves the toggle on, with the status line naming the missing step.
### Note
- No code change to the sync itself. If the status line reads `No folder linked yet — click "Choose shared folder"`, the feature is working correctly and is simply waiting for a folder — in **every** profile you want in the group.

**Version**: 4.10.0 → 4.10.1

## [4.10.0]
### Added
- **Profile Sync — share settings between Chrome profiles.** Replaces the old "Universal Settings Sync", which never actually worked. Built for the case of 8 profiles where 2–8 should share settings and 1 should stay out: each profile has its own on/off switch, and only profiles with it ON participate.
### Why the old one could never work
- **It read a different file than it wrote.** The read fetched `chrome-extension://<id>/settings.json` from the extension folder; the write went to whatever path the save dialog was pointed at. Two paths, so they could never meet — unless you happened to pick the exact same file.
- **The 3-second poll did not run.** MV3 service workers are killed after ~30s idle, so `setInterval(checkUniversalSettingsSync, 3000)` only ticked while the worker happened to be awake.
- **Chrome caches extension-file reads.** Even with the correct path, `chrome-extension://` fetches can return stale bytes until the extension reloads — so a fresh write could be invisible. The v4.4.7 "content hash change detection" fix reads like an attempt to patch exactly this.
- **It could overwrite live settings with a stale file.** `Settings.json` still sits in the project root; the old loop would apply its contents over current settings. Those loops are now removed.
### How it works now
- **One path, both directions.** `profile-sync.js` reads and writes through the *same* directory handle (File System Access API), so the two can never disagree. This also sidesteps the extension-resource cache entirely, because reads go to disk, not through `chrome-extension://`.
- **Per-profile switch** (`Sync this profile`), stored in `chrome.storage.local` so it is never itself shared. Off by default — nothing changes in any profile until you turn it on.
- **Cross-profile sync happens on:** side panel open, every 4s while it is open, browser startup (`chrome.runtime.onStartup`), and service-worker wake. The side panel is a real page, so its timer actually runs.
- **A push can never clobber a newer remote change.** `pushChanges()` always pulls first, adopts anything newer, and only then writes — verified by test.
- **Echo guard.** Applying remote settings changes storage, which would otherwise re-trigger a push and bounce writes between profiles forever. Bookkeeping keys (`profileSync*`) are excluded from change detection, and any change landing right after an apply is ignored.
- **One file, one folder.** Click "Choose shared folder" once per profile and point every profile at the same folder; the extension keeps `omniai-profile-sync.json` inside it. Put the folder somewhere neutral (for example `G:\EXTENSIONS\_omniai-sync`), **not** inside the extension folder — Chrome watches unpacked extension directories.
### Not done yet (Stage 2, waiting on a real test)
- Conflicts are whole-file last-write-wins, softened by the pull-before-push rule. If two profiles change different settings inside the same 4s window, one change can still be lost. Per-key timestamps would fix that properly, and are worth adding only if this bites in practice.
- Chrome may drop folder access on a restart. If that happens the status line says so — click **Sync now** (a real click, so Chrome can re-grant).

**Version**: 4.9.1 → 4.10.0

## [4.9.1]
### Fixed
- **Project Folders Land at the Top Again**: opening any project folder (`/p/{id}`) landed you scrolled DOWN — the newest chats were off-screen, so you had to scroll up every single time.
  - **Cause**: "Scroll To Bottom" ran on *every* Qwen page. It finds its target with `getQwenScrollContainer()`, whose last-resort fallback scans for *any* large scrollable div. A project folder has no messages, but it does have a big scrollable chat list — so the fallback grabbed the list and dumped you at the oldest chats.
  - **Fix 1**: `runInitialAutoScrollCheck()` now bails out on anything that is not a real conversation. `/c/{id}` and `/p/{pid}/c/{cid}` keep auto-scrolling to the bottom; `/p/{id}` never does. The check is marked done so it stops retrying instead of looping.
  - **Fix 2**: the old "scroll to top on Qwen project pages" attempt at the top of `content.js` called `window.scrollTo()`, but Qwen's chat list lives in its own overflow container — so it did nothing at all. It now resets every scrollable container in the content area (skipping the sidebar, `pre`, and code blocks), covering whichever element Qwen actually scrolls.
  - **Safe by construction**: bounded to ~10s of attempts, then stops for good, and the first wheel / touch / key press cancels it — so it can never yank the page back while you are reading or scrolling. It also re-arms when you navigate into a project folder inside the app.
- **No regression to chat pages**: auto-scroll-to-bottom on `/c/{id}` and `/p/{pid}/c/{cid}` is unchanged and covered by tests.

**Version**: 4.9.0 → 4.9.1

## [4.9.0]
### Fixed
- **Project Name Now Actually Reaches the Tab Title**: project pages (`/p/{id}`) showed plain "Qwen Chat" instead of the project name. Root cause: the SPA hydrates and writes `document.title = "Qwen Chat"` *after* our two one-shot attempts (immediate + 2.5s), wiping them — and we never re-asserted. The name is now resolved and then **held**.
  - **Held at the source, not in the DOM**: `interceptor.js` (MAIN world) wraps `Document.prototype.title` and swallows the page's own writes while a title is locked. The page's assignment becomes a no-op, so the DOM never changes and there is nothing left to flip-flop. Content scripts have their own `Document.prototype` (isolated world), so our writes still land normally.
  - **Zero always-on machinery kept**: no `<head>` observer, no 1s title-restore watcher, no `pushState` route hooks, no interceptor response scanning. The cost is one boolean check per `document.title` write. The 4.7.0 title flip-flop and the 4.8.0 scroll flicker stay fixed.
  - **Bounded retries**: 5 attempts (0 / 0.7 / 1.8 / 3.5 / 6s) cover slow hydration *and* the HTML parser writing the real `<title>` after we run at `document_start`; then it stops completely.
- **Garbage Tab Titles from SVG Project Icons**: a project's `icon` field is either an emoji (`icon=🎨`) or an SVG reference (`icon=icon-line-folder-01&style=violet-500`). The SVG reference was being pasted in raw, so "Verdnox Packaging - Only Ref files" would have rendered as `icon-line-folder-01&style=character-primary-text📌Verdnox Packaging - Only Ref files`. SVG refs are now dropped, emoji are kept, and names that already start with their own emoji don't get a second one (`🔖📌Verdnox -- Frame Gen🎬` → `📌Verdnox -- Frame Gen🎬`).
### Added
- **Titles Update on In-App Navigation Again**: the existing 1s path watcher now re-resolves and re-locks the title when the route changes, so clicking a different chat in the sidebar updates the tab (undoes the 4.8.0 trade-off, at no extra timer cost).
- **12h Cache TTL**: cached titles expire after 12 hours, so renaming a project or chat no longer leaves a stale name stuck in the tab forever.
- **Project Chats Fall Back to the Folder Name**: on `/p/{pid}/c/{cid}`, if the chat title can't be fetched (brand-new chat), the project name is used instead of leaving Qwen's default.
- **Project List Fallback**: if `/api/v2/projects/{id}` fails, `/api/v2/projects/` is searched for the id.

**Version**: 4.8.14 → 4.9.0

## [4.8.13]
### Fixed
- **Apply (Chunk) While Editing No Longer Duplicates**: editing a queue item then pressing Apply (Chunk) now replaces that item in place with the chunked messages (cursor shifts if needed) and exits edit mode, instead of appending new items at the end and leaving Save Edit stuck on. Also fixed edit log always saying prompt #1.
### Changed
- **Clearer Labels**: `Imgs/Msg:` → `Imgs/Msg (Veo):`, `Cuts/Msg:` → `Cuts/Msg (Image):` so Veo batch vs Image chunk flows are obvious.

**Version**: 4.8.12 → 4.8.13

## [4.8.4] - Stable
### Fixed
- **Usage Bars Inside the Composer Card on All Layouts**: Unified placement — the anchor now finds the card (nearest vertical stack holding input + send) so bars render as the last line inside the composer on both chat pages and `/new`, instead of below it on one and inside on the other.
- **Self-Healing Bar Placement**: The composer renders progressively and re-renders mid-generation, which could strand the bars somewhere invisible even with fresh data (looked like "send → no bars → refresh fixes it"). The 1s tick now re-anchors the row into the card whenever it holds data but sits elsewhere; `setUsage` also re-anchors on every update.
### Added
- **Version Stamp in Console**: `[ClaudeCounter] v4.8.4 (Omni-Flash) initialized` logs on every claude.ai load, so DevTools (F12 → Console) shows exactly which code a tab runs — open tabs keep old injected code after an extension Reload until the tab itself is refreshed.

**Version**: 4.8.3 → 4.8.4

## [4.8.3]
### Fixed
- **Usage Bars Attached Below the Fold**: The model selector moved out of the input card into its own row beneath it, so the old flex-row toolbar search dropped the usage line at the bottom of the page. It now anchors as the last line inside the composer card (README look) on every layout. Live-verified: Session 19% / Weekly 0% bars render inside the composer after generation, even on Free plans (data arrives via the streamed `message_limit` event).
### Added
- **Persistent Usage Memory**: Last-known Session/Weekly % + reset time is now saved to `chrome.storage.local` on every update and restored on all pages (including new chats) with a live-ticking countdown. When a window ends with no fresh data, that bar drops to 0%. A newer streamed value always overwrites the memory.

**Version**: 4.8.2 → 4.8.3

## [4.8.2]
### Fixed
- **Claude Counter Working Again After Claude.ai UI Update**: The chat header was rebuilt (`chat-header` / `chat-title-split`, old `button:has(span.font-base-bold)` and `chat-menu-trigger` anchors are gone), so the token counter never attached. The header anchor now targets `chat-title-split` with legacy fallbacks.
- **`/usage` Request Hammering on Free Plans**: The endpoint now returns `five_hour: null, seven_day: null` on Free plans, which left the update timestamp unset and made the 1s tick refetch `/usage` every second. Usage fetches are now throttled to 60s (manual click refresh still forces).

**Version**: 4.8.1 → 4.8.2

## [4.8.1]
### Fixed
- **Project Header Ghost with Theme OFF**: The `.pcht` opaque background was scoped to `.omniai-classic-theme-active`, so it never applied when Qwen Classic Theme was toggled OFF. Now applies on all Qwen project pages regardless of theme state.

**Version**: 4.8.0 → 4.8.1

## [4.8.0]
### Rebuilt
- **Qwen Tab Title — Landing/Refresh Only (user spec)**: Title resolution now runs exactly twice per page load (immediately + one 2.5s retry for the SPA shell), then stops completely.
  - **Removed all always-on machinery** (the scroll-flicker culprit, confirmed by extension-off test): `<head>` MutationObserver title guard, 1s title-restore watcher, `pushState`/`replaceState`/`popstate` route hooks, storage-change title listener, and ALL interceptor title scanning (fetch clone+parse on every Qwen API response + full XHR open/send hooks).
  - **Kept**: the exact Network-tab endpoints — `/api/v2/chats/{id}?direction=up&limit=6` → `data.title` for `/c/*`, `/api/v2/projects/{id}` → `data.name`+`icon` for `/p/*` — with in-memory + `chrome.storage.local` caching so refreshes show titles instantly.
  - **Trade-off** (accepted): titles no longer update on in-app SPA navigation (clicking a different chat in the sidebar) — only on landing or refresh. Qwen may overwrite the title on scroll re-renders; we no longer fight it.

**Version**: 4.7.1 → 4.8.0

## [4.7.1]
### Changed
- **Project Header BG Match**: `.pcht` background `17171a` → `222222` to blend with Qwen page background.

**Version**: 4.7.0 → 4.7.1

## [4.7.0]
### Fixed
- **Tab Title Flicker on Scroll — Root Cause**: Qwen replaces `<title>` on every scroll re-render → observer restores → Qwen overwrites → observer restores → rapid flip-flop. Added 2-second cooldown (`TITLE_RESTORE_COOLDOWN`) so after any restore, the observer and watcher stay silent for 2 seconds, letting Qwen settle. Tab title now lands once and stays put.

**Version**: 4.6.9 → 4.7.0

## [4.6.9]
### Fixed
- **Scroll Ghost Text Behind Sticky Header**: CSS-only `.pcht` opaque background — no JS ancestor painting, no "big box".

**Version**: 4.6.8 → 4.6.9

## [4.6.8]
### Fixed
- **Scroll Flicker — Root Cause (`content.js:startThemeObserver`)**: The theme watcher observed the whole document and treated ANY added `img`/`svg` as a logo job. Every scroll tick (virtualized rows with icons) triggered a full `replaceLogos()` + stylesheet rewrite = full-page repaint storm. Now only real brand-logo nodes (`img#logo`, `a[href='/'] svg`, `svg[class*='logo']`, …) trigger, lazy-thumbnail `src` swaps are ignored, and bursts coalesce into one trailing pass (1.2s debounce). Scrolling no longer repaints the page.
- **Reverted Header Ghost Fix**: The `.pcht` opaque paint in 4.6.7 covered the entire project header block (title + chat list below). Removed — the ghost text on scroll is native Qwen sticky behavior, not our bug.

**Version**: 4.6.7 → 4.6.8

## [4.6.7]
### Fixed
- **Qwen Project Header Ghost Text While Scrolling (`/p/*`)**:
  - **Adaptive Opaque Header (`content.js:fixQwenProjectHeaderGhost`)**: The 4.6.6 class-name CSS missed Qwen's real sticky node. Now finds the project `<h1>`, walks up to the computed `sticky`/`fixed` ancestor, and paints it opaque `#17171a` — no class guessing, survives renames. Bounded retries (0.7s/2s/4.5s) cover late SPA renders, then stop. Runs even when the Tab Title toggle is OFF.
  - **Route hooks un-gated for header fix**: SPA watcher, `pushState`/`popstate` listener, and init now call `onQwenRouteChange()` on all Qwen pages (title logic still self-gates on its toggle).

**Version**: 4.6.6 → 4.6.7

## [4.6.6]
### Fixed
- **Qwen Tab Flicker on Scroll + Project Header Ghosting**:
  - **Generic-Only Title Guard (`content.js`)**: The `<head>` observer + 1s watcher now restore the tab title only when Qwen reset it to a generic label (`Qwen`, `Qwen Chat`, `New chat`, `chat.qwen.ai`). Real titles are never overwritten, so the tab stops flip-flopping between `Verdnox Packaging` and `Qwen Chat` on every scroll re-render.
  - **Opaque Project Sticky Header (`styles.css`)**: Qwen's project header is transparent, so chat rows slid visibly underneath it while scrolling. Project header containers now get a solid `#17171a` background (scoped to `.omniai-classic-theme-active`, Qwen-only).

**Version**: 4.6.5 → 4.6.6

## [4.6.5]
### Fixed
- **Qwen Tab Titles Showing Again (`/c/*` + `/p/*`)**:
  - **Exact API Endpoints from Network Tab**: Chat pages (`https://chat.qwen.ai/c/{id}`) now fetch `/api/v2/chats/{id}?direction=up&limit=6` (fallback `limit=1`, bare, `v1`) and read `data.title` (e.g. `branch·📌Thumbnail Storytelling Patterns`). Project pages (`https://chat.qwen.ai/p/{id}`) fetch `/api/v2/projects/{id}` and read `data.name` + `data.icon` (`icon=☘️` stripped, e.g. `☘️Verdnox Packaging`).
  - **XHR Interception Added (`interceptor.js`)**: Qwen serves some title reads via `XMLHttpRequest`, not `fetch` — added `XHR open/send` hook sharing the same `emitQwenItem` / `handleQwenJson` pipeline, plus list shapes (`data.list`, `data.chats`, `data.projects`).
  - **DOM Truncation Upgrade**: Sidebar links are CSS-ellipsized, so DOM text is now only an instant placeholder — a background API refresh always runs to upgrade to the full exact title.
  - **Title Protection on `<head>`**: Qwen React replaces the whole `<title>` node on SPA nav — observer now watches `<head>` (childList + characterData), not just the existing `<title>` element.

**Version**: 4.6.4 → 4.6.5

## [4.6.4]
### Fixed
- **YouTube Seek Duration Normalized to Exactly 5 Seconds**:
  - **Eliminated Double-Seek Stacking**: Resolved an issue where pressing Seek shortcuts (`E` / `D` for forward, `Q` / `A` for backward) on YouTube resulted in a 10-second jump instead of 5 seconds. Direct HTML5 `<video>.currentTime` modification was executing concurrently with synthetic `ArrowRight` / `ArrowLeft` KeyboardEvents dispatched to `#movie_player`, causing YouTube's native 5s seek handler to stack on top of the 5s direct DOM seek (5s + 5s = 10s).
  - **Dedicated YouTube Player Event Dispatching**: Isolated YouTube playback control (`isYouTube()`) to exclusively target YouTube's native `#movie_player` / `#shorts-player` via synthetic `KeyboardEvent` (`keydown` + `keyup`) with `composed: true`, allowing YouTube's native DASH media engine, on-screen HUD seek/volume indicators, audio sync, and telemetry to handle seeks cleanly at exactly 5 seconds.
  - **Deduplicated Document Event Dispatching**: Removed redundant secondary `document.dispatchEvent()` calls that risked triggering duplicate event listeners when bubbling is already active.
  - **Preserved Direct HTML5 Fallback for Non-YouTube Sites**: Maintained direct `<video>` manipulation (`currentTime ± 5s`, `volume ± 10%`) for custom embedded players and streaming platforms (such as `ridomovies.su`) lacking native keyboard event listeners.

**Version**: 4.6.3 → 4.6.4

## [4.6.3]
### Added & Unified
- **Unified Release (v4.6.2 Stability + Qwen Tab Title Renaming)**:
  - **Full Codebase Unification**: Merged the dynamic Qwen chat and project tab title renaming feature into the background-hardened Auto-Queue execution engine, ensuring a single, stable, and up-to-date extension build.
  - **Integrated Interceptor Pipeline (`interceptor.js`)**: Combined universal SSE streaming detection (`OMNIAI_AI_STREAM_STATE`) and file upload tracking with non-streaming Qwen chat/project API response inspection and instant SPA route change listeners (`history.pushState` / `popstate`).
  - **Consolidated Tab & Queue Content Manager (`content.js`)**: Integrated the Qwen Tab Title Manager (instant in-memory/local storage caching, `<title>` MutationObserver protection, DOM/API fallback) with the headless React value setter, single synthetic paste event dispatching, and zero-drop vision attachment verification.
  - **Sidepanel GUI & Sync Integration**: Verified `Qwen Tab Title` toggle switch under Sidepanel > Chat Settings, settings export/import routines, and synced storage bindings.

**Version**: 4.6.2 → 4.6.3

## [4.6.2]
### Fixed
- **Resolved Image Duplication / Looping on Qwen**:
  - **Single Paste Dispatch**: Replaced multi-target loops (which dispatched paste and drop events across textarea, prompt container, and parent wrappers simultaneously) with a single, direct synthetic `ClipboardEvent('paste')` on `textarea.message-input-textarea`.
  - **Eliminated Re-Dispatch Retry Duplication**: Removed the paste re-dispatch branch from `waitForFileUploads()` that previously fired duplicate paste events while images were still being uploaded, eliminating the bug that caused 4 images to loop into 5 and trigger Qwen's "max add up to 5 images" notification.
- **Fixed Queue Hang After Prompt 1 Completion**:
  - **Scoped Stream Interception (`interceptor.js`)**: Removed broad URL matching (`urlStr.includes('qwen')`, `urlStr.includes('/v1/')`) that caused routine background POST requests (telemetry, conversation updates, token stats) to lock `isNetworkStreaming` into an active state. Restricted stream detection strictly to verified `text/event-stream` and `application/x-ndjson` responses with an automatic 30s inactivity watchdog.
  - **Prioritized Live DOM over Network Flags (`content.js`)**: Updated `isAIGenerating()` to prioritize real-time DOM indicators. When the send button is enabled, no stop button is active, and streaming markers are absent, the queue immediately advances to the next prompt without stalling.

**Version**: 4.6.1 → 4.6.2

## [4.6.1]
### Fixed & Improved
- **Qwen Vision Attachment & Upload Verification**:
  - **Live Sandboxed Browser Tested**: Verified synthetic `ClipboardEvent('paste')` directly against `chat.qwen.ai`, observing immediate `.vision-item-container` creation (97ms) and DOM settling upon OSS upload completion.
  - **Bypassed Invasive File Input Clicks on Qwen**: Skipped clicking `<input type="file">` / upload buttons on Qwen which triggered native OS file chooser dialogues without registering files in React state.
  - **Targeted Vision Item Attachment Count**: Upgraded `countQwenAttachments` and `waitForFileUploads` to strictly count `.vision-item-container` and `.vision-item-image` elements matching `expectedCount`, and verify all upload spinners (`.circle-spinner`, `.vision-spinner`, `.vision-item-container-uploading`) clear before clicking Send.
  - **Guaranteed No-Drop Image Delivery**: Ensured the auto-queue will never submit prompts without verifying that all attached images have successfully rendered in Qwen's input card container.

**Version**: 4.6.0 → 4.6.1

## [4.6.0]
### Added
- **Background-Hardened Auto-Queue Execution**:
  - **Universal Network Stream Detection (`interceptor.js`)**: Intercepts `window.fetch` and `ReadableStream` readers on chat completion and streaming responses (`text/event-stream`). Dispatches `OMNIAI_AI_STREAM_STATE` message events to notify completion instantly when the response stream closes (`done: true`), bypassing deferred React DOM repaints in background/hidden tabs.
  - **Network File Upload Tracking (`interceptor.js`)**: Detects file upload requests and dispatches `OMNIAI_FILE_UPLOAD_COMPLETE` upon HTTP success, preventing upload queues from waiting indefinitely on frozen CSS spinners.
  - **Headless React Prototype Value Setter (`content.js`)**: Upgraded `setNativeValue()` to write prompt text directly via `HTMLTextAreaElement.prototype.value` descriptor with `_valueTracker` reset and synthetic `InputEvent` dispatching, completely decoupling prompt injection from window focus and `document.execCommand('insertText')`.
  - **Programmatic File Input Attachment (`content.js`)**: Upgraded `attachFilesToPage()` to inject `DataTransfer.files` directly into `<input type="file">` elements with bubbling `change` and `input` events, ensuring image attachments work when Chrome restricts synthetic clipboard paste and drag-and-drop events in background tabs.
  - **Form-Level Submit Triggering (`content.js`)**: Enhanced queue prompt submission to invoke `form.requestSubmit()` alongside native `Enter` keydown events and programmatic send button clicks, ensuring prompt dispatch even when button styles remain temporarily deferred.

**Version**: 4.5.9 → 4.6.0

## [4.5.9]
### Added
- **Dynamic Qwen Tab Title Renaming (Chats & Projects)**:
  - **Chat Tab Titles (`/c/{id}`)**: Automatically renames the browser tab title from the generic "Qwen Chat" to the exact conversation title (e.g. `Tomorrow's Date`, `📌Rain's Gentle Whisper`), matching the active chat ID from the URL.
  - **Project Tab Titles (`/p/{id}`)**: Renames project page tabs to include the project icon and name (e.g. `☘️Verdnox Packaging`), cleanly stripping any `icon=` prefixes.
  - **Non-Intrusive API Interception (`interceptor.js`)**: Hooks non-streaming chat and project API responses (`/api/v2/chats/{id}`, `/api/v2/projects/{id}`, chat rename `PATCH/PUT` payloads, and listing endpoints) to detect titles in real time without touching AI generation streams or Auto-Queue.
  - **Instant 0ms Cache & DOM Fallback (`content.js`)**: Leverages in-memory maps, `chrome.storage.local` persistence (`qwenTitle_{id}`), active sidebar element text, and direct API fallbacks so tab titles appear instantly upon page reload, navigation, or tab focus.
  - **SPA Navigation & Title Protection Observer**: Added `MutationObserver` protection to `<title>` to prevent Qwen's React application from resetting tab titles back to "Qwen Chat", alongside instant history `pushState`/`replaceState` route change listeners.
  - **Sidepanel Chat Settings Toggle**: Added `Qwen Tab Title` switch under Sidepanel > Chat Settings (default ON), fully integrated into settings sync and backup export/import.

**Version**: 4.5.8 → 4.5.9

## [4.5.8] - Stable
### Fixed
- **Google Flow Project Bounce Loop & 404 Recovery Rule**:
  - **Fixed Project Navigation Loop**: Corrected the "Back to projects" auto-click rule so that it exclusively targets Google Flow's "Project not found" 404 recovery page (`https://flow.google.com/404*`), using selector `.not-found-back-to-projects-button` (`<a class="not-found-back-to-projects-button" href="/">`).
  - **Prevented False Project Exit**: Removed workspace project URLs (`https://flow.google.com/project/*`) from the "Back to projects" rule, preventing active workspace editor sessions from automatically clicking the header back arrow and returning to the homepage.
- **Strict Content Security Policy (CSP) Worker Fix on `flow.google.com`**:
  - **Eliminated `worker-src 'self'` Violation**: Updated `startThrottleSafeInterval` in `flowmate-content.js` to skip `Blob` worker creation on `flow.google.com`, relying on `setInterval`, focus, visibilitychange, and DOM MutationObserver listeners to eliminate the Chrome Extensions security violation error.

**Version**: 4.5.7 → 4.5.8

## [4.5.7]
### Added
- **Google Flow Standalone Domain Migration (`flow.google.com`)**:
  - **Manifest Permissions**: Added `https://flow.google.com/*` to `host_permissions` and content script matches (`flowmate-content.js`) for full automation and redirect coverage on Google's new standalone domain.
  - **Automatic Redirect to `flow.google.com`**: Updated DeclarativeNetRequest dynamic rules and in-page fallback redirects to route `https://labs.google/`, `https://labs.google/fx/tools/flow`, and auth error endpoints directly to `https://flow.google.com/`.
  - **Angular Material "New project" Button Auto-Click**: Configured auto-click rule for the new Angular Material extended FAB button (`button.new-project-button`) with text "New project" on `https://flow.google.com/*`, preserving the default 1-second delay.
  - **Project URL Pattern Update**: Updated project navigation auto-click rules to target `https://flow.google.com/project/*` with enhanced selector coverage (`button.new-project-button, button.sc-16c4830a-1, button[aria-label*="Back" i], button.back-button`) and `arrow_back` icon text detection.
  - **Client-Side Exception Crash Detection**: Extended Next.js/Angular client-side exception detection in `flowmate-content.js` to monitor both `flow.google.com` and `labs.google`.
  - **Storage Auto-Migration**: Added startup migration in `background.js` to automatically upgrade all existing saved rules in `chrome.storage.local` to the new `flow.google.com` domain.

**Version**: 4.5.6 → 4.5.7

## [4.5.6]
### Added
- **Configurable Auto-Click Initial Delay**:
  - **Toggleable GUI Delay Controls**: Every auto-click rule card in the sidepanel now features an inline mini-toggle and custom delay input (in seconds) to control initial execution delay upon element detection.
  - **Default 1s Delay on "New Project"**: Configured the "New Project" button auto-click rule (`button.sc-16c4830a-1` on Google Flow) to default to an enabled 1-second delay, preventing rapid premature clicks before project workspace state settles.
  - **Cross-Profile Sync & Rule Persistence**: Auto-click delay settings (`delayEnabled`, `delay`) seamlessly persist across storage updates, settings exports, and Universal Settings synchronization.

### Changed
- **Stepped Auto-Click Retry / Cooldown Interval**:
  - **Progressive Cooldown Sequence**: Implemented a stepped retry cooldown schedule across all auto-click rules:
    - **2nd Click**: 3 seconds after 1st click.
    - **3rd Click**: 2 seconds after 2nd click.
    - **4th+ Clicks**: 1 second between subsequent clicks continuously while element remains clickable.
  - **Resilient High-Attempt Execution**: Raised max attempt threshold to ensure continuous steady 1s retries without premature stoppage.

**Version**: 4.5.5 → 4.5.6

## [4.5.5] - Stable
### Added
- **Ignored Draft Keywords Filter**:
  - **Customizable Exclusion List in Settings**: Added an "Ignored Draft Keywords" configuration setting directly under the Draft Saver toggle in the Settings panel (default: `"Ready?, veo, ok, hi, hello"`).
  - **Solely-Typed Word Blacklist**: If an input box contains solely one of the specified keywords (trimmed and case-insensitive), it is immediately ignored and prevented from saving to `chrome.storage.local` drafts.
  - **Automatic Existing Draft Cleanup**: Updating the ignored keyword list or opening the Drafts panel automatically prunes any existing saved drafts matching the ignored keywords from local storage.
  - **Cross-Profile Sync & Export**: `draftIgnoredKeywords` is fully integrated into Universal Settings sync, JSON exports, and cross-tab settings broadcasting.

### Fixed
- **Universal Settings Sync Draft Isolation**:
  - **Stripped Draft Keys from Settings Files**: Removed legacy draft keys from `Settings.json` and `Settings - Copy.json`.
  - **Sanitized Auto-Fetch**: Updated `normalizeUniversalSettings` in both `background.js` and `sidepanel.js` to strictly ignore and strip any `/Draft_/` keys during Universal Settings auto-fetch, preventing drafts from resurrecting or syncing across different browser profiles.

**Version**: 4.5.4 → 4.5.5

## [4.5.4]
### Fixed
- **Draft Clearing on Send (<kbd>Ctrl</kbd>+<kbd>Enter</kbd> & Send Button)**:
  - **Dynamic Send Button Delegated Capture**: Fixed an issue where dynamically rendered Send buttons in React/Vue chatbots (Claude, ChatGPT, Gemini, DeepSeek, Qwen) bypassed draft clearing because initial click listeners were only attached once on page load. All Send button clicks are now captured dynamically via document-level delegated listeners.
  - **<kbd>Ctrl</kbd>+<kbd>Enter</kbd> vs Line Gap Alignment**: When `claudeEnterDisable` (Enter as newline / Ctrl+Enter as send) is active, pressing <kbd>Enter</kbd> preserves the draft while inserting a newline, and pressing <kbd>Ctrl</kbd>+<kbd>Enter</kbd> / <kbd>Cmd</kbd>+<kbd>Enter</kbd> immediately clears the stored draft.
  - **Re-Save Suppression Lock (3s)**: Introduced a post-send draft saving lock to prevent late `keyup`, `input`, or delayed `paste` events from re-saving the prompt back into `chrome.storage.local` while the chat framework clears the DOM or transitions URLs.
  - **New Chat Transition Cleanup**: Multi-interval sweep (300ms, 1200ms, 2500ms) guarantees that both temporary `default` keys and newly assigned chat UUID keys are completely purged from storage upon sending.
  - **Token Analytics Tracker Synchronization**: Real-time token analytics tracker now accurately captures prompt token metrics on <kbd>Ctrl</kbd>+<kbd>Enter</kbd> submissions and modern dynamic Send buttons.

**Version**: 4.5.3 → 4.5.4

## [4.5.3]
### Fixed
- **Multi-Message Lazy Copy Combined Extraction**:
  - **Eliminated Single-Button Click Simulation**: Replaced asynchronous button-clicking loops with instant, zero-latency DOM-to-markdown extraction across all selected assistant messages. This eliminates the issue where clicking individual copy buttons triggered on-screen toasts, took seconds to complete, expired user gesture activation, and only left the first clicked message on the OS clipboard.
  - **Atomic Combined Clipboard Copy**: Selected messages (e.g. last 4 responses) are now extracted instantaneously in <5ms, joined into a single unified markdown document with proper spacing (`\n\n\n`), and copied to the OS clipboard in one single write action.
  - **Extension Clipboard Permissions**: Added `clipboardWrite` and `clipboardRead` permissions to `manifest.json` along with textarea fallback in the sidepanel UI, guaranteeing clipboard write operations succeed unconditionally across all platforms.

**Version**: 4.5.2 → 4.5.3

## [4.5.2]
### Fixed
- **Lazy Copy on Qwen (`chat.qwen.ai`)**:
  - **CSP-Bypass Interceptor Registration**: Registered `interceptor.js` directly as a MAIN world content script (`"world": "MAIN"`) in `manifest.json`, eliminating CSP injection blocks and guaranteeing instant clipboard capture across `navigator.clipboard.writeText`, `navigator.clipboard.write`, `DataTransfer.prototype.setData`, and `document.execCommand('copy')`.
  - **Duplicate Message Container Resolution**: Replaced the ambiguous container selector with `getQwenAssistantMessages`, ensuring `.qwen-chat-message-assistant` wrappers are counted strictly once and eliminating double-counting or fragmented slice ranges.
  - **Precise Action Footer Copy Button Targeting**: Implemented `findQwenCopyButton` to strictly target the response action footer copy button (`button.qwen-chat-package-comp-new-action-control-container-copy`, `#qwpcicon-copy`, `aria-label="Copy"`, `aria-label="复制"`), completely isolating it from inner code block copy buttons.
  - **Pointer & Mouse Event Dispatching**: Updated `triggerClick` to dispatch standard `PointerEvent` and `MouseEvent` sequences required for React 18 event listeners.
  - **Markdown Fallback & Paragraph Normalization**: Upgraded `convertElementToMarkdown` to handle Qwen's `.qwen-markdown-paragraph` and `.qwen-markdown-space` elements while stripping thinking status cards (`.qwen-chat-tool-status-card`, `.qwen-chat-thinking-tool-status-card-wraper`).
  - **Per-Message Extraction Fallback**: In `performFooterLazyCopy`, if a button's clipboard capture does not return text within 700ms, it automatically falls back to DOM markdown extraction for that message.

**Version**: 4.5.1 → 4.5.2

## [4.5.1]
### Fixed
- **Attach Media Button Dead Click**: The "Attach Media" button in the Auto Queue prompt panel (`btn-attach`) had no click listener registered, so clicking it did nothing. It is now wired to the Library media picker modal (same as the Library tab's "Attach from Library" button), letting you attach media items to queued prompts again.

**Version**: 4.5.0 → 4.5.1

## [4.5.0]
### Fixed
- **Focus-Loss Freeze (Root-Cause Fix)**: Resolved queues and automation stalling whenever the Chrome window lost focus (switching to another app, another profile's window, or minimizing). Chrome marks occluded windows as *hidden* pages and aggressively throttles ALL JavaScript timers — including Web Worker timers — down to 1/minute, and Memory Saver can then freeze or discard the tab entirely. The chat tab now emits an inaudible **audio keep-alive** tone while a queue or Auto-Send session is active: per Chrome's documented throttling rules, pages producing real (non-silent) sound are exempt from every throttling stage and are never frozen/discarded, so multi-profile background queue execution keeps running uninterrupted. The keep-alive starts/stops automatically with queue runs and Auto-Send.
- **Automation Loop Deadlock**: A failed or killed timer worker previously orphaned pending promises, freezing the queue permanently (even after refocusing) until a manual page reload. Pending timers are now flushed when the worker errors, `postMessage` failures resolve immediately, and every worker wait has a watchdog fallback so a lost message can never stall the loop.
- **Background-Native Send Path Timing**: File attachment settle delay, upload-completion polling, Auto-Send re-check delay, and the LazyCopy copy-button fallback now use the throttle-immune worker timer instead of plain `setTimeout`, which Chrome delays up to 1 minute in hidden pages.
- **Quiet Time Setting Now Enforced**: The "Quiet Time" pacing option was loaded from settings but never actually applied; it now inserts a configurable pause between the AI finishing its response and the next queued prompt being sent.
- **Google Flow Auto-Click Background Polling**: `flowmate-content.js` auto-click polling now uses a Web Worker-driven interval (with blob-worker/setInterval fallback for strict CSP), keeping button detection, clicking, and crash-reload recovery alive at full speed in unfocused windows.

**Version**: 4.4.7 → 4.5.0

## [4.4.7]
### Fixed
- **Universal Settings Auto-Fetch & Multi-Profile Sync Reliability**:
  - **Flat & Nested Format Normalization**: Added intelligent data normalizer to parse both flat exports (`redirectRules`, `extRules`, `autoClickRules` at root) and nested sync structures (`{ local, sync }`), preventing "Invalid settings.json format" errors when syncing custom settings files.
  - **Case-Insensitive & Clean URL Fallback**: Resolves `settings.json` and `Settings.json` seamlessly without appending query strings that could trigger file resolution failures on unpacked extension paths in Windows.
  - **Content Hash Change Detection**: Introduced real-time content hashing (`simpleHash`), allowing automatic background sync and reloads to immediately detect manual edits to `settings.json` even when `lastUpdated` timestamp is unchanged.
  - **Instant Rule Activation & Sidepanel Sync Broadcast**: Automatically applies declarativeNetRequest dynamic redirects, extension rules, and content script notifications immediately on sync, while broadcasting `UNIVERSAL_SETTINGS_SYNCED` to update any open sidepanel UI without requiring a manual refresh.

**Version**: 4.4.6 → 4.4.7

## [4.4.6]
### Feature
- **Google Labs Auth Error Auto-Redirect**: Added built-in redirect rule to immediately bounce from Google Labs FX authentication error pages (`https://labs.google/fx/api/auth/error`) back to Google Flow (`https://labs.google/fx/tools/flow/`).
- **Multi-Tier Auth Error Route Exception**: Updated `matchRedirect` in both `background.js` and `flowmate-content.js` to allow `/fx/api/auth/error` URL patterns to be redirected while still safeguarding active sign-in callback and OAuth authorization endpoints.

**Version**: 4.4.5 → 4.4.6

## [4.4.5]
### Fixed
- **Hydration-Resilient Auto-Clicking & Full Event Simulation**: Resolved an issue on Google Flow (`https://labs.google/fx/tools/flow`) where buttons (such as "Create with Google Flow" and the cookie consent banner "OK, got it") were clicked before Next.js/React completed client-side hydration, causing one-shot click lockouts.
- **Smart Click Retries & Cooldown**: Implemented a retry system allowing up to 8 attempts spaced with a 600ms cooldown as long as the target element remains attached to the DOM, ensuring hydrated event listeners successfully trigger.
- **Complete Pointer & Mouse Event Chain**: Enhanced `simulateClick()` to dispatch the full event lifecycle (`pointerover` → `pointerenter` → `mouseover` → `pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`) with full event bubbling and composition.
- **Normalized Text & URL Matching**: Improved element text matching (supporting `textContent` and `innerText` with normalized whitespace) and refined URL pattern matching across trailing slashes, query parameters, and hash fragments.

**Version**: 4.4.4 → 4.4.5

## [4.4.4]
### Feature
- **Auto-Click "OK, got it" Cookie Button**: Added a new built-in auto-click rule for Google Labs' cookie banner button text `OK, got it` (`button.glue-cookie-notification-bar__accept` on `https://labs.google/*`), so the banner is dismissed whenever it appears. The existing `Agree` rule is kept untouched for the other button.

**Version**: 4.4.3 → 4.4.4

## [4.4.3]
### Feature
- **Auto-Click Cookie Consent "Agree" on Google Labs**: Added a built-in auto-click rule for Google Labs cookie notification banners (`button.glue-cookie-notification-bar__accept`) across `https://labs.google/*` to automatically dismiss cookie consent prompts and unblock workspace interactions.

**Version**: 4.4.2 → 4.4.3

## [4.4.2]
### Feature
- **Auto-Click "Sign in with Google" on Labs Auth**: Added a built-in auto-click rule for Google Labs FX authentication sign-in pages (`https://labs.google/fx/api/auth/signin*`). Automatically detects and clicks the `Sign in with Google` submit button (`button.button`) to fast-track login flows without manual button pressing.

**Version**: 4.4.1 → 4.4.2

## [4.4.1]
### Fixed
- **Google Labs (`labs.google`) & Google FX Landing Redirect**: Fixed `https://labs.google/` redirects failing when landing on Google Labs FX (`https://labs.google/fx/` or `https://labs.google/fx`). Updated DNR regex generation in `background.js` to match both root domain and `/fx` landing paths, seamlessly routing traffic to Google Flow (`https://labs.google/fx/tools/flow`).
- **Multi-Layer Redirect Fallback System**:
  - **DNR Network Interception**: Atomic `updateDynamicRules` eliminates rule ID race conditions and ensures dynamic rules are immediately active upon startup.
  - **Background Tab Navigation Watcher**: `chrome.tabs.onUpdated` intercepts tab navigations and instantly redirects matching tabs even if DNR was bypassed via Omnibox autocomplete or history navigation.
  - **In-Page `document_start` Interceptor**: `flowmate-content.js` now executes at `document_start` to detect matching redirect URLs and perform instant `location.replace()` before the landing page renders.
  - **Live Tab Scanner**: Dynamically scans and redirects any currently open tabs matching updated redirect rules upon rule sync.

**Version**: 4.4.0 → 4.4.1

## [4.4.0]
### Feature
- **Auto-Refresh on Client-Side Crash for Google Flow (`labs.google`)**: Added a dedicated **Auto-Refresh on Crash** toggle in the Auto Click panel. Detects Next.js client-side exception crash screens (`Application error: a client-side exception has occurred while loading labs.google...`) on `https://labs.google/*` and automatically reloads the page to instantly recover the workspace.
- **Smart Crash Loop Prevention**: Features an exponential backoff safeguard using session storage to prevent rapid refresh cycles if a project is permanently broken, while auto-resetting after healthy session stability.
- **Activity Log & Settings Sync Integration**: Broadcasts reload attempts directly to Omni-Flash Assistant's unified live activity log stream and integrates seamless universal settings backup and synchronization.

**Version**: 4.3.0 → 4.4.0

## [4.3.0]
### Feature
- **Quick Lazy Copy in Auto Queue Tab**: Added a dedicated Copy Messages section right at the bottom of the Auto Queue tab containing Count, Direction selectors, and both **Lazy Copy** and **Download (.md)** buttons. Allows 1-click copying and downloading directly from the queue screen without having to switch tabs.
- **Balanced 50-50% Button Layout**: Refactored the Lazy Copy and Download buttons in both the Lazy Copy panel and the Auto Queue tab into a clean 50-50% grid split, giving both buttons equal width, distinct visual hierarchies, and clear text labels.
- **Two-Way Live Sync**: Linked Count and Direction inputs across both the Auto Queue and Lazy Copy panels so changes in one tab instantly reflect and save in the other tab.

**Version**: 4.2.0 → 4.3.0

## [4.2.0]
### Fixed
- **Lazy Copy Native Button Clicking**: Fixed Lazy Copy failing to find Qwen copy buttons due to an incorrect `div` tag query selector. Lazy Copy now accurately queries and triggers the native `<button>` element on Qwen (`button.qwen-chat-package-comp-new-action-control-container-copy`, `button[aria-label="Copy"]`), capturing the pristine, original Markdown output (with intact code blocks, headers, and linebreaks) directly from Qwen's clipboard payload.
- **Top-to-Bottom Processing Order**: Message copy buttons are sequenced chronologically from top to bottom before copying, ensuring selected responses (e.g. last 6 or 9 responses) are merged in the exact natural conversation order.
- **Universal Clipboard Interceptor**: Enhanced `interceptor.js` to intercept all clipboard APIs (`writeText`, `write`, `execCommand('copy')`, and `copy` event listeners), guaranteeing reliable capture across Qwen, Claude, ChatGPT, DeepSeek, and Gemini.
- **Smart Markdown Fallback**: Completely revamped the DOM fallback extractor to preserve code fences (```` ```lang ````), headings, bullet lists, bold/italic, and horizontal dividers instead of flattening into raw unformatted text.

### Feature
- **Auto-Download & Dedicated Markdown Download**: Added an "Auto-Download File (.md)" option toggle and a dedicated **Download (.md)** button to the Lazy Copy panel. Automatically saves merged responses into clean `.md` files named after the active chat topic (e.g., `Clone_of_Chapter_7_last_6_responses.md`).

**Version**: 4.1.6 → 4.2.0

## [4.1.6]
### Fixed
- **Unfocused Background Queue Lockup**: Fixed a critical logic flaw where the automation loop got trapped in an infinite `User typing, pausing automation...` wait state whenever a background tab failed to immediately clear the injected prompt.
- **Accurate AI Generation Detection**: Replaced the flawed `isButtonDisabled` helper with `isAIGenerating`, preventing the loop from falsely assuming the AI is responding just because the Send button hasn't re-rendered yet.
- **React 18 Value Tracker Reset**: `setNativeValue` now resets React 18's internal `_valueTracker` and dispatches `InputEvent` + `composed: true` synthetic events, ensuring React input components update properly even when the window is in the background.
- **Blob Worker CSP Fallback**: Added an inline `Blob` worker fallback to `timer-worker.js` to ensure the background timer never falls back to throttled `setTimeout` on strict CSP domains.

**Version**: 4.1.5 → 4.1.6
### Feature
- **Extension Settings Quick Access**: Added a settings gear icon in the header directly to the left of the shield (VPN) icon. Clicking it opens the extension's Chrome management and permissions details page (`chrome://extensions/?id=...`).

**Version**: 4.1.4 → 4.1.5
### Fixed
- **Background Queue Execution**: Fixed a critical issue where the prompt queue would stop sending messages when the Chrome window lost focus (e.g., switching between Chrome profiles). Chrome aggressively throttles `setTimeout` timers in unfocused windows, which froze the automation loop. The content script now uses a **Web Worker** for all timing operations — Web Workers run on a separate thread and are immune to Chrome's background tab throttling. This enables reliable multi-profile queue execution across 8+ simultaneous Chrome profiles.
- **Runner State Preservation**: Fixed the side panel's `pollTabStatus()` from killing the active queue runner when a tab switch was detected. The runner state (`isRunning`, `pinnedQueueTabId`) is now preserved when a queue is actively executing, allowing the content script to continue autonomously regardless of which tab the user is viewing.

**Version**: 4.1.3 → 4.1.4

## [4.1.3]
### Fixed
- **Prompt Queue Auto-Scroll**: Fixed an annoying issue where the Prompt Queue list would automatically scroll and snap back to the active item every time the queue's state updated, making it impossible to read or scroll through queued items while processing was ongoing. The queue now only auto-scrolls when the active prompt actually changes.

**Version**: 4.1.2 → 4.1.3

## [4.1.2]
### Fixed
- **Same-Tab Branching Bug**: Fixed an edge-case where clicking "Branch from Friendly Greeting" inside a currently running tab would permanently overwrite the new chat's storage namespace with the old chat's queue. The extension now correctly distinguishes between a fresh chat gaining an ID versus navigating between two established chats.

**Version**: 4.1.1 → 4.1.2

## [4.1.1]
### Fixed
- **Cross-Tab Queue Bleeding**: Resolved an issue where opening the side panel in a new tab would incorrectly inherit the prompt queue of the previously active tab. The side panel now dynamically tracks your active tab and cleanly isolates storage data between different instances without cross-contamination.

**Version**: 4.1.0 → 4.1.1

## [4.1.0]
### Feature
- **Auto-Chunker File Support**: The Auto-Chunker can now read directly from dragged-and-dropped `.md` or `.txt` files attached to the prompt box. If the text input is empty, it automatically unpacks the attached file, chunks it seamlessly, and removes the file from attachments to prevent redundant uploads.

**Version**: 4.0.1 → 4.1.0

## [4.0.1]
### Fixed
- **Auto-Chunker UI**: Fixed an issue where the "Cuts/Msg" selector had a fixed width. Both the selector and the "Apply (Chunk)" button now perfectly share 50% of the container width to match the style of the top buttons.

**Version**: 4.0.0 → 4.0.1

## [4.0.0]
### Feature
- **Auto-Chunker for Markdown Prompt Queuing**: Added a new UI feature under the prompt input to automatically split large pasted markdown texts by `📌 Cut` markers, cleanly retaining context headers, and batching them into configurable sizes (10, 20, 30, etc.) instantly into the prompt queue.
- **Parallel Tab Architecture**: Completely refactored the Chrome side panel logic to provide isolated, tab-specific execution environments. You can now reliably run unlimited parallel instances of the extension across different tabs.
### Fixed
- **Queue Sync Issue**: Resolved the "yo, ysup, meow" UI desync glitch by enforcing that the extension's UI mirrors the background worker's live queue as the absolute source of truth.
- **New Tab Storage Collision**: Parallel "New Chat" tabs now correctly generate isolated namespace buckets using the browser's `tabId` until a proper chat URL is generated.

**Version**: 3.9.4 → 4.0.0

## [3.9.4]
### Feature
- **Auto-Click Back to Projects on Google Flow**: Added automatic click rule for "Back to projects" button (`button.sc-16c4830a-1`) targeting Google Flow project pages (`https://labs.google/fx/tools/flow/project/*`).

**Version**: 3.9.3 → 3.9.4

## [3.9.3]
### Fixed
- **Deep Link & Subpath Navigation Matching**: Enhanced `matchExtUrl()` in `background.js` to handle subdomains and subpaths robustly. Navigating between internal subpages (e.g. `/channel/...` to `/analytics` or `/videos`) on target sites like YouTube Studio now consistently maintains the extension disable state without triggering accidental VPN auto-restoration.

**Version**: 3.9.2 → 3.9.3

## [3.9.2]
### Restored & Fixed
- **Retained Active Tab Extension Auto-Restore**: Maintained active tab evaluation in `checkAndRestoreDeactivatedExts()` so VPN extensions are automatically re-enabled whenever user switches active focus away from a disable-rule website (e.g. YouTube Studio) to preserve seamless VPN protection for active browsing.

**Version**: 3.9.0 → 3.9.2

## [3.9.0]
### Feature
- **Session Usage Increase Progression in Tooltip**: Added history tracking for 5-hour session token utilization percentage steps (e.g. `0 -> 20% -> 32% -> 45% -> 67%`) displayed directly at the top of the session hover popup tooltip. Keeps the last 5 percentage entries for the active window and automatically syncs across tabs and page reloads via `chrome.storage.local`.

**Version**: 3.8.3 → 3.9.0

## [3.8.3]
### Feature & Enhancement
- **Sleek Toggle Switches for Extension Rule Links**: Replaced standard checkboxes with custom iOS-style toggle switches (`.switch.mini-switch`) beside each URL link in multi-link extension rule cards.
- **Toggle Action Logging**: Comprehensive activity logging added for all toggle interactions (per-link switches, master Extension Rules switch, master Redirect switch, master Auto Click switch, individual redirect rules, and auto click rules).
- **12-Hour Max Log Auto-Purge**: Implemented automated 12-hour expiration purging (`purgeExpiredLogs`). Log entries older than 12 hours max are automatically deleted from storage and UI.

**Version**: 3.8.2 → 3.8.3

## [3.8.2]
### Fixed
- **Unified Log Persistence & Cross-Context Streaming**: Resolved log loss issue where logs were stored as in-memory arrays and lost on sidepanel close/reload. Logs are now persistently saved to `chrome.storage.local` with real-time runtime broadcasting. Added auto-click trigger logging from `flowmate-content.js`, background tab matching logs, redirect rule sync logs, and instant shield activity logging.

**Version**: 3.8.1 → 3.8.2

## [3.8.1]
### Feature
- **Per-Link ON/OFF Toggles in Extension Rules**: Added an individual interactive checkbox toggle beside each URL link in multi-link extension rule cards. Users can now temporarily disable individual links without deleting them. Disabled links display with dimmed line-through styling in the UI and are automatically ignored by background tab scanning.

**Version**: 3.8.0 → 3.8.1

## [3.8.0]
### Feature
- **Multi-Link Extension Rules**: Added multi-link support to Extension Rules (`More > Extensions`). A single set of selected extensions and action (`Enabled` / `Disabled`) can now target multiple URL links within one rule card. Includes inline `+ Add Link` and individual link removal (`✕`) buttons with full backwards compatibility for existing single-link rules.

**Version**: 3.7.0 → 3.8.0

## [3.7.0]
### Feature
- **Lazy Copy Support for Claude.ai**: Added full Lazy Copy support for Claude's updated web UI structure (`claude.ai`). Integrates with Claude's native action bar copy buttons (`button[data-testid="action-bar-copy"]` / `button[aria-label="Copy"]`), `<div role="article">` message containers, `.contents` markdown blocks, and user message bubbles (`[data-user-message-bubble="true"]`).

**Version**: 3.6.0 → 3.7.0

## [3.6.0]
### Feature
- **Markdown (.md) Support in Library**: Expanded the Media Library and Attachments picker to full support for Markdown (`.md`) text documents. `.md` files can now be uploaded, stored in IndexedDB, picked with custom Markdown icons/badges, and attached to prompts across all AI platforms (Claude, Qwen, ChatGPT, DeepSeek, Gemini).

**Version**: 3.5.1 → 3.6.0

## [3.5.1]
### Fixed
- **Instant VPN Shield Disable Persistence**: Fixed an issue where background tab scan (`scanAndSyncExts()`) was automatically re-enabling VPN extensions immediately after clicking the header green shield button to turn them OFF. Introduced the `manualVpnDisabled` flag to ensure user-initiated OFF toggles stay disabled until explicitly turned back ON.

**Version**: 3.5.0 → 3.5.1

## [3.5.0]
### Feature
- **Instant VPN Shield Customization**: Added an **Instant Shield Toggle Targets** card under the Extensions tab (`#more-extensions`). Users can explicitly choose which installed extensions the header green shield button toggles ON/OFF in 1 click. Includes an **Auto-Select VPNs** button that auto-detects installed VPN and Proxy extensions.
- **1-Click Extension Enable/Disable**: Each extension in the **Installed Extensions** list now features an interactive **ON/OFF switch** allowing instant 1-click toggling of any Chrome extension, complete with real-time status synchronization.

**Version**: 3.4.1 → 3.5.0

## [3.4.1]
### Enhanced
- **Taller Media Picker View (5 Rows)**: Increased `.picker-grid` max-height to 500px and added `max-height: 92vh` to `.modal-card-large`, allowing 5 full rows of 4-column media thumbnails to fit in view cleanly without cutting off the 5th row.

**Version**: 3.4.0 → 3.4.1

## [3.4.0]
### Enhanced
- **Attach Media Popup Grid (4 Columns)**: Updated the "Attach Media from Library" modal grid to 4 columns (up from 3 dynamic columns). Expanded the modal width to 480px and grid scroll area height to 400px so more media items are visible at once.
- **Newest / Oldest Media Sorting**: Replaced the "+ New Upload" button in the picker modal with a sorting dropdown allowing users to instantly switch between **Newest** (descending) and **Oldest** (ascending) media creation order.

**Version**: 3.3.2 → 3.4.0

## [3.3.2]
### Fixed
- **Qwen Empty Content Error Auto-Retry**: Added detection for Qwen's `"The current content is empty, please regenerate."` error message notice. When detected, Omni-Flash Assistant now automatically locates the regenerate button (`aria-label="Regenerate"`) inside the response message footer container (`.message-hoc-container` / `.response-message-footer`) and clicks it to retry before advancing the queue.

**Version**: 3.3.1 → 3.3.2

## [3.3.1]
### Fixed
- **Syntax Error (`content.js:2492`)**: Fixed a missing closing brace `}` on `waitForFileUploads()` function that caused an `Uncaught SyntaxError: Unexpected token ')'` crash on tab load.

**Version**: 3.3.0 → 3.3.1

## [3.3.0]
### Feature
- **Background Execution & Pinned Target Tab**: When starting prompt queue execution, the sidepanel now pins the specific target tab (`pinnedQueueTabId`). Switching active browser tabs (e.g. to YouTube, Notion, or another Qwen tab) will no longer pause execution or divert messaging.
- **Strict Qwen Project & Chat Isolation**: Updated `queryChatId()` in the sidepanel to match `getChatId()` in `content.js` — correctly separating `/p/<project_id>` project sessions and `/c/<chat_id>` chat sessions. Distinct project queues and cursors never collapse, mix up, or overwrite each other when switching between tabs.

**Version**: 3.2.3 → 3.3.0

## [3.2.3]
### Fixed
- **Qwen Connection Error Auto-Retry**: Added detection for Qwen connection error status banners (`"Oops! There was an issue connecting to..."`). During automated prompt execution, if a connection error occurs after sending, Omni-Flash Assistant now automatically locates and clicks Qwen's **Regenerate** button (`aria-label="Regenerate"` / `#icon-line-arrow-rotate-right-02`) to retry the failed prompt before advancing to the next item in the queue.

**Version**: 3.2.2 → 3.2.3

## [3.2.2]
### Fixed
- **Reversed Seek Key Directions**: Reversed `Q`/`A` and `E`/`D` seek bindings to match natural QWERTY key placement (`Q`/`A` on the left = seek backward / `ArrowLeft`, `E`/`D` on the right = seek forward / `ArrowRight`). Updated sidepanel legend card accordingly.

**Version**: 3.2.1 → 3.2.2

## [3.2.1]
### Fixed
- **Embedded Player & Cross-Frame Hotkeys (`ridomovies.su`)**: Updated `seek-volume-content.js` to detect parent domain context across player iframes using `document.referrer` and `window.location.ancestorOrigins`. Added direct HTML5 `<video>` volume and `currentTime` property manipulation and cross-frame `postMessage` event relaying so shortcuts work seamlessly on RidoMovies and third-party iframe video hosts.

**Version**: 3.2.0 → 3.2.1

## [3.2.0]
### Feature
- **Renamed YouTube Tag to "Seek / Volume"**: Updated sub-navigation button, card titles, key map legend, and export modal to "Seek / Volume Shortcuts".
- **Dynamic Multi-Website Compatibility**: Extended Seek / Volume hotkeys to support multiple video streaming websites. Added `youtube.com` and `https://ridomovies.su/` as default enabled sites.
- **Custom Supported Website List & Controls**: Added a text input box and `+ Add` button in the sidepanel to register additional site URLs/domains. Each site item includes an individual ON/OFF toggle switch and a `✕` cross delete button.
- **Updated Key Map Rules**:
  - `W` / `w` = volume up (`ArrowUp`)
  - `S` / `s` = volume down (`ArrowDown`)
  - `Q` / `q`, `A` / `a` = right arrow (`ArrowRight` - seek forward / right)
  - `E` / `e`, `D` / `d` = left arrow (`ArrowLeft` - seek backward / left)

**Version**: 3.1.0 → 3.2.0

## [3.1.0]
### Feature
- **Hotkeys & Key Bindings Sub-Tab**: Added a dedicated `Hotkeys` category button in sub-navigation row 3 of the **More** tab (alongside `Claude Counter`) to configure custom keyboard shortcuts.
- **Background Tab Duplication (`Ctrl + Alt + D`)**: Implemented rapid background tab duplication triggered by pressing `Ctrl + Alt + D`. Duplicates tabs on the right side while automatically retaining active tab focus so users can spam `D` (e.g. 5+ times) to create multiple duplicate tabs without tab-switching flicker.
- **Shortcut Setting Control**: Added an ON/OFF toggle switch under **More > Hotkeys** for user customization.

**Version**: 3.0.11 → 3.1.0

## [3.0.11]
### Fixed
- **Active Tab Extension Restoration**: Updated `checkAndRestoreDeactivatedExts()` in `background.js` to evaluate the currently focused active tab instead of background tabs. When an `accounts.google.com` tab is left open in the background, switching over to Google Flow (`labs.google`) now automatically re-enables Proton VPN & CyberGhost VPN immediately.

**Version**: 3.0.10 → 3.0.11

## [3.0.10]
### Feature & Polish
- **Lazy Copy Settings Persistence**: Configured all Lazy Copy preferences (`copyCount`, `copyDirection`, `copySkip`, `copyTrim`, `copyGaps`, `copyIncludeUser`) to auto-save to `chrome.storage.sync` and sync across devices via `settings.json`.
- **Drafts Tab Search Bar**: Added an interactive `#draft-search` input to filter saved conversation drafts dynamically by content or chat name.
- **Scroll Button Tooltips & Setting Hint**: Added tooltip title `Scroll to bottom (Ctrl + Alt + S)` on the Qwen scroll-down button and updated the setting description in the sidepanel.
- **Toast Feedback**: Added sleek floating toast notification feedback (`"Scrolled to bottom"`) when pressing `Ctrl + Alt + S` on Qwen.

**Version**: 3.0.9 → 3.0.10

## [3.0.9]
### Fixed & Improved
- **Default Extension Rules Cleanup**: Removed legacy `https://labs.google/fx/tools/flow` rule from `EXT_DEFAULTS` and `Settings.json`. Set standard default rule to disable Proton VPN & CyberGhost VPN on `https://accounts.google.com/` (matching all `accounts.google.com/*` sublinks). Added automatic startup purge of old `labs.google` extension rules across reloads and updates.

**Version**: 3.0.8 → 3.0.9

## [3.0.8]
### Fixed
- **Blank Chat Settings Sub-Panel**: Removed an erroneous inline `style="display: none;"` override on `#more-chat` in `sidepanel.html` that was preventing the Chat Settings card (Qwen Token Counter, Draft Saver, Scroll To Bottom, Qwen Classic Theme) from rendering when clicking the "Chat" sub-tab.

**Version**: 3.0.7 → 3.0.8

## [3.0.7]
### Feature
- **"Include User's Messages" Option**: Added a toggle switch under Lazy Copy Options (`id="copy-include-user"`) which defaults to OFF (`false`). When toggled ON, Lazy Copy includes your sent messages alongside AI replies; when OFF (default), user messages are completely filtered out.

**Version**: 3.0.6 → 3.0.7

## [3.0.6]
### Fixed & Improved
- **Lazy Copy User Message Exclusion**: Updated `performFooterLazyCopy` and `performLazyCopy` to strictly exclude user message copy buttons (`.qwen-chat-message-user`, `.chat-user-message-container`, `.user-message-footer`). Lazy Copy now exclusively targets Qwen assistant responses (`.qwen-chat-message-assistant`), so selecting a count of 3 copies 3 AI replies and zero user prompts.

**Version**: 3.0.5 → 3.0.6

## [3.0.5]
### Feature & Improved
- **Compact Button Radius**: Reduced scroll-down button diameter to 30px (`font-size: 14px`) and pulled its vertical position further down closer to the send button.
- **`Ctrl + Alt + S` Keyboard Shortcut**: Added global `Ctrl + Alt + S` keyboard shortcut to instantly trigger smooth scroll-to-bottom on Qwen pages.

**Version**: 3.0.4 → 3.0.5

## [3.0.4]
### Improved
- **Lower Vertical Offset**: Adjusted vertical positioning calculation (`sendRect.top - 12`) so the scroll-down button sits lower down, closer to the prompt input box and send button level.

**Version**: 3.0.3 → 3.0.4

## [3.0.3]
### Improved
- **Direct Send Button Alignment**: Dynamically calculates the exact X-center of Qwen's prompt send button (`↑`) via `getBoundingClientRect()`, positioning the scroll-down button in a straight vertical line directly above the send button.

**Version**: 3.0.2 → 3.0.3

## [3.0.2]
### Fixed
- **Scroll Button Visibility & Class Activation**: Fixed a CSS `!important` conflict where base `opacity: 0 !important;` was preventing JavaScript inline opacity changes from taking effect. Introduced `.omniai-visible` CSS rule for clean 70% opacity (30% transparent) rendering when scrolled up.

**Version**: 3.0.1 → 3.0.2

## [3.0.1]
### Improved
- **Right-Side Screen Fixed Positioning & 30% Transparency**: Moved scroll-down button to fixed position on the right side of the screen (`right: 28px; bottom: 85px`). Set normal opacity to 0.7 (30% transparent) when scrolled up, smooth fade to 0% opacity (invisible & unclickable) when at bottom, and full 1.0 opacity on hover.

**Version**: 3.0.0 → 3.0.1

## [3.0.0]
### Feature
- **Automatic Instant Scroll to Bottom on Page Load & Session Change**: Implemented `runInitialAutoScrollCheck()` which automatically triggers a one-time scroll to bottom as soon as Qwen's chat messages render on page refresh or SPA conversation switching. Prevents users from having to manually click the scroll button when opening or refreshing chats.

**Version**: 2.9.9 → 3.0.0

## [2.9.9]
### Fixed & Improved
- **Zero-Height Floating Overlay & Removal of Purple Ring**: Converted `.chat-message-input-fixed-container` positioning to a 0px height absolute overlay (`position: absolute; bottom: 100%; height: 0; overflow: visible`) above the prompt input box, eliminating text clipping and preserving 100% of vertical chat message layout space.
- **Scroll Button Border Removal**: Removed purple borders (`border: none !important; border-color: transparent !important; outline: none !important;`) on `.scroll-down-button` and added a sleek dark backdrop blur (`background: rgba(45, 45, 55, 0.88)` with `backdrop-filter`).

**Version**: 2.9.8 → 2.9.9

## [2.9.8]
### Fixed
- **Qwen Native Scroll Button Click & Container Resolution Fix**: Removed event propagation blocks (`e.stopPropagation()`) that were preventing Qwen's native button listeners from executing. Replaced container detection logic with multi-tiered scrolling (`scrollIntoView` for last message element, `container.scrollTo()`, and `window.scrollTo()`) to guarantee smooth scrolling to bottom regardless of Qwen layout variations.

**Version**: 2.9.7 → 2.9.8

## [2.9.7]
### Fixed & Improved
- **Native Qwen Scroll-Down Button Integration**: Replaced legacy floating bottom-corner scroll button with Qwen's native button DOM structure (`#message-input-container` / `.chat-message-input-fixed-container` and `button.scroll-down-button`).
- **Dynamic Container & Scroll Detection**: Implemented scroll container detection (`getQwenScrollContainer`) that inspects chat message parent chains to accurately trigger smooth scrolling (`scrollToBottomQwen`) and auto-hide/show the scroll button based on current scroll position.

**Version**: 2.9.6 → 2.9.7

## [2.9.6]
### Fixed
- **Pasted Text & Rich Editor Draft Capture**: Created `getElementText()` helper prioritizing `innerText` over `textContent` for rich contenteditable editors (Qwen, Claude, ChatGPT ProseMirror, Gemini). Added explicit `paste` event listeners with multi-stage delayed capture (50ms/200ms/500ms) so that text pasted into prompt textboxes is fully saved in real-time alongside typed text.

**Version**: 2.9.5 → 2.9.6

## [2.9.5]
### Fixed & Improved
- **Universal Project & Chat ID Extraction for Qwen, Claude, ChatGPT, DeepSeek & Gemini**: Replaced hardcoded path regex in `getChatId()` with a universal path segment parser that correctly identifies project session IDs (`/p/<project_id>` on Qwen, `/project/<id>` on Claude, `/g/<id>` on ChatGPT, `/app/<id>` on Gemini, `/a/chat/s/<id>` on DeepSeek).
- **Project Draft Separation**: Project chats now receive unique draft keys (`p_<id>`), preventing project drafts from leaking into other project pages or brand new chat pages.
- **Project Link Binding**: `getDraftUrl()` now builds exact project URLs (`https://chat.qwen.ai/p/<id>` and `https://claude.ai/project/<id>`) and focuses project tabs on click.

**Version**: 2.9.4 → 2.9.5

## [2.9.4]
### Changed
- **More Sub-Navigation Button Rearrangement**: Swapped the positions of **Draft** and **Redirect** in the More tab sub-navigation grid. Row 1 now features `Draft` as the 5th item, and Row 2 features `Redirect` as the 1st item for quicker access to saved drafts.

**Version**: 2.9.3 → 2.9.4

## [2.9.3]
### Fixed & Improved
- **Draft Saver Cross-Page Leak & URL Matching Fix**: Expanded `getChatId()` regex from hex-only (`[a-f0-9-]`) to support all alphanumeric/hyphen/underscore session IDs across ChatGPT, Claude, DeepSeek, Gemini, and Qwen. Prompt submissions now purge both the active `chatId` draft AND lingering `default` drafts so drafts no longer leak onto newly opened chat pages.
- **Draft Limits & Storage Auto-Pruning**: Implemented automatic draft pruning capping stored drafts to a maximum of 30 items. Empty and whitespace-only drafts are automatically purged from `chrome.storage.local`.
- **Draft Link Binding & Direct Tab Insertion**: Enhanced Sidepanel Draft cards with clickable `🔗 Open` buttons (opens or switches directly to the draft's chat URL in browser tabs) and `📥 Insert` buttons (immediately injects draft text into the active browser tab's prompt input box). Added SPA URL path monitoring to re-sync drafts when navigating conversations without full page reloads.

**Version**: 2.9.2 → 2.9.3

## [2.9.2]
### Added
- **Instant VPN Header Switch Button**: Added a dedicated Shield icon (`#header-vpn-toggle-btn`) in the header bar for instant 1-click ON/OFF power toggling of target VPN extensions with zero confirmation dialogs and real-time color status indicators (green = ON, red = OFF).
- **Extension Rules Off/On Master Switch Logic**: Updated Extension Rules master switch in `More > Extensions`. When turned OFF, all VPN extensions are immediately forced ON. When turned ON, Omni-Flash Assistant immediately checks current open tabs and applies rule-based disable/enable logic (e.g. `accounts.google.com`). Extension refresh and reload automatically triggers VPN extension restoration.

**Version**: 2.9.1 → 2.9.2

## [2.9.1]
### Fixed
- **30s VPN Extension Auto-Restore Timer & Active Tab Monitoring**: Fixed issue where extensions deactivated by `disable` rules (such as `accounts.google.com`) remained turned off indefinitely after finishing login. Whenever an extension is deactivated, its ID is tracked in `deactivatedExtIds` storage and a 30-second alarm timer is scheduled. When the timer triggers or tabs update/close, the extension checks all open browser tabs; if no `disable`-rule website is open, only the deactivated extensions are automatically re-enabled.

**Version**: 2.9.0 → 2.9.1

## [2.9.0]
### Added
- **Header Clean All (Dustbin Icon)**: Added a clean trash/dustbin shortcut button in the header bar next to Data Management icon. Clicking it executes a full system clean: wipes all saved conversation Drafts, resets Prompt Queues across all active chats, and clears the Media Library in IndexedDB, with real-time activity logging and success confirmation feedback.

**Version**: 2.8.2 → 2.9.0

## [2.8.2]
### Fixed
- **More Tab 3rd Row Sub-Navigation Layout**: Moved `Claude Counter` button into its own dedicated 3rd row container (`.more-nav-3`) in the More tab sub-navigation bar to prevent text wrapping/spilling inside the 5-column 2nd row grid.

**Version**: 2.8.1 → 2.8.2

## [2.8.1]
### Fixed
- **Real-Time Activity & Event Logging**: Instrumented all user actions (library file uploads, item deletions, library clearing, prompt inclusions, draft attachments, queue execution, setting toggles) and content script operations (media injection, upload wait, error retries, prompt submissions) to log active events into the **Logs** tab in real-time.

**Version**: 2.8.0 → 2.8.1

## [2.8.0]
### Added
- **New Logs Tab & Real-Time Stream**: Added a dedicated **Logs** top tab inspired by TurboFlow, complete with category filter pills (`All`, `Errors`, `Activity`), search bar, auto-scroll toggle, log exporter (copy to clipboard), and clear controls.
- **Relocated Chat Section**: Moved Chat Settings out of the main top navigation into a dedicated sub-panel (`more-chat`) inside the **More** section.

**Version**: 2.7.0 → 2.8.0

## [2.7.0]
### Added
- **Smart Media Upload Completion Wait**: Added `waitForFileUploads()` helper in `content.js` to wait 5 seconds after attaching/pasting files and monitor upload spinners (`.circle-spinner`, `.vision-spinner`, `.spinner_ajPY`) on Qwen, ChatGPT, and Claude before attempting to submit.
- **Upload Error Auto-Retry Loop**: Added automatic error detection for Qwen's `"Oops! There are files still uploading"` toast notice (`.qwen-message-content-text`, `.qwen-design-message-error`). When detected, the extension automatically pauses, waits for upload completion, and re-clicks the send button.

**Version**: 2.6.2 → 2.7.0

## [2.6.2]
### Fixed
- **Modal HTML Placement Fix**: Corrected unclosed `#tab-more` container in `sidepanel.html` which caused all `.modal-overlay` elements (`#modal-library-picker`, `#export-modal`, `#add-ext-modal`) to be nested inside the hidden More tab. Moved all modals to direct top-level children of `<body>`, making the Attach Media popup work instantly across all tabs.

**Version**: 2.6.1 → 2.6.2

## [2.6.1]
### Fixed
- **Instant Media Picker Modal Display**: Updated `openMediaPickerModal()` to open the modal overlay immediately on click with loading feedback before fetching IndexedDB records, eliminating click delays.
- **Click-to-Attach in Library Tab**: Added direct card click handling in the **Library** tab to attach any image or video directly to your current prompt draft and switch tabs automatically.
- **Modal Overlay Priority**: Set `.modal-overlay.open` `z-index: 9999 !important` and `display: flex !important` to ensure modals overlay cleanly above all sidepanel elements.

**Version**: 2.6.0 → 2.6.1

## [2.6.0]
### Added
- **Drag & Drop Media Uploads**: Added direct drag & drop support to the Media Library card and Add Prompt drafting card. Dropping images or videos onto the Library tab uploads them directly into IndexedDB, while dropping onto the Add Prompt card uploads and attaches them immediately.
- **Interactive Drag Overlays**: Added blurred dropzone overlays (`#library-drop-overlay` and `#prompt-drop-overlay`) with animated drop icons and visual cues.

**Version**: 2.5.1 → 2.6.0

## [2.5.1]
### Fixed
- **Media Library & Add Prompt Button UI Layout**: Fixed CSS flexbox width calculation bug where `Upload Media` button text wrapped into 2 lines and `Clear All` button expanded full-width and overflowed card container boundaries. Replaced flexbox container with explicit CSS Grid (`grid-template-columns: 1fr auto`) and `white-space: nowrap`, ensuring clean side-by-side alignment.

**Version**: 2.5.0 → 2.5.1

## [2.5.0]
### Added
- **Local Storage Media Library System**: Integrated IndexedDB storage engine (`OmniFlashLibraryDB`) for locally saving images and videos without quota limits. Added dedicated **Library** tab in sidepanel with upload, management, item deletion, and format/size metadata displays.
- **Queued Message Attachments**: Enabled attaching media items directly to queued prompt messages. Added "Attach Media" button and modal picker to prompt drafting UI.
- **Visible Attachment Filenames & Thumbnail Previews**: Rendered small preview thumbnails with clearly visible filenames (`name.jpg`, `name.png`, `demo.mp4`) underneath queued prompts, preserving spacious queue item layouts.
- **Multi-Tier Automation File Injection**: Updated `content.js` queue runner to convert base64 attachments to JS `File` objects and inject them via file input `change` events, Clipboard `paste` events, and Drag & Drop `drop` events prior to sending.

**Version**: 2.4.5 → 2.5.0

## [2.4.5]
### Fixed
- **Auto-Click Label & Attribute Filtering**: Fixed issue where auto-click clicked the "Subscribe" button instead of "New Project" on Google Flow (`https://labs.google/fx/tools/flow`) due to shared CSS classes (`button.sc-16c4830a-1`). Updated `flowmate-content.js` to strictly filter selector elements by label text (`textContent`), `aria-label`, `title`, and `value`, ensuring exact element matching and fallback label lookup.

**Version**: 2.4.4 → 2.4.5

## [2.4.4]
### Fixed
- **Page Load & Refresh Triggers**: Updated `chrome.tabs.onUpdated` listener to trigger extension rules on `status === 'loading'` (when page reloads/loads), fixing missing triggers when URLs remain unchanged during refresh.
- **Sidepanel Message Routing**: Updated `extUpdated` background handler to scan all active tabs via `scanAndSyncExts()`, resolving empty URL handling from extension sidepanel messages.
- **Google Accounts Stored Rule Auto-Migration**: Added background startup auto-migration so existing user-saved rules targeting `accounts.google.com/v3/signin/accountchooser` automatically convert to `https://accounts.google.com/`, covering all sign-in, OAuth, and account chooser sub-paths.

**Version**: 2.4.3 → 2.4.4

## [2.4.3]
### Fixed
- **Extension Rules Action Inversion**: Fixed critical logic bug in `background.js` where `rule.action === 'disable'` was enabling extensions and `rule.action === 'enable'` was disabling extensions. Corrected toggle button tooltip text in the sidepanel.
- **URL Pattern Matching**: Enhanced Extension Rule matching logic to support wildcard patterns (`*`), root domain wildcards (e.g., `https://accounts.google.com/`), and prefix matching across all Google authentication & sub-path endpoints.
- **Default Google Accounts Rule**: Updated default Extension Rule for `https://accounts.google.com/` to `action: "disable"`.

**Version**: 2.4.2 → 2.4.3

## [2.4.2]
### Changed
- **Header Database Icon & Compact Layout**: Added header database shortcut icon next to version badge for instant access to Data Management, removed 3rd row to create a clean 2-row navigation layout, and retained original Claude Counter toggle.

**Version**: 2.4.0 → 2.4.2

## [2.4.0]
### Added
- **Universal Settings Sync**: Automatically syncs extension settings, rules, and preferences across all Chrome profiles using root `settings.json`. Includes toggle switch in Data Management and File System Access API linking support.
- **Redirect URL Auto-Formatting**: Automatically prepends `https://` to redirect destination URLs missing protocol schemes (e.g. `facebook.com` → `https://facebook.com`), ensuring compatibility with Chrome's Declarative Net Request API.

**Version**: 2.3.4 → 2.4.0

## [2.3.4]
### Fixed
- **Google OAuth Login Loop Fix**: Updated `syncRedirectRules()` in `background.js` to construct exact domain root filters (`||domain/$`) and exclude authentication callback endpoints (`*://*/fx/api/auth/*`, `*://accounts.google.com/*`, etc.) to prevent `declarativeNetRequest` from hijacking Google Flow login callbacks.

**Version**: 2.3.3 → 2.3.4

## [2.3.3]
### Changed
- **Default Pacing Delays**: Updated default Quiet Wait and Send Gap to 1 second / 1 second for faster automation loop execution.

**Version**: 2.3.2 → 2.3.3

## [2.3.2]
### Added
- **Export Settings Expanded**: Added individual export toggles for Saved Drafts, Scroll Zoom, YouTube Shortcuts, Fish Audio Counter, and Claude Counter in the Export Settings Modal. Updated export serialization for all feature keys.

**Version**: 2.3.1 → 2.3.2

## [2.3.1]
### Fixed
- **Install Race Condition**: Fixed dynamic rule collision race condition in `background.js` during initial extension unpacking/installation.
- **Sidepanel Sub-nav Layout**: Added dedicated 3rd row for Data Management button in More tab to prevent text clipping.

**Version**: 2.3.0 → 2.3.1

## [2.3.0]
### Added
- **Claude Counter Integration**: Integrated full Claude Counter functionality directly into `https://claude.ai/*`. Shows ~token count, cache timer, and native session / weekly usage limit bars.
- **Sidepanel Control**: Added a dedicated Claude Counter toggle panel under the More tab in the sidepanel.

**Version**: 2.2.2 → 2.3.0

## [2.2.2]
### Changed
- **Native Scroll Zoom**: Scroll zoom now directly hooks into Chrome's native browser zoom system via `chrome.tabs.setZoom` and `chrome.tabs.getZoom`.
- **HUD Removal**: Removed redundant in-page zoom HUD overlay since Chrome displays its native zoom percentage badge automatically.
- **Higher Default Sensitivity**: Increased default scroll zoom speed from 8% to 15% (0.15) for faster, smoother zooming.

**Version**: 2.2.1 → 2.2.2

## [2.2.1]
### Added
- **Fish Audio**: New panel in More tab row 2 — character counter for selected text on fish.audio. Toggle on/off. Content script runs on `*.fish.audio/*`.

### Changed
- **Nav row 2**: Reordered to Send, Scroll Zoom, YouTube, Fish Audio, Data Management.

**Version**: 2.2.0 → 2.2.1

## [2.2.0]
### Added
- **Zoom HUD**: Real-time zoom percentage badge (top-right) appears while zooming, auto-hides after 1.2s.
- **Scroll Zoom**: New panel in More tab — hold right mouse button + scroll wheel to zoom any page (20%–500%). Toggle on/off from sidepanel. Includes zoom speed slider (default: 0.08 step).

### Fixed
- **Context menu after zoom**: Now suppressed for 600ms after zooming — no more unwanted right-click menu appearing after zoom gesture.

**Version**: 2.1.1 → 2.2.0

## [2.1.1]
### Added
- **Zoom HUD**: Real-time zoom percentage badge (top-right) appears while zooming, auto-hides after 1.2s.

**Version**: 2.1.0 → 2.1.1

## [2.1.0]
### Added
- **Scroll Zoom**: New panel in More tab — hold right mouse button + scroll wheel to zoom any page (20%–500%). Toggle on/off from sidepanel. Includes zoom speed slider (default: 0.08 step).

**Version**: 2.0.9 → 2.1.0

## [2.0.9]
### Added
- **Scroll Zoom**: New panel in More tab — hold right mouse button + scroll wheel to zoom any page (20%–500%). Toggle on/off from sidepanel.

## [2.0.8]
### Fixed
- **Ctrl+Enter sending on DeepSeek**: Added a dedicated Ctrl+Enter handler that finds and clicks the send button (`div.ds-button--primary[role="button"]`) on all supported sites.

**Version**: 2.0.7 → 2.0.8

## [2.0.7]
### Fixed
- **Auto-click**: Now skips disabled/aria-disabled/aria-hidden elements. Uses `querySelectorAll` + `isClickable` check instead of `querySelector` — prevents clicking the hidden duplicate "Stay in Group" button on Facebook popup.

**Version**: 2.0.6 → 2.0.7

## [2.0.6]
### Added
- **Messenger auto-click defaults**: "See Conversation" and "Stay in Group" auto-click rules now ship built-in for fresh installs (also auto-added on update for existing users).

**Version**: 2.0.5 → 2.0.6

## [2.0.5]
### Added
- **Messenger & Facebook Messages auto-click**: `flowmate-content.js` now runs on `facebook.com/messages/*` and `messenger.com/*`. Clicks both `<button>` and `<div role="button">` elements.

### Changed
- **Auto-click generalized**: `flowmate-content.js` now uses the `selector` field from rules (via `querySelector`), falls back to label matching on `<button>` / `<div role="button">` elements. Also respects `urlPattern` to filter by page.
- **Host permissions**: Added `facebook.com` to manifest.

**Version**: 2.0.4 → 2.0.5

## [2.0.4]
### Fixed
- **Scroll To Bottom button**: Icon color changed to white (was invisible dark-on-dark). Scroll target now finds Qwen's actual scrollable container instead of using `window.scrollTo`.

**Version**: 2.0.3 → 2.0.4

## [2.0.3]
### Changed
- **More nav reorder**: Row 1 is now Auto Click, Extensions, Lazy Copy, Redirect, Draft (Auto Click opens by default).
- **Clean Queue button**: Appears below Import in Auto Queue tab when items exist — white text, red border.

**Version**: 2.0.2 → 2.0.3

## [2.0.2]
### Added
- **Apply Redirects button**: Manual sync button below Undo/Redo forces immediate DNR rule sync. Shows "✓ Applied!" feedback on success.

### Changed
- **Send Behavior**: Both toggles (Ctrl+Enter to Send, Enter adds line gap) now default to ON for new installs.

**Version**: 2.0.1 → 2.0.2

## [2.0.1]
### Fixed
- **Redirect URL filter**: Full URLs (e.g. `https://www.messenger.com/`) now use `^` terminator instead of trailing `|` anchor — matches both with and without trailing slash, and prevents subdomain hijacking. Domain-only sources (`messenger.com`) unchanged.
- **Redirect error logging**: `syncRedirectRules` now logs success/failure to the Activity Log.
- **Host permissions**: Added `messenger.com` and `fb.com` to manifest for DNR redirect compatibility.

**Version**: 2.0.0 → 2.0.1

## [2.0.0]
### Added
- **Draft panel**: New "Draft" button in the first More nav row. Lists all saved drafts from every site/chat in one-line truncated boxes. Click to expand, copy button to copy full draft, cross to delete. "Clear All Drafts" button below the list.
- **YouTube toggle**: On/off switch beside "YouTube Shortcuts" title (default ON). Dispatches `updateYtToggle` message to YouTube tabs in real time.
- **Persistent textarea watcher**: MutationObserver re-attaches draft saver when SPA navigation recreates the textarea (fixes Gemini/DeepSeek draft loss on chat switch).

### Changed
- **Data Management moved**: "Data Management" button moved from first nav row to second row (alongside Send, YouTube). "Draft" button takes its place in row 1.
- **YouTube shortcuts simplified**: W/S dispatches native ArrowUp/Down (volume), A/Q dispatches ArrowLeft (seek back), D/E dispatches ArrowRight (seek forward). No custom overlays or animations — YouTube's own UI handles feedback.
- **YouTube settings removed**: Seek/Volume toggles and amount configs stripped from sidepanel and storage. Panel now shows a simple key reference card.
- **Cleanup**: Removed all YouTube overlay CSS, inline styles, and storage defaults from sidepanel.

### Fixed
- **Redirect URL filter**: Full URLs (e.g. `https://www.messenger.com/`) now use `^` terminator instead of trailing `|` anchor — matches both with and without trailing slash, and prevents subdomain hijacking. Domain-only sources (`messenger.com`) unchanged.
- **Redirect error logging**: `syncRedirectRules` now logs success/failure to the Activity Log.
- **Host permissions**: Added `messenger.com` and `fb.com` to manifest for DNR redirect compatibility.
- **Gemini draft saver**: `findTextarea` now handles shadow DOM elements (Angular's `rich-textarea`) — was silently filtered out by `offsetParent === null` check.
- **DeepSeek draft saver**: `getChatId` regex now matches DeepSeek's `/a/chat/s/{id}` URL format — each continued chat gets its own draft key instead of all sharing the `default` key.
- **Ctrl+Enter handler**: Extracted to `initDOM` and registered once — no longer duplicates itself on textarea re-init.
- **Version**: 1.9.0 → 2.0.0

## [1.9.0]
### Added
- **Ctrl+Enter to Send (all sites)**: Rewrites Enter to insert paragraph break on Claude, DeepSeek, ChatGPT, Qwen, and Gemini. Two synced toggles in Send panel.
- **YouTube QWES Shortcuts**: New YouTube panel with Seek/Volume toggles and configurable amounts. Q=back, E=forward, W=vol up, S=vol down. Visual seek feedback (white text, grey shadow) and volume overlay.
- **Second More Nav Row**: Grid-based row with 5 columns. Send button sits below Lazy Copy, matching top row styling.

### Changed
- **Auto-Click Master**: Now saves per-rule enabled states on toggle-off and restores them on toggle-on.
- **Send panel**: Renamed from "Claude" to "Send" with two toggles (Ctrl+Enter to Send + Enter adds line gap).
- **Nav row 2 styling**: Same font/padding as row 1. 5-column grid layout with Send in column 1.
- **Version**: 1.8.0 → 1.9.0

### Fixed
- **Auto-Click Master visual**: No longer just saves a flag — actually toggles all rule switches on/off.
- **Leftover HTML**: Removed stale `setting-claude-enter` toggle that appeared across all panels.
- **Claude Enter interception**: Extended capture-phase handler to all sites (was Claude-only).

## [1.8.0]
### Added
- **Gemini + ChatGPT Draft Saver**: Draft saver now works on `gemini.google.com` and `chatgpt.com`. Added `watchForTextarea()` retry for late-rendered inputs.
- **ChatGPT content script**: Added `*://chatgpt.com/*` to manifest with ProseMirror textarea selector.
- **Extensions Add Popup**: Each ext rule card has a [+Add] button opening a searchable modal to pick extensions for that specific rule.
- **Second More Nav Row**: New row below the 5 main category buttons for site-specific settings. First entry: **Claude** panel.
- **Ctrl+Enter to Send (all sites)**: Rewrites Enter to insert paragraph break on all sites. Two toggles in Send panel: "Ctrl+Enter to Send" + "Enter adds line gap" — synced together.

### Changed
- **Clipboard Interceptor**: Moved from inline script to `interceptor.js` file injected via `src=` to comply with CSP.
- **Installed Extensions Helper**: Removed "+Add" buttons — now purely informational. Adding is done per-rule via the [+Add] popup.
- **Export/Import**: Added `claudeEnterDisable` to chat settings export; wipe drafts now also cleans `geminiDraft_*` and `chatgptDraft_*` keys.
- **Export icon**: Rotated 180° (arrow pointing up = sending out).
- **Chat settings**: Token Counter default OFF; Classic Theme moved last, grouped with Color Conversion Rules.
- **Version**: 1.7.0 → 1.8.0

### Fixed
- **CSP violation**: Inline script injection blocked on Qwen. Now loads `interceptor.js` via `chrome.runtime.getURL()` — allowed by CSP.
- **Gemini draft saver timeout**: Angular app renders textarea late; `watchForTextarea()` retries for 15s.
- **Ext action dropdown**: Replaced with green/grey toggle button for clearer enable/disable state.

## [1.7.0]
### Added
- **Extensions Panel**: Replaced VPN Manager with per-URL extension rules. Each rule has URL, action (enable/disable), and inline extension checkboxes.
- **Installed Extensions Helper**: "+ Add" button now adds extension to all rules instead of a flat list.

### Changed
- **VPN Manager → Extensions**: Storage keys `vpnEnabled`/`vpnIds` replaced with `extEnabled`/`extRules`. Old format auto-migrated on update.
- **Sidepanel JS**: Full refactor — `renderVpns` → `renderExtRules`, `persistVpns` → `persistExtRules`, new event handlers for ext rule input/action/check changes.
- **Version**: 1.6.0 → 1.7.0

### Fixed
- **Helper button**: Previously only added to a flat ID list; now adds the extension to all existing rule `extensionIds` arrays.

## [1.6.0]
### Added
- **FlowMate Merge**: All features from the FlowMate extension are now integrated into OmniAI Assistant:
  - **Redirect**: Manage URL redirect rules via declarativeNetRequest (e.g., labs.google → labs.google/fx/tools/flow)
  - **Auto Click**: Automatically click buttons on Google Flow pages by selector or label
  - **VPN Manager**: Auto-enable/disable VPN extensions when navigating to/from Google Flow
  - **Installed Extensions Helper**: Browse and add installed extensions to the managed VPN list
  - **Activity Logs**: View recent VPN actions with copy and clear controls
- **More Tab**: New tab with 5 category buttons that stay visible at all times: **Lazy Copy**, **Auto Click**, **VPN**, **Redirect**, **Data Management** — category switching uses smooth fade animation
- **Chat Tab**: New tab containing Qwen/chat settings (Token Counter, Draft Saver, Classic Theme, Scroll To Bottom, Color Rules)
- **Export/Import All Settings**: New Data Management section with Export All Settings and Import All Settings — exports/imports everything (queues, redirect rules, auto-click rules, VPN config, chat settings, pacing, colors) as a single JSON file
- **Muted Danger Buttons**: Clear data buttons are now less intense red (`btn-muted-danger` class)
- **Content Script for labs.google**: New `flowmate-content.js` handles button auto-clicking on Google Flow pages
- **Permissions Expanded**: Added `declarativeNetRequest`, `management`, `tabs` permissions; added `https://labs.google/*` and `https://accounts.google.com/*` host permissions

### Changed
- **Tab layout**: Auto Queue | Chat | More (was Auto Queue | LazyCopy | Settings)
- **LazyCopy moved**: Now lives inside More tab → Lazy Copy category
- **General Settings moved**: Now lives in the Chat tab
- **More button order**: Lazy Copy, Auto Click, VPN, Redirect, Data Management
- **Background Service Worker**: Merged FlowMate's redirect sync (declarativeNetRequest), VPN management, logging, and storage change listeners
- **Sidepanel JS**: Full merge of FlowMate's rule card CRUD (redirect, auto-click, VPN) into OmniAI's existing sidepanel
- **Version**: 1.5.0 → 1.6.0

### Fixed
- **Redirect sync error**: `syncRedirectRules()` now combines remove+add into a single atomic `updateDynamicRules()` call, preventing "Rule with id 1 does not have a unique ID" race condition
- **FlowMate is deprecated**: The separate `flow-mate` extension should be disabled/uninstalled — all its features live here now
