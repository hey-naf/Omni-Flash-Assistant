// OmniAI Assistant - Qwen classic theme (split from content.js v4.20.5; loads as content/05-qwen-theme.js).
'use strict';
  // ===== QWEN CLASSIC THEME IMPLEMENTATION =====
  const processedStylesheets = new Set();

  function replaceFavicon() {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      const links = document.querySelectorAll("link[rel*='icon'], link[rel*='apple-touch-icon']");
      let found = false;
      links.forEach(link => {
        if (link && link.href !== OLD_FAVICON_URL) {
          link.href = OLD_FAVICON_URL;
          found = true;
        }
      });

      if (!found && document.head) {
        const link = document.createElement("link");
        link.rel = "icon";
        link.href = OLD_FAVICON_URL;
        document.head.appendChild(link);
      }
    } catch (e) {
      console.warn("Favicon replacement error:", e);
    }
  }

  function replaceLogos() {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      // 1. Splash images
      const logoImages = document.querySelectorAll("img#logo, img[src*='tps-72-72'], img[src*='favicon.png']");
      logoImages.forEach(img => {
        if (img && img.src !== OLD_FAVICON_URL && !img.dataset.qwenClassic) {
          img.src = OLD_FAVICON_URL;
          img.dataset.qwenClassic = "true";
        }
      });

      // 2. SVG logos
      const targetSvgs = document.querySelectorAll("a[href='/'] svg, a[href='/chat'] svg, svg[class*='logo'], svg[id*='logo']");
      targetSvgs.forEach(svg => {
        if (svg && !svg.dataset.qwenClassic) {
          svg.setAttribute("viewBox", "0 0 200 200");
          svg.innerHTML = OLD_LOGO_SVG_CONTENT;
          svg.dataset.qwenClassic = "true";
        }
      });
    } catch (e) {
      console.warn("Logo replacement error:", e);
    }
  }

  function applyColorMappingsToCss(cssText, customColors) {
    let modifiedText = cssText;
    const mappings = customColors || [];
    
    // 1. Apply custom user colors (converts hex mapping to hex and rgb equivalents)
    mappings.forEach(mapping => {
      if (mapping.from && mapping.to) {
        const fromHex = mapping.from.trim();
        const toHex = mapping.to.trim();
        if (fromHex && toHex) {
          // Hex replacement
          const fromEscaped = fromHex.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
          const re = new RegExp(fromEscaped, 'gi');
          modifiedText = modifiedText.replace(re, toHex);
          
          // Helper to convert hex to rgb/rgba
          const rgbMatch = fromHex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
          const toRgbMatch = toHex.match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
          
          if (rgbMatch && toRgbMatch) {
            const r = parseInt(rgbMatch[1], 16);
            const g = parseInt(rgbMatch[2], 16);
            const b = parseInt(rgbMatch[3], 16);
            
            const tr = parseInt(toRgbMatch[1], 16);
            const tg = parseInt(toRgbMatch[2], 16);
            const tb = parseInt(toRgbMatch[3], 16);
            
            // Replace rgb(r, g, b)
            const rgbRe = new RegExp(`rgb\\(\\s*${r}\\s*,\\s*${g}\\s*,\\s*${b}\\s*\\)`, 'gi');
            modifiedText = modifiedText.replace(rgbRe, `rgb(${tr}, ${tg}, ${tb})`);
            
            // Replace rgba(r, g, b,
            const rgbaRe = new RegExp(`rgba\\(\\s*${r}\\s*,\\s*${g}\\s*,\\s*${b}\\s*,`, 'gi');
            modifiedText = modifiedText.replace(rgbaRe, `rgba(${tr}, ${tg}, ${tb},`);
          }
        }
      }
    });

    const appliedFroms = mappings.map(c => (c.from || "").trim().toLowerCase());
    const hasCustom = (hex) => appliedFroms.includes(hex.toLowerCase());

    // 2. Apply static theme defaults
    // Primary Blue
    if (!hasCustom("#0a28f0")) {
      modifiedText = modifiedText.replace(/#0a28f0/gi, "#5048c6");
      modifiedText = modifiedText.replace(/rgb\(\s*10\s*,\s*40\s*,\s*240\s*\)/gi, "rgb(80, 72, 198)");
      modifiedText = modifiedText.replace(/rgba\(\s*10\s*,\s*40\s*,\s*240\s*,/gi, "rgba(80, 72, 198,");
    }

    // Deep Blue
    if (!hasCustom("#0008xx")) {
      modifiedText = modifiedText.replace(/#0008[0-9a-f]{2}/gi, "#4c4790");
      modifiedText = modifiedText.replace(/rgb\(\s*0\s*,\s*8\s*,\s*\d+\s*\)/gi, "rgb(76, 71, 144)");
      modifiedText = modifiedText.replace(/rgba\(\s*0\s*,\s*8\s*,\s*\d+\s*,/gi, "rgba(76, 71, 144,");
    }

    // Darker Blue / Hover
    if (!hasCustom("#0025e6")) {
      modifiedText = modifiedText.replace(/#0025e6/gi, "#3e37ad");
      modifiedText = modifiedText.replace(/rgb\(\s*0\s*,\s*37\s*,\s*230\s*\)/gi, "rgb(62, 55, 173)");
      modifiedText = modifiedText.replace(/rgba\(\s*0\s*,\s*37\s*,\s*230\s*,/gi, "rgba(62, 55, 173,");
    }

    // Focus / Lighter Blue
    if (!hasCustom("#3d5cff")) {
      modifiedText = modifiedText.replace(/#3d5cff/gi, "#6a62db");
      modifiedText = modifiedText.replace(/rgb\(\s*61\s*,\s*92\s*,\s*255\s*\)/gi, "rgb(106, 98, 219)");
      modifiedText = modifiedText.replace(/rgba\(\s*61\s*,\s*92\s*,\s*255\s*,/gi, "rgba(106, 98, 219,");
    }

    // Very Light Blue background
    if (!hasCustom("#e6e9ff")) {
      modifiedText = modifiedText.replace(/#e6e9ff/gi, "#eef2ff");
      modifiedText = modifiedText.replace(/rgb\(\s*230\s*,\s*233\s*,\s*255\s*\)/gi, "rgb(238, 242, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*230\s*,\s*233\s*,\s*255\s*,/gi, "rgba(238, 242, 255,");
    }

    // Standard Tailwind Blues
    if (!hasCustom("#2563eb")) {
      modifiedText = modifiedText.replace(/#2563eb/gi, "#5048c6");
      modifiedText = modifiedText.replace(/rgb\(\s*37\s*,\s*99\s*,\s*235\s*\)/gi, "rgb(80, 72, 198)");
      modifiedText = modifiedText.replace(/rgba\(\s*37\s*,\s*99\s*,\s*235\s*,/gi, "rgba(80, 72, 198,");
    }

    if (!hasCustom("#3b82f6")) {
      modifiedText = modifiedText.replace(/#3b82f6/gi, "#6366f1");
      modifiedText = modifiedText.replace(/rgb\(\s*59\s*,\s*130\s*,\s*246\s*\)/gi, "rgb(99, 102, 241)");
      modifiedText = modifiedText.replace(/rgba\(\s*59\s*,\s*130\s*,\s*246\s*,/gi, "rgba(99, 102, 241,");
    }

    if (!hasCustom("#1d4ed8")) {
      modifiedText = modifiedText.replace(/#1d4ed8/gi, "#4338ca");
      modifiedText = modifiedText.replace(/rgb\(\s*29\s*,\s*78\s*,\s*216\s*\)/gi, "rgb(67, 56, 202)");
      modifiedText = modifiedText.replace(/rgba\(\s*29\s*,\s*78\s*,\s*216\s*,/gi, "rgba(67, 56, 202,");
    }

    if (!hasCustom("#1e40af")) {
      modifiedText = modifiedText.replace(/#1e40af/gi, "#3730a3");
      modifiedText = modifiedText.replace(/rgb\(\s*30\s*,\s*64\s*,\s*175\s*\)/gi, "rgb(55, 48, 163)");
      modifiedText = modifiedText.replace(/rgba\(\s*30\s*,\s*64\s*,\s*175\s*,/gi, "rgba(55, 48, 163,");
    }

    if (!hasCustom("#1e3a8a")) {
      modifiedText = modifiedText.replace(/#1e3a8a/gi, "#312e81");
      modifiedText = modifiedText.replace(/rgb\(\s*30\s*,\s*58\s*,\s*138\s*\)/gi, "rgb(49, 46, 129)");
      modifiedText = modifiedText.replace(/rgba\(\s*30\s*,\s*58\s*,\s*138\s*,/gi, "rgba(49, 46, 129,");
    }

    if (!hasCustom("#60a5fa")) {
      modifiedText = modifiedText.replace(/#60a5fa/gi, "#818cf8");
      modifiedText = modifiedText.replace(/rgb\(\s*96\s*,\s*165\s*,\s*250\s*\)/gi, "rgb(129, 140, 248)");
      modifiedText = modifiedText.replace(/rgba\(\s*96\s*,\s*165\s*,\s*250\s*,/gi, "rgba(129, 140, 248,");
    }

    if (!hasCustom("#93c5fd")) {
      modifiedText = modifiedText.replace(/#93c5fd/gi, "#a5b4fc");
      modifiedText = modifiedText.replace(/rgb\(\s*147\s*,\s*197\s*,\s*253\s*\)/gi, "rgb(165, 180, 252)");
      modifiedText = modifiedText.replace(/rgba\(\s*147\s*,\s*197\s*,\s*253\s*,/gi, "rgba(165, 180, 252,");
    }

    if (!hasCustom("#bfdbfe")) {
      modifiedText = modifiedText.replace(/#bfdbfe/gi, "#c7d2fe");
      modifiedText = modifiedText.replace(/rgb\(\s*199\s*,\s*210\s*,\s*254\s*\)/gi, "rgb(199, 210, 254)");
      modifiedText = modifiedText.replace(/rgba\(\s*199\s*,\s*210\s*,\s*254\s*,/gi, "rgba(199, 210, 254,");
    }

    if (!hasCustom("#dbeafe")) {
      modifiedText = modifiedText.replace(/#dbeafe/gi, "#e0e7ff");
      modifiedText = modifiedText.replace(/rgb\(\s*219\s*,\s*234\s*,\s*254\s*\)/gi, "rgb(224, 231, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*219\s*,\s*234\s*,\s*254\s*,/gi, "rgba(224, 231, 255,");
    }

    if (!hasCustom("#eff6ff")) {
      modifiedText = modifiedText.replace(/#eff6ff/gi, "#eef2ff");
      modifiedText = modifiedText.replace(/rgb\(\s*239\s*,\s*246\s*,\s*255\s*\)/gi, "rgb(238, 242, 255)");
      modifiedText = modifiedText.replace(/rgba\(\s*239\s*,\s*246\s*,\s*255\s*,/gi, "rgba(238, 242, 255,");
    }

    // Code blocks background
    if (!hasCustom("#1a1d36")) {
      modifiedText = modifiedText.replace(/#1a1d36/gi, "#2a285c");
      modifiedText = modifiedText.replace(/#1[0-9a-f]1[0-9a-f]3[5-7a-f]/gi, "#2a285c");
      modifiedText = modifiedText.replace(/rgb\(\s*26\s*,\s*29\s*,\s*54\s*\)/gi, "rgb(42, 40, 92)");
      modifiedText = modifiedText.replace(/rgba\(\s*26\s*,\s*29\s*,\s*54\s*,/gi, "rgba(42, 40, 92,");
    }

    // Code block text and borders
    if (!hasCustom("#2356ff")) {
      modifiedText = modifiedText.replace(/#2356ff/gi, "#7275ee");
      modifiedText = modifiedText.replace(/#2[2-5]5[5-8]ff/gi, "#7275ee");
      modifiedText = modifiedText.replace(/rgb\(\s*35\s*,\s*86\s*,\s*255\s*\)/gi, "rgb(114, 117, 238)");
      modifiedText = modifiedText.replace(/rgba\(\s*35\s*,\s*86\s*,\s*255\s*,/gi, "rgba(114, 117, 238,");
    }

    return modifiedText;
  }

  function recolorStylesheets(force = false) {
    if (!qwenThemeEnabled || !isOnQwen) return;
    try {
      const links = document.querySelectorAll("link[rel='stylesheet']");
      links.forEach(link => {
        if (!link || !link.href) return;
        const url = link.href;

        // Check if we already injected it
        const existing = document.querySelector(`style[data-source-url="${url}"]`);
        if (existing && !force) {
          existing.disabled = false;
          return;
        }

        const injectRecoloredStyle = (url, css) => {
          const styleBlock = document.querySelector(`style[data-source-url="${url}"]`);
          if (styleBlock) {
            styleBlock.textContent = css;
            styleBlock.disabled = false;
            return;
          }
          const style = document.createElement("style");
          style.textContent = css;
          style.dataset.qwenClassic = "recolored";
          style.dataset.sourceUrl = url;
          if (link.parentNode) {
            link.parentNode.insertBefore(style, link.nextSibling);
          } else if (document.head) {
            document.head.appendChild(style);
          }
        };

        if (stylesheetCache.has(url)) {
          const rawCss = stylesheetCache.get(url);
          const recoloredCss = applyColorMappingsToCss(rawCss, qwenCustomColors);
          injectRecoloredStyle(url, recoloredCss);
          return;
        }

        // Cache miss: fetch from background and save raw CSS
        try {
          chrome.runtime.sendMessage({ action: "fetchStylesheet", url: url }, response => {
            if (chrome.runtime.lastError) {
              return;
            }
            if (response && response.success && response.css) {
              stylesheetCache.set(url, response.css);
              const recoloredCss = applyColorMappingsToCss(response.css, qwenCustomColors);
              injectRecoloredStyle(url, recoloredCss);
            }
          });
        } catch (msgErr) {
          // Ignore messaging error
        }
      });
    } catch (e) {
      console.warn("Recolor stylesheets error:", e);
    }
  }

  function applyClassicThemeState(enabled, forceRefresh = false) {
    qwenThemeEnabled = enabled;
    if (!isOnQwen) return;

    if (enabled) {
      document.documentElement.classList.add('omniai-classic-theme-active');
      replaceFavicon();
      replaceLogos();
      
      if (forceRefresh) {
        document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.remove());
        processedStylesheets.clear();
      }
      
      recolorStylesheets();
      
      // Enable any previously disabled recolored styles
      document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.disabled = false);
      
      // Initialize or resume the theme observer
      startThemeObserver();
    } else {
      document.documentElement.classList.remove('omniai-classic-theme-active');
      // Disable injected style blocks
      document.querySelectorAll("style[data-qwen-classic='recolored']").forEach(s => s.disabled = true);
      stopThemeObserver();
    }
  }

  function startThemeObserver() {
    if (themeObserver || !isOnQwen) return;
    try {
      // Only real Qwen brand logos trigger a re-run — NOT every chat row's generic
      // icons. The old "any img/svg" check fired a full stylesheet rewrite + repaint
      // on every scroll tick (virtualized rows), which was the scroll flicker.
      const LOGO_SEL = "img#logo, img[src*='tps-72-72'], img[src*='favicon.png'], a[href='/'] svg, a[href='/chat'] svg, svg[class*='logo'], svg[id*='logo']";
      const isLogoNode = (el) => {
        try { return !!(el && el.matches && el.matches(LOGO_SEL)); } catch(e) { return false; }
      };
      const subtreeHasLogo = (root) => {
        try {
          if (isLogoNode(root)) return true;
          if (root && root.querySelector && root.querySelector(LOGO_SEL)) return true;
        } catch(e) {}
        return false;
      };
      const reobserveTheme = () => {
        try {
          themeObserver.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["href", "src"]
          });
        } catch(e) {}
      };
      let themeDebounceTimer = null;
      let pendFav = false, pendSS = false, pendLogo = false;

      themeObserver = new MutationObserver((mutations) => {
        if (!qwenThemeEnabled) return;
        
        let needsFavicon = false;
        let needsStylesheets = false;
        let needsLogos = false;

        for (const mutation of mutations) {
          if (mutation.type === "childList" && mutation.addedNodes) {
            for (let i = 0; i < mutation.addedNodes.length; i++) {
              const node = mutation.addedNodes[i];
              if (node.nodeType !== 1) continue;
              if (node.dataset && node.dataset.qwenClassic) continue;

              const tag = node.nodeName;
              if (tag === "LINK") {
                const rel = node.getAttribute("rel") || "";
                if (rel.includes("icon")) needsFavicon = true;
                if (rel.includes("stylesheet")) needsStylesheets = true;
              } else if (tag === "IMG" || tag === "SVG") {
                if (isLogoNode(node)) needsLogos = true;
              } else if (node.querySelector) {
                if (node.querySelector("link[rel*='icon']")) needsFavicon = true;
                if (node.querySelector("link[rel*='stylesheet']")) needsStylesheets = true;
                if (subtreeHasLogo(node)) needsLogos = true;
              }
            }
          } else if (mutation.type === "attributes") {
            const target = mutation.target;
            if (target.nodeType === 1) {
              const tag = target.nodeName;
              if (tag === "LINK") {
                const rel = target.getAttribute("rel") || "";
                if (rel.includes("icon") && target.href !== OLD_FAVICON_URL) {
                  needsFavicon = true;
                }
                if (rel.includes("stylesheet") && !target.dataset.qwenClassic) {
                  needsStylesheets = true;
                }
              } else if (tag === "IMG") {
                // Lazy thumbnails change src on scroll — only brand logos matter
                if (isLogoNode(target) && target.src !== OLD_FAVICON_URL && !target.dataset.qwenClassic) {
                  needsLogos = true;
                }
              }
            }
          }
        }

        if (needsFavicon || needsStylesheets || needsLogos) {
          // Debounce: coalesce scroll bursts into one trailing pass, no per-tick repaint
          pendFav = pendFav || needsFavicon;
          pendSS = pendSS || needsStylesheets;
          pendLogo = pendLogo || needsLogos;
          if (themeDebounceTimer) clearTimeout(themeDebounceTimer);
          themeDebounceTimer = setTimeout(() => {
            themeDebounceTimer = null;
            if (!qwenThemeEnabled) { pendFav = pendSS = pendLogo = false; return; }
            const doFav = pendFav, doSS = pendSS, doLogo = pendLogo;
            pendFav = pendSS = pendLogo = false;
            try { themeObserver.disconnect(); } catch(e) {}
            if (doFav) replaceFavicon();
            if (doLogo) replaceLogos();
            if (doSS) recolorStylesheets();
            reobserveTheme();
          }, 1200);
        }
      });

      reobserveTheme();
    } catch(e) {}
  }

  function stopThemeObserver() {
    if (themeObserver) {
      themeObserver.disconnect();
      themeObserver = null;
    }
  }

