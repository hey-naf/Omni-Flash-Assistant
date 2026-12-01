// OmniAI Assistant - Qwen error bubbles, resend, reply watcher (split from content.js v4.20.5; loads as content/07-qwen-errors.js).
'use strict';
  // ===== QWEN ERROR BUBBLES ("high demand", "content security warning", ...) =====
  //
  // Qwen does not always answer with a reply. Sometimes it paints a red bubble
  // instead of a message:
  //
  //   <div class="qwen-messsage-status qwen-alert">
  //     <div class="qwen-messsage-status-icon qwen-alert-icon">...</div>
  //     <div class="qwen-messsage-status-content qwen-alert-content">
  //       <div class="qwen-messsage-status-description qwen-alert-description">
  //         <div><div>Oops! There was an issue connecting to Qwen3.8-Max.</div>
  //              <div>... second line ...</div></div>
  //       </div>
  //     </div>
  //   </div>
  //
  // Two shapes were captured from Naf's live page:
  //   High demand      -> "The service is currently experiencing high demand. Please
  //                       try again later."   (this one also shows a Regenerate button)
  //   Content security -> "Content security warning: output text data may contain
  //                       inappropriate content!"   (NO Regenerate button at all)
  //
  // When that bubble appears the prompt was never answered, so the queue must NOT
  // move on. The previous code checked for an error only ~2s after the send — far
  // too early, Qwen has not failed yet at that point — so the error was always
  // missed and the prompt was silently lost. Detection now runs across the whole
  // reply window instead; see watchQwenReplyWindow().
  const QWEN_SEEN_ATTR = 'data-omniai-alert-seen';

  const QWEN_ERROR_PATTERNS = [
    { kind: 'high_demand',      label: 'High demand',              match: 'experiencing high demand' },
    { kind: 'content_security', label: 'Content security warning', match: 'content security warning' },
    { kind: 'connection',       label: 'Connection issue',         match: 'there was an issue connecting to' },
    { kind: 'empty_content',    label: 'Empty content',            match: 'the current content is empty' },
    { kind: 'regenerate',       label: 'Regenerate requested',     match: 'please regenerate' },
    { kind: 'try_again',        label: 'Try again later',          match: 'please try again later' }
  ];

  // Anything already on screen is old news. Called immediately BEFORE each send, so
  // any bubble that shows up afterwards must belong to the prompt we just fired.
  function markQwenAlertsSeen() {
    if (!isOnQwen) return;
    try {
      document.querySelectorAll('.qwen-alert, .qwen-messsage-status').forEach(el => {
        try { el.setAttribute(QWEN_SEEN_ATTR, '1'); } catch(e) {}
      });
    } catch(e) {}
  }

  // Only the outer bubble carries the exact class token "qwen-alert"; the inner
  // nodes are qwen-alert-icon / -content / -description, so CSS class matching
  // cannot accidentally land on those.
  function findUnseenQwenError() {
    if (!isOnQwen) return null;

    let nodes;
    try { nodes = document.querySelectorAll('.qwen-alert, .qwen-messsage-status'); }
    catch(e) { return null; }

    for (const el of nodes) {
      if (el.hasAttribute(QWEN_SEEN_ATTR)) continue;
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const lower = txt.toLowerCase();
      const hit = QWEN_ERROR_PATTERNS.find(p => lower.includes(p.match));
      if (!hit) continue;
      return { node: el, kind: hit.kind, label: hit.label, text: txt.slice(0, 200) };
    }
    return null;
  }

  function logOmni(level, msg) {
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level, msg }); } catch(e) {}
  }

  // ===== RE-SEND THE SAME PROMPT AFTER A QWEN ERROR =====
  // Deliberately mirrors the click + Enter + submit burst of the normal send path
  // rather than sharing it — the normal path is proven, and this one has to work on
  // a page that just re-rendered its composer to paint an error.
  async function resendAfterQwenError(ta, promptText, attachments, err, attempt) {
    const cooldownMs = Math.max(1, qwenErrorCooldownSec) * 1000;

    console.warn(`OmniAI Assistant: Qwen error [${err.label}] — "${err.text}". Cooling down ${qwenErrorCooldownSec}s, then re-sending (attempt ${attempt}/${qwenErrorMaxRetries}).`);
    logOmni('error', `Qwen error: ${err.label}. Waiting ${qwenErrorCooldownSec}s, then re-sending prompt #${cursor + 1} (attempt ${attempt}/${qwenErrorMaxRetries}).`);

    const cdStart = Date.now();
    while (running && Date.now() - cdStart < cooldownMs) {
      await workerTimeout(Math.min(1000, Math.max(50, cooldownMs - (Date.now() - cdStart))));
    }
    if (!running) return false;

    // Qwen re-renders its composer footer when it paints an error, so re-find it.
    const liveTa = findTextarea() || ta;
    if (!liveTa) {
      console.warn("OmniAI Assistant: Composer not found for re-send.");
      logOmni('error', 'Could not find Qwen\'s input box to re-send the prompt.');
      return false;
    }

    // Never stomp on something the user is typing. Give them up to a minute to
    // finish or clear it; if the box is still occupied, skip rather than overwrite.
    const composerText = () => ((liveTa.tagName === 'TEXTAREA' || liveTa.tagName === 'INPUT')
      ? (liveTa.value || '')
      : (liveTa.textContent || liveTa.innerText || '')).trim();

    const draftDeadline = Date.now() + 60000;
    while (running && composerText() && composerText() !== promptText.trim() && Date.now() < draftDeadline) {
      await workerTimeout(1500);
    }
    if (!running) return false;
    if (composerText() && composerText() !== promptText.trim()) {
      console.warn("OmniAI Assistant: Composer still holds your own text — skipping the re-send.");
      logOmni('error', `Composer is holding your own text, so prompt #${cursor + 1} was not re-sent.`);
      return false;
    }

    // The failed send discarded the attachments — put them back before the text.
    if (attachments && attachments.length > 0) {
      const files = attachments.map(att => dataURLtoFile(att.data, att.name, att.type)).filter(Boolean);
      if (files.length > 0) {
        await attachFilesToPage(files, liveTa);
        await waitForFileUploads(60000, files.length, liveTa, files);
      }
    }

    setNativeValue(liveTa, promptText);
    await workerTimeout(300);

    let cleared = false;
    for (let retry = 0; retry < 10 && running; retry++) {
      const btn = findSendButton();
      if (btn) {
        try {
          btn.removeAttribute('disabled');
          btn.disabled = false;
          btn.classList.remove('disabled');
          btn.setAttribute('aria-disabled', 'false');

          const innerBtn = btn.querySelector('button');
          if (innerBtn) {
            innerBtn.removeAttribute('disabled');
            innerBtn.disabled = false;
            innerBtn.classList.remove('disabled');
            innerBtn.setAttribute('aria-disabled', 'false');
          }
        } catch(e) {}
        triggerClick(btn);
      }

      triggerEnter(liveTa);

      try {
        const form = liveTa.form || liveTa.closest('form');
        if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
      } catch(e) {}

      await workerTimeout(1200);

      const now = (liveTa.tagName === 'TEXTAREA' || liveTa.tagName === 'INPUT')
        ? (liveTa.value || '')
        : (liveTa.textContent || liveTa.innerText || '');
      if (!now.trim()) { cleared = true; break; }
    }

    if (cleared) {
      console.log("OmniAI Assistant: Re-sent the failed prompt.");
      logOmni('activity', `Re-sent prompt #${cursor + 1} after the Qwen error.`);
      return true;
    }

    console.warn("OmniAI Assistant: Re-send failed to clear the input.");
    logOmni('error', `Re-send of prompt #${cursor + 1} did not go through.`);
    return false;
  }

  // ===== WATCH THE REPLY WINDOW AFTER A SEND (Qwen only) =====
  // Returns true when the queue may move on, false when the user stopped it.
  //
  // The rule this enforces: a send is not a delivery. Until Qwen either streams a
  // real reply or paints an error bubble, this prompt is still in flight — so the
  // cursor must not advance.
  async function watchQwenReplyWindow(ta, promptText, attachments) {
    const windowStart = Date.now();
    const hardCapMs   = 15 * 60 * 1000;  // one prompt may never stall the queue longer than this
    const noStartMs   = 150 * 1000;      // neither a reply nor an error appeared -> move on

    let attempts      = 0;
    let sawGenerating = false;
    let sentAt        = Date.now();

    while (running) {
      // 1. Did Qwen answer with an error bubble instead of a reply?
      const err = findUnseenQwenError();
      if (err) {
        // Deal with this bubble once. Without the stamp the next tick would find the
        // same one again and burn the retry budget on a single error. A failed
        // re-send paints its own NEW bubble, so real repeats are still caught.
        try { err.node.setAttribute(QWEN_SEEN_ATTR, '1'); } catch(e) {}

        if (attempts >= qwenErrorMaxRetries) {
          consecutiveQwenFailures++;
          console.warn(`OmniAI Assistant: Prompt #${cursor + 1} still failing after ${attempts} re-sends — skipping it.`);
          logOmni('error', `Gave up on prompt #${cursor + 1} after ${attempts} re-sends. Skipping it.`);

          // Circuit breaker: three prompts in a row failing means Qwen itself is
          // down, not that one prompt is unlucky. Stop rather than chew the queue.
          if (consecutiveQwenFailures >= 3) {
            console.warn("OmniAI Assistant: 3 prompts in a row failed on Qwen. Stopping the queue.");
            logOmni('error', '3 prompts in a row failed on Qwen. Queue stopped — resume when Qwen is healthy.');
            running = false;
            syncKeepAliveState();
            return false;
          }
          return true;
        }

        attempts++;
        const ok = await resendAfterQwenError(ta, promptText, attachments, err, attempts);
        if (!ok) {
          // A failed re-send is a failure. A Stop in the middle of one is not — do
          // not let the user's Stop count towards the circuit breaker.
          if (!running) return false;
          consecutiveQwenFailures++;
          return true;
        }
        sentAt = Date.now();
        sawGenerating = false;
        continue;
      }

      // 2. Still generating — keep waiting.
      if (isAIGenerating(findSendButton(), ta)) {
        sawGenerating = true;
        await workerTimeout(700);
        continue;
      }

      // 3. Generation just ended. Settle briefly first: Qwen sometimes paints the
      //    error bubble a moment AFTER the stream stops, which is exactly what the
      //    old fixed 2s-after-send check kept missing.
      if (sawGenerating) {
        await workerTimeout(2500);
        if (findUnseenQwenError()) continue; // loop back, branch 1 handles it
        consecutiveQwenFailures = 0;         // a real reply landed

        // The watcher now consumes the whole reply window, which is where the main
        // loop used to apply the Quiet Wait. Apply it here instead, or the setting
        // would silently stop working on Qwen.
        if (quietTimeSec > 0) {
          console.log(`OmniAI Assistant: Reply finished. Quiet-time ${quietTimeSec}s before next prompt...`);
          await workerTimeout(quietTimeSec * 1000);
        }
        return true;
      }

      // 4. Nothing yet — no reply and no error. Wait, but NEVER re-send from here:
      //    a blind re-send would duplicate a message Qwen may already be working on.
      if (Date.now() - sentAt > noStartMs || Date.now() - windowStart > hardCapMs) {
        console.warn("OmniAI Assistant: No reply and no error from Qwen — moving on.");
        logOmni('error', `No reply from Qwen for prompt #${cursor + 1} (no error shown either). Moving on.`);
        return true;
      }

      await workerTimeout(700);
    }

    return false; // user pressed Stop
  }

