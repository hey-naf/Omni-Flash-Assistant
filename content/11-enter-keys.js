// OmniAI Assistant - Enter / Ctrl+Enter key handling (split from content.js v4.20.5; loads as content/11-enter-keys.js).
'use strict';
function registerEnterKeyHandlers() {
      if (!ctrlEnterRegistered) {
        ctrlEnterRegistered = true;
        document.addEventListener('keydown', (e) => {
          if (e.isTrusted === false) return;
          if (!claudeEnterDisable) return;
          if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey) return;
          // 4.23.2: resolve from the event target. `findTextarea()` returns the
          // first visible match, and a long chat can hold four of them.
          const ta = composerFor(e.target);
          if (!ta) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          // v4.20.3 used execCommand('insertLineBreak') first. It reports
          // success but drops a raw "\n" text node that ProseMirror parses
          // as a plain space, so Enter looked like a spacebar. Native
          // Shift+Enter is proven to make a real break (see backend-api
          // payloads with "im good\nwhat about you?"), so replay the
          // keystroke as a synthetic Shift+Enter FIRST and only fall back
          // to insertText if no break appeared.
          const target = e.target;
          const snapEditor = ta;
          const snapBefore = (() => {
            try {
              return snapEditor.querySelectorAll('p, br').length + '|' + (snapEditor.innerText || '').length;
            } catch (err) { return ''; }
          })();
          try {
            const synth = new KeyboardEvent('keydown', {
              key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
              shiftKey: true, bubbles: true, cancelable: true
            });
            target.dispatchEvent(synth);
          } catch (err) {}
          setTimeout(() => {
            try {
              const after = snapEditor.querySelectorAll('p, br').length + '|' + (snapEditor.innerText || '').length;
              if (after !== snapBefore) return; // break landed, done
              // Synthetic was ignored: insert a newline through the input
              // pipeline. ProseMirror splits the block on "\n", giving a
              // real visible line gap (same as pasting multi-line text).
              try {
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0 && snapEditor.contains(sel.anchorNode)) {
                  document.execCommand('insertText', false, '\n');
                } else {
                  snapEditor.focus();
                  document.execCommand('insertText', false, '\n');
                }
              } catch (err2) {}
            } catch (err) {}
          }, 100);
        }, { capture: true });
        document.addEventListener('keydown', (e) => {
          if (e.isTrusted === false) return;
          if (!claudeEnterDisable) return;
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          // 4.23.2: the composer must be the one holding the caret, and the
          // send control must be found BEFORE the key is swallowed. The old
          // order ran preventDefault() first and only then looked for a
          // control, so any chat where both lookups missed ate the keystroke
          // and sent nothing, with no error and no log line.
          const ta = composerFor(e.target);
          if (!ta) return;

          // 4.21.7: the old line was
          //   document.querySelector(SELECTORS[siteType]?.sendButton || '') || findSendButton()
          // On chatgpt.com that returned a hidden, disabled legacy
          // `button[aria-label="Send"]`, and the `||` meant the
          // visibility-filtered finder never ran. resolveSendButton() only
          // ever returns something that is visible, sized and enabled.
          const sendBtn = resolveSendButton(ta);
          let form = null;
          try { form = ta.closest ? ta.closest('form') : null; } catch (err) { form = null; }
          const canSubmit = !!(sendBtn || (form && typeof form.requestSubmit === 'function'));
          if (!canSubmit) {
            // Nothing to press. Leave the keystroke alone rather than eating
            // it, and say so out loud.
            console.warn('OmniAI: Ctrl+Enter found no usable send control here, key left alone');
            return;
          }

          e.preventDefault();
          e.stopImmediatePropagation();
          handleSendAction('claudeEnterDisable_ctrl_enter');
          // Mark our own click so the send-button click listeners in
          // 02-draft-saver.js and 15-token-analytics.js skip it. Without
          // this, one Ctrl+Enter is counted three times (two keydowns plus
          // this click) and token usage is recorded twice.
          try { suppressSendButtonClickUntil = Date.now() + 1500; } catch (err) {}
          if (sendBtn) {
            sendBtn.click();
          } else {
            // No pressable control: use the composer's own submit path, which
            // is exactly what a real click on the send button does.
            try { form.requestSubmit(); } catch (err) {}
          }
        }, { capture: true });
      }
}
