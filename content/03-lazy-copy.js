// OmniAI Assistant - Copy/download incl. Claude API copy (split from content.js v4.20.5; loads as content/03-lazy-copy.js).
'use strict';
  // ===== LAZYCOPY EXPORT TOOL =====
  function trimChapterHeaderSmart(text) {
    const lines = (text || "").split("\n");
    const firstNonEmptyIndex = lines.findIndex(l => (l || "").trim() !== "");
    if (firstNonEmptyIndex < 0) return { text: "", trimmed: false };
    
    const first = (lines[firstNonEmptyIndex] || "").trim();
    if (!/^chapter\b/i.test(first)) {
      return { text: normalizeText(lines.join("\n")), trimmed: false };
    }
    
    // Chapter Title inline Title "Chapter 1: Title"
    if (/:\s*\S+/.test(first)) {
      const kept = lines.slice(0, firstNonEmptyIndex).concat(lines.slice(firstNonEmptyIndex + 1));
      return { text: normalizeText(kept.join("\n")), trimmed: true };
    }
    
    // Two-line header: "Chapter 1" then "Title"
    const nonEmptyIdxs = [];
    for (let i = 0; i < lines.length; i++) {
      if ((lines[i] || "").trim() !== "") nonEmptyIdxs.push(i);
    }
    
    if (nonEmptyIdxs.length >= 2) {
      const titleIdx = nonEmptyIdxs[1];
      const titleLine = (lines[titleIdx] || "").trim();
      const isShort = titleLine.length <= 120;
      const looksNotBody = !/[.!?]\s*$/.test(titleLine);
      
      if (isShort && looksNotBody) {
        const kept = lines.filter((_, i) => i !== firstNonEmptyIndex && i !== titleIdx);
        return { text: normalizeText(kept.join("\n")), trimmed: true };
      }
    }
    
    const kept = lines.slice(0, firstNonEmptyIndex).concat(lines.slice(firstNonEmptyIndex + 1));
    return { text: normalizeText(kept.join("\n")), trimmed: true };
  }

  // HTML-to-Markdown Fallback Formatter (preserves code blocks, backticks, headings, paragraphs, and formatting)
  function convertElementToMarkdown(element) {
    if (!element) return "";
    try {
      const clone = element.cloneNode(true);

      // Remove thinking blocks, action control toolbars, copy buttons, status cards
      clone.querySelectorAll(
        '.qwen-chat-thinking-tool-status-card-wraper, .qwen-chat-tool-status-card, .thinking-container, ' +
        '.ds-block-thinking, .claude-thinking-block, .qwen-chat-package-comp-new-action-control, ' +
        '.response-message-footer, .user-message-footer, button, .svg-copy-button-container, .message-hoc-container'
      ).forEach(el => el.remove());

      // Format code blocks properly with triple backticks and language tag
      clone.querySelectorAll('.code-container, .custom-code-block, .steps-time-slot, pre, [class*="code-block"]').forEach(codeBox => {
        let lang = '';
        const langEl = codeBox.querySelector('.code-language, .language-label, [class*="language"], [class*="code-header"], .code-header');
        if (langEl) {
          lang = langEl.textContent.trim();
          langEl.remove();
        }

        // Remove copy buttons, line numbers, and toolbars inside code block
        codeBox.querySelectorAll('.copy-button, .svg-copy-button, .line-numbers, .monaco-editor-line-number, .linenumber, button, svg').forEach(el => el.remove());

        const codeEl = codeBox.querySelector('code') || codeBox;
        const codeText = (codeEl.textContent || '')
          .replace(/\u00A0/g, ' ')
          .replace(/\r\n/g, '\n')
          .replace(/\r/g, '\n');

        const mdCode = `\n\n\`\`\`${lang}\n${codeText.trim()}\n\`\`\`\n\n`;
        const placeholder = document.createTextNode(mdCode);
        if (codeBox.parentNode) {
          codeBox.parentNode.replaceChild(placeholder, codeBox);
        }
      });

      // Replace inline code (that wasn't part of pre / code-block)
      clone.querySelectorAll('code').forEach(el => {
        el.textContent = `\`${el.textContent.trim()}\``;
      });

      // Replace bold/strong
      clone.querySelectorAll('strong, b').forEach(el => {
        el.textContent = `**${el.textContent.trim()}**`;
      });

      // Replace italic/em
      clone.querySelectorAll('em, i').forEach(el => {
        el.textContent = `*${el.textContent.trim()}*`;
      });

      // Replace headings
      clone.querySelectorAll('h1').forEach(el => { el.textContent = `\n\n# ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h2').forEach(el => { el.textContent = `\n\n## ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h3').forEach(el => { el.textContent = `\n\n### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h4').forEach(el => { el.textContent = `\n\n#### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h5').forEach(el => { el.textContent = `\n\n##### ${el.textContent.trim()}\n\n`; });
      clone.querySelectorAll('h6').forEach(el => { el.textContent = `\n\n###### ${el.textContent.trim()}\n\n`; });

      // Replace horizontal rules & spaces
      clone.querySelectorAll('hr, .qwen-markdown-space').forEach(el => {
        const hrNode = document.createTextNode('\n\n');
        if (el.parentNode) el.parentNode.replaceChild(hrNode, el);
      });

      // Replace list items
      clone.querySelectorAll('li').forEach(el => {
        el.textContent = `\n- ${el.textContent.trim()}`;
      });

      // Replace blockquotes
      clone.querySelectorAll('blockquote').forEach(el => {
        el.textContent = `\n\n> ${el.textContent.trim()}\n\n`;
      });

      // Replace paragraphs and line breaks
      clone.querySelectorAll('p, .qwen-markdown-paragraph').forEach(el => {
        const text = el.textContent.trim();
        if (text) {
          el.textContent = `\n\n${text}\n\n`;
        }
      });

      clone.querySelectorAll('br').forEach(el => {
        const brNode = document.createTextNode('\n');
        if (el.parentNode) el.parentNode.replaceChild(brNode, el);
      });

      // Replace links
      clone.querySelectorAll('a').forEach(el => {
        const href = el.getAttribute('href');
        const text = el.textContent.trim();
        if (href && text && href !== text) {
          el.textContent = `[${text}](${href})`;
        }
      });

      return normalizeText(clone.innerText || clone.textContent || "");
    } catch(e) {
      return normalizeText(element.innerText || element.textContent || "");
    }
  }

  function extractAnswerText(msgEl) {
    try {
      if (!msgEl) return "";
      const clone = msgEl.cloneNode(true);
      if (sel.thinking) {
        try { clone.querySelectorAll(sel.thinking).forEach(el => el.remove()); } catch(e) {}
      }
      clone.querySelectorAll(
        '.qwen-chat-thinking-tool-status-card-wraper, .qwen-chat-tool-status-card, .thinking-container, ' +
        '.ds-block-thinking, .claude-thinking-block, .qwen-chat-package-comp-new-action-control, ' +
        '.response-message-footer, .user-message-footer, button, .svg-copy-button-container, .message-hoc-container'
      ).forEach(el => el.remove());

      const answer = clone.querySelector(sel.answerMarkdown) || clone;
      return convertElementToMarkdown(answer);
    } catch(e) {
      return normalizeText(msgEl.innerText || msgEl.textContent || "");
    }
  }

  function getChatTitle() {
    try {
      if (isOnQwen) {
        const headerTitle = document.querySelector('.qwen-chat-header-title, .chat-title-text, [class*="session-title"], [class*="chat-title"]');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      } else if (isOnClaude) {
        const headerTitle = document.querySelector('[data-testid="chat-title"], h1, .font-claude-title');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      } else if (isOnChatGPT) {
        const headerTitle = document.querySelector('h1, [data-testid="conversation-title"]');
        if (headerTitle && headerTitle.textContent.trim()) {
          return headerTitle.textContent.trim();
        }
      }
      let title = document.title || "";
      title = title.replace(/\s*[-–|•]\s*(Qwen|DeepSeek|Claude|ChatGPT|Gemini).*$/i, '').trim();
      return title || "chat_export";
    } catch(e) {
      return "chat_export";
    }
  }

  function getQwenAssistantMessages(includeUser = false) {
    // 1. Primary: .qwen-chat-message wrapper
    const allMsgs = [...document.querySelectorAll('.qwen-chat-message')];
    if (allMsgs.length > 0) {
      return allMsgs.filter(msg => {
        if (!includeUser) {
          if (msg.classList.contains('qwen-chat-message-user') || msg.querySelector('.chat-user-message, .chat-user-message-container')) {
            return false;
          }
        }
        return msg.classList.contains('qwen-chat-message-assistant') || msg.querySelector('.chat-response-message, .response-message-content, .custom-qwen-markdown, .qwen-markdown') || includeUser;
      });
    }

    // 2. Fallback: .chat-response-message
    const responses = [...document.querySelectorAll('.chat-response-message')];
    if (responses.length > 0) {
      return responses;
    }

    // 3. Fallback: .response-message-content
    return [...document.querySelectorAll('.response-message-content')];
  }

  // ===== CLAUDE API COPY (bypasses DOM virtualization) =====
  // Claude only keeps ~3 div[role=article] in the DOM. Asking for 8 or 10
  // can only return the 2 visible replies. The conversation API has the full
  // history with clean text blocks (type=text) and separate thinking blocks
  // that we skip, so no "Claude responded:" labels and no reasoning leak.
  function getClaudeConvoId() {
    try {
      const m = location.pathname.match(/\/chat\/([0-9a-f-]{8,})/i);
      return m ? m[1] : null;
    } catch (e) { return null; }
  }

  async function fetchClaudeMessagesViaAPI(options) {
    const convoId = getClaudeConvoId();
    if (!convoId) throw new Error('no-convo-id');
    const orgRes = await fetch('/api/organizations', { credentials: 'include' });
    if (!orgRes.ok) throw new Error('org-fetch-' + orgRes.status);
    const orgs = await orgRes.json();
    const orgUuid = Array.isArray(orgs) && orgs[0] ? orgs[0].uuid : orgs.uuid;
    if (!orgUuid) throw new Error('no-org');
    const url = `/api/organizations/${orgUuid}/chat_conversations/${convoId}?tree=true&rendering_mode=messages&render_all_tools=true`;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('convo-fetch-' + res.status);
    const data = await res.json();
    const msgs = Array.isArray(data.chat_messages) ? data.chat_messages : [];
    const kept = msgs.filter(m => {
      if (options?.includeUserMessages) return m.sender === 'assistant' || m.sender === 'human';
      return m.sender === 'assistant';
    });
    const chunks = [];
    for (const m of kept) {
      let txt = '';
      if (Array.isArray(m.content)) {
        // Only type=text. thinking / tool_use / tool_result are skipped.
        txt = m.content
          .filter(b => b && b.type === 'text' && typeof b.text === 'string')
          .map(b => b.text)
          .join('\n\n');
      }
      if (!txt && typeof m.text === 'string') txt = m.text;
      txt = normalizeText(txt || '');
      if (txt) chunks.push({ role: m.sender, text: txt });
    }
    return { chunks, title: data.name || getChatTitle() };
  }

  function getClaudeAssistantMessagesDOM(includeUser) {
    const articles = deepQueryAll("div[role='article']");
    return articles.filter(msg => {
      let label = '';
      try { label = ((msg.innerText || '').slice(0, 30) || ''); } catch (e) {}
      const looksUser = label.trim().toLowerCase().startsWith('you said:');
      if (!includeUser && looksUser) return false;
      if (!includeUser) {
        try {
          if (msg.querySelector("[data-user-message-bubble='true'], [data-testid='user-message']")) {
            // Article contains a user bubble. Keep it only if the article
            // itself is an assistant turn (has assistant text after the quote).
            // Simplest reliable rule: drop pure user turns.
            const t = (msg.innerText || '');
            if (t.trim().toLowerCase().startsWith('you said:') && t.length < 500) return false;
          }
        } catch (e) {}
      }
      return true;
    });
  }

  function stripClaudeChrome(txt) {
    // Remove "Claude responded:" / "You said:" lead labels the DOM includes.
    return (txt || '')
      .replace(/^\s*Claude responded:\s*/i, '')
      .replace(/^\s*You said:\s*/i, '');
  }

  async function performLazyCopy(options) {
    // Claude: prefer the conversation API (full history, clean text).
    // DOM only has the visible ~3 turns, so Count 8/10 can never work there.
    if (isOnClaude) {
      try {
        const api = await fetchClaudeMessagesViaAPI(options);
        const direction = (options.direction || 'bottom');
        const count = parseInt(options.count) || 0;
        let picked = api.chunks;
        if (direction === 'top') {
          picked = api.chunks.slice(0, count > 0 ? count : api.chunks.length);
        } else if (direction === 'bottom') {
          picked = api.chunks.slice(-(count > 0 ? count : api.chunks.length));
        }
        // direction === 'all' keeps everything.
        const chunks = [];
        let trimmedCount = 0;
        for (const p of picked) {
          let txt = p.text;
          if (options?.trimChapter) {
            const trimRes = trimChapterHeaderSmart(txt);
            txt = trimRes.text;
            if (trimRes.trimmed) trimmedCount += 1;
          }
          txt = normalizeText(txt);
          if (txt) chunks.push(txt);
        }
        let finalChunks = chunks;
        if (options?.skipFirstTwo) finalChunks = chunks.slice(2);
        const separator = options?.twoGaps ? "\n\n\n" : "\n\n";
        return {
          ok: true,
          text: finalChunks.join(separator).trim(),
          title: api.title || getChatTitle(),
          replyCount: finalChunks.length,
          trimmedCount,
          reasoningRemovedCount: 0,
          source: 'api'
        };
      } catch (apiErr) {
        console.warn('OmniAI: Claude API copy failed, falling back to DOM:', apiErr);
      }
    }
    try {
      let assistantMessages = [];
      if (isOnQwen) {
        assistantMessages = getQwenAssistantMessages(options?.includeUserMessages);
      } else if (isOnClaude) {
        assistantMessages = getClaudeAssistantMessagesDOM(options?.includeUserMessages);
      } else {
        const messages = deepQueryAll(sel.msgContainer);
        assistantMessages = messages.filter(msg => {
          if (!options?.includeUserMessages) {
            if (isOnDeepSeek) {
              if (msg.className.includes('user')) return false;
            }
          }
          if (isOnDeepSeek) {
            return (msg.querySelector('.ds-markdown') && !msg.className.includes('user')) || options?.includeUserMessages;
          }
          return true;
        });
      }

      const direction = (options.direction || 'bottom');
      const count = parseInt(options.count) || 0;

      let selectedMessages = assistantMessages;
      if (direction === 'top') {
        selectedMessages = assistantMessages.slice(0, count > 0 ? count : assistantMessages.length);
      } else if (direction === 'bottom') {
        selectedMessages = assistantMessages.slice(-(count > 0 ? count : assistantMessages.length));
      }
      // direction === 'all' keeps everything.

      const chunks = [];
      let trimmedCount = 0;
      let reasoningSkipped = 0;

      selectedMessages.forEach(msg => {
        if (sel.thinking && msg.querySelector(sel.thinking)) {
          reasoningSkipped += 1;
        }

        let txt = extractAnswerText(msg);
        if (isOnClaude) txt = stripClaudeChrome(txt);
        if (!txt) return;

        if (options?.trimChapter) {
          const trimRes = trimChapterHeaderSmart(txt);
          txt = trimRes.text;
          if (trimRes.trimmed) trimmedCount += 1;
        }

        txt = normalizeText(txt);
        if (txt) chunks.push(txt);
      });

      let finalChunks = chunks;
      if (options?.skipFirstTwo) {
        finalChunks = chunks.slice(2);
      }

      const separator = options?.twoGaps ? "\n\n\n" : "\n\n";

      return {
        ok: true,
        text: finalChunks.join(separator).trim(),
        title: getChatTitle(),
        replyCount: finalChunks.length,
        trimmedCount,
        reasoningRemovedCount: reasoningSkipped,
        source: 'dom'
      };
    } catch(err) {
      console.error("LazyCopy failed:", err);
      return { ok: false, error: err.message };
    }
  }

