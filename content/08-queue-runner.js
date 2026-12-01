// OmniAI Assistant - Auto-send and main queue loop (split from content.js v4.20.5; loads as content/08-queue-runner.js).
'use strict';
  // ===== QWEN AUTO-SEND SYSTEM =====
  let autoSendWaiting = false;
  let autoSendPending = false;

  function runAutoSendCheck() {
    if (!autoSendEnabled) return;
    
    const btn = findSendButton();
    const ta = findTextarea();
    if (!btn) return;
    
    const currentlyDisabled = isButtonDisabled(btn, ta);
    
    if (currentlyDisabled) {
      autoSendWaiting = true;
    }
    if (!currentlyDisabled && (autoSendWaiting || autoSendPending)) {
      autoSendWaiting = false;
      autoSendPending = false;
      console.log("OmniAI Assistant: Auto-Send triggered!");
      workerTimeout(300).then(() => {
        const activeBtn = findSendButton();
        const activeTa = findTextarea();
        if (activeBtn && !isButtonDisabled(activeBtn, activeTa)) {
          handleSendAction('auto_send');
          triggerClick(activeBtn);
          // Turn off after 1 send
          autoSendEnabled = false;
          const key = `autoSend_${tabId}`;
          chrome.storage.local.set({ [key]: false });
          syncKeepAliveState();
        }
      });
    }
  }

  // ===== MAIN AUTOMATION LOOP =====
  async function runAutomationLoop() {
    console.log("OmniAI Assistant: Automation loop started.");
    let wasGenerating = false;

    while(running) {
      try {
        if (cursor >= queue.length) {
          console.log("OmniAI Assistant: Queue finished.");
          running = false;
          break;
        }

        const ta = findTextarea();
        console.log(`[OmniAI Loop Tick] textarea found: ${!!ta}`);

        if (!ta) {
          console.log("OmniAI Assistant: Input element missing. Retrying...");
          await workerTimeout(1000);
          continue;
        }

        // Get the current queue prompt item
        const rawItem = queue[cursor];
        let promptText = "";
        let attachments = [];

        if (typeof rawItem === 'string') {
          promptText = rawItem;
        } else if (rawItem && typeof rawItem === 'object') {
          promptText = rawItem.text || "";
          attachments = rawItem.attachments || [];
        }

        // Check if user is typing custom text (do NOT pause if text matches the current prompt being injected)
        const isInputOrTextarea = ta.tagName === "TEXTAREA" || ta.tagName === "INPUT";
        const currentText = (isInputOrTextarea ? (ta.value || "") : (ta.textContent || ta.innerText || "")).trim();
        
        if (currentText.length > 0 && currentText !== promptText.trim()) {
          console.log("OmniAI Assistant: User typing custom text, pausing automation...");
          await workerTimeout(1500);
          continue;
        }

        // Check if AI is currently generating / responding
        const existingBtn = findSendButton();
        if (isAIGenerating(existingBtn, ta)) {
          wasGenerating = true;
          console.log(`[OmniAI Loop Tick] AI is generating, waiting...`);
          await workerTimeout(800);
          continue;
        }
        if (wasGenerating && quietTimeSec > 0) {
          wasGenerating = false;
          console.log(`OmniAI Assistant: Generation finished. Quiet-time ${quietTimeSec}s before next prompt...`);
          await workerTimeout(quietTimeSec * 1000);
          continue;
        }
        wasGenerating = false;

        // Stamp every error bubble already on screen as "old". Qwen cannot produce an
        // error for a message it has not received yet, so anything that appears from
        // here on belongs to the prompt we are about to send.
        if (isOnQwen) markQwenAlertsSeen();

        console.log(`OmniAI Assistant: Sending prompt [${cursor + 1}/${queue.length}]: "${promptText}" (${attachments.length} attachments)`);
        
        // Handle media attachments if present
        let files = [];
        if (attachments.length > 0) {
          files = attachments.map(att => dataURLtoFile(att.data, att.name, att.type)).filter(Boolean);
          if (files.length > 0) {
            await attachFilesToPage(files, ta);
            await waitForFileUploads(60000, files.length, ta, files);
          }
        }

        // Inject prompt text if not already present
        if (promptText && currentText !== promptText.trim()) {
          setNativeValue(ta, promptText);
          await workerTimeout(300);
        }

        // Click send button with auto-retry
        let maxSendRetries = 10;
        let cleared = false;

        for (let retry = 0; retry < maxSendRetries; retry++) {
          console.log(`[OmniAI Loop Tick] Attempting send (try ${retry + 1}/${maxSendRetries})...`);
          
          const btnToSend = findSendButton();
          if (btnToSend) {
            try {
              btnToSend.removeAttribute('disabled');
              btnToSend.disabled = false;
              btnToSend.classList.remove('disabled');
              btnToSend.setAttribute('aria-disabled', 'false');
              
              const innerBtn = btnToSend.querySelector('button');
              if (innerBtn) {
                innerBtn.removeAttribute('disabled');
                innerBtn.disabled = false;
                innerBtn.classList.remove('disabled');
                innerBtn.setAttribute('aria-disabled', 'false');
              }
            } catch(e) {}

            triggerClick(btnToSend);
          }

          // Trigger Enter on textarea as reliable primary/fallback
          triggerEnter(ta);

          // Headless form submit trigger if form element exists
          try {
            const form = ta.form || ta.closest('form');
            if (form && typeof form.requestSubmit === 'function') {
              form.requestSubmit();
            }
          } catch(e) {}

          // Pause to let page evaluate send & upload status
          await workerTimeout(1200);

          // Check if Qwen showed "files still uploading" notice
          let hasUploadError = false;
          if (isOnQwen) {
            const errorToast = document.querySelector('.qwen-message-content-text, .qwen-design-message-error, .ant-message-notice-error');
            if (errorToast && errorToast.innerText.toLowerCase().includes('files still uploading')) {
              hasUploadError = true;
            }
          }

          if (hasUploadError) {
            console.warn("OmniAI Assistant: Qwen reported 'files still uploading'. Waiting for upload completion before retrying send...");
            try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'error', msg: 'Qwen reported "files still uploading". Retrying send...' }); } catch(e) {}
            await waitForFileUploads(30000, files.length, ta, files);
            continue; // Loop back and click send again
          }

          // Check if input cleared
          const textAfterSend = (isInputOrTextarea ? (ta.value || "") : (ta.textContent || ta.innerText || "")).trim();
          if (textAfterSend.length === 0) {
            cleared = true;
            break;
          }
        }

        if (cleared) {
          // Save progress
          try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Successfully sent prompt #${cursor + 1} to AI.` }); } catch(e) {}

          // The send went out — but did Qwen actually answer it? Watch the whole reply
          // window. If Qwen paints an error bubble instead of a reply, the same prompt
          // is re-sent after a cooldown and the cursor stays put, so nothing is lost.
          if (isOnQwen) {
            const mayProceed = await watchQwenReplyWindow(ta, promptText, attachments);
            if (!mayProceed) break; // user stopped the queue
          }

          cursor += 1;
          const loopChatId = getChatId();
          const toSave = { [`queueCursor_${loopChatId}`]: cursor };
          if (tabId) {
            toSave[`queueCursor_${tabId}`] = cursor;
          }
          await chrome.storage.local.set(toSave);
          
          // Gap wait delay
          const gapMs = gapTimeSec * 1000;
          await workerTimeout(gapMs);
        } else {
          console.warn("OmniAI Assistant: Send failed to clear input, retrying...");
          await workerTimeout(2000);
        }

      } catch(err) {
        console.error("OmniAI Assistant Loop Error:", err);
        await workerTimeout(2000);
      }
    }

    console.log("OmniAI Assistant: Automation loop stopped.");
    // Clear loop status
    running = false;
    syncKeepAliveState();
  }

