// OmniAI Assistant - Media attachment injection (split from content.js v4.20.5; loads as content/06-media-attach.js).
'use strict';
  // ===== MEDIA ATTACHMENT INJECTION HELPERS =====
  function dataURLtoFile(dataUrl, filename, mimeType) {
    if (!dataUrl) return null;
    try {
      const arr = dataUrl.split(',');
      const mimeMatch = arr[0].match(/:(.*?);/);
      let mime = mimeType || (mimeMatch ? mimeMatch[1] : 'application/octet-stream');
      if (filename && filename.toLowerCase().endsWith('.md') && (mime === 'application/octet-stream' || !mime)) {
        mime = 'text/markdown';
      }
      const bstr = atob(arr[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      return new File([u8arr], filename || 'attachment', { type: mime });
    } catch (e) {
      console.error("OmniAI Assistant: Failed to convert dataURL to file", e);
      return null;
    }
  }

  async function attachFilesToPage(files, targetElement) {
    if (!files || files.length === 0) return false;
    console.log(`OmniAI Assistant: Attaching ${files.length} file(s) to page...`);
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Attaching ${files.length} file(s) to page...` }); } catch(e) {}

    const dt = new DataTransfer();
    files.forEach(f => {
      if (f) dt.items.add(f);
    });
    if (dt.files.length === 0) return false;

    // Dedicated path for Qwen: exactly ONE single synthetic paste event directly to textarea
    if (isOnQwen) {
      try {
        const pasteEvent = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          composed: true,
          clipboardData: dt
        });
        targetElement.dispatchEvent(pasteEvent);
        console.log(`OmniAI Assistant: Dispatched SINGLE paste event with ${files.length} files to textarea`);
        await workerTimeout(800);
        return true;
      } catch(e) {
        console.error("OmniAI Assistant: Failed to dispatch paste event on Qwen", e);
      }
    }

    let attached = false;

    // Strategy 1: Hidden or visible <input type="file"> on page (non-Qwen)
    let fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
    if (fileInputs.length === 0) {
      const attachBtn = document.querySelector('button[aria-label*="attach" i], button[aria-label*="upload" i], button[aria-label*="file" i], .ant-upload, [class*="upload"]');
      if (attachBtn) {
        try { attachBtn.click(); } catch(e) {}
        await workerTimeout(200);
        fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
      }
    }

    for (const input of fileInputs) {
      try {
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
        attached = true;
        console.log("OmniAI Assistant: Assigned files to input[type=file]");
      } catch(e) {}
    }

    // Strategy 2: Synthetic Clipboard Paste Event on textarea
    if (!attached && targetElement) {
      try {
        const pasteEvent = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          composed: true,
          clipboardData: dt
        });
        targetElement.dispatchEvent(pasteEvent);
        attached = true;
        console.log("OmniAI Assistant: Dispatched paste event with files to", targetElement.tagName);
      } catch(e) {}
    }

    await workerTimeout(800);
    return attached;
  }

  async function waitForFileUploads(timeoutMs = 60000, expectedCount = 0, targetElement = null, files = null) {
    const startTime = Date.now();
    console.log(`OmniAI Assistant: Waiting for file uploads to complete (expected: ${expectedCount})...`);
    try { chrome.runtime.sendMessage({ type: 'LOG_ENTRY', level: 'activity', msg: `Waiting for file upload completion (${expectedCount} file(s))...` }); } catch(e) {}

    // Helper to count Qwen's rendered attachment cards
    function countQwenAttachments() {
      return document.querySelectorAll('.vision-item-container').length;
    }

    // Phase 1: If expectedCount > 0, wait for attachment cards to mount in Qwen's prompt area (NO re-dispatching)
    if (expectedCount > 0) {
      for (let i = 0; i < 15; i++) {
        await workerTimeout(500);
        if (countQwenAttachments() >= expectedCount) {
          console.log(`OmniAI Assistant: Detected ${countQwenAttachments()}/${expectedCount} attachment cards mounted.`);
          break;
        }
      }
    } else {
      await workerTimeout(1500);
    }

    // Phase 2: Settle time so upload spinners appear
    await workerTimeout(1500);

    // Phase 3: Wait until all upload spinners and notices are cleared
    while (Date.now() - startTime < timeoutMs) {
      let isUploading = false;

      if (isOnQwen) {
        // 1. Check Qwen vision spinners inside file-card-list or fileitem-btn
        const spinners = document.querySelectorAll('.circle-spinner, .vision-spinner, .spinner_ajPY, [class*="spinner"], .vision-item-container-uploading');
        if (spinners.length > 0) isUploading = true;

        // 2. Check Qwen error toast notice
        const errorMsg = document.querySelector('.qwen-message-content-text, .qwen-design-message-error, .ant-message-notice-error');
        if (errorMsg && errorMsg.innerText.toLowerCase().includes('files still uploading')) {
          isUploading = true;
        }

        // 3. Ensure expectedCount cards exist
        if (expectedCount > 0) {
          const containers = document.querySelectorAll('.vision-item-container');
          if (containers.length < expectedCount) {
            isUploading = true;
          }
        }
      } else if (isOnChatGPT) {
        const spinners = document.querySelectorAll('[aria-valuenow], .animate-spin');
        if (spinners.length > 0) isUploading = true;
      } else if (isOnClaude) {
        const uploading = document.querySelectorAll('[aria-label*="Uploading"], .uploading-progress');
        if (uploading.length > 0) isUploading = true;
      }

      if (!isUploading) {
        console.log("OmniAI Assistant: All file uploads complete!");
        break;
      }

      console.log("OmniAI Assistant: Files still uploading, waiting 1s...");
      await workerTimeout(1000);
    }

    await workerTimeout(500);
  }

