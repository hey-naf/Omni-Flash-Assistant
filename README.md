# Omni-Flash Assistant

![version](https://img.shields.io/badge/version-4.27.0-2f6fed?style=flat-square)
![Chrome](https://img.shields.io/badge/Chrome-extension-4285F4?style=flat-square)
![repo](https://img.shields.io/badge/repo-public-2ea043?style=flat-square)

**Omni-Flash Assistant** is a personal Chrome extension that takes the repetitive parts out of browser workflows: queuing prompts, clicking the same buttons across sites, redirecting old URLs, toggling helper extensions, and zooming with the scroll wheel. It runs from a compact side panel with four tabs — **Auto Queue**, **Library**, **Logs**, and **More**.

<p align="center">
  <img src="docs/screenshots/01-auto-queue.png" alt="Omni-Flash Assistant Auto Queue tab" width="560">
</p>
<p align="center"><sub>Auto Queue — prompts, media, pacing, and copy settings in one place.</sub></p>

---

## Contents

- [Quick start](#quick-start)
- [Feature tour](#feature-tour)
  - [Auto Queue](#auto-queue)
  - [Auto Click](#auto-click)
  - [Redirect](#redirect)
  - [Instant Shield and extension rules](#instant-shield-and-extension-rules)
  - [Scroll Zoom](#scroll-zoom)
- [Repository layout](#repository-layout)
- [Releases](#releases)
- [Notes](#notes)

---

## Quick start

1. Clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the project root — the folder containing `manifest.json`.
5. Pin Omni-Flash Assistant and open its side panel.
6. Use **Auto Queue** for prompt automation, or **More** to configure Auto Click, Redirect, Extensions, and Scroll Zoom.

---

## Feature tour

### Auto Queue

Queue prompts once and let the extension send them when the AI finishes responding. You can attach media, set images and cuts per message, apply prompts in chunks, and tune quiet-wait, send-gap, error-cooldown, and retry limits. The panel also shows connection state and copy-message settings.

<p align="center">
  <img src="docs/screenshots/01-auto-queue.png" alt="Auto Queue with Auto-Send, Add Prompt, Attach Media and pacing settings" width="560">
</p>

### Auto Click

Auto-Click Master watches configured sites and performs button clicks for you. Each rule has a URL pattern, a DOM selector, button text, optional delay, and its own on/off switch. Auto-Refresh on Crash reloads Flow when a client-side exception interrupts the run.

<p align="center">
  <img src="docs/screenshots/02-auto-click.png" alt="Auto Click rules with URL patterns, selectors, button text and delays" width="560">
</p>

### Redirect

Redirect Master rewrites old or awkward URLs to the ones you actually use. The screenshot shows Labs URLs redirected to Flow, and Messenger URLs redirected to Facebook Messages. Each pair has its own toggle and remove control.

<p align="center">
  <img src="docs/screenshots/03-redirect.png" alt="Redirect Master with URL pairs and per-rule toggles" width="560">
</p>

### Instant Shield and extension rules

The green shield button in the header turns a chosen set of extensions ON or OFF in one click. Pick targets manually or auto-select VPNs, clear the list, and control per-site rules underneath. In the screenshot, Urban VPN is intentionally left OFF by default.

<p align="center">
  <img src="docs/screenshots/04-instant-shield-extensions.png" alt="Instant Shield targets and per-site extension rules" width="560">
</p>

### Scroll Zoom

Hold the right mouse button and scroll to zoom instead of scrolling the page. The More tab lets you turn it on and tune the speed from Slow to Fast.

<p align="center">
  <img src="docs/screenshots/05-scroll-zoom.png" alt="Scroll Zoom toggle and speed slider in the More tab" width="560">
</p>

The **More** tab also exposes Auto Click, Drafts, Extensions, Media Keys, Redirect, Copy Messages, Hotkeys, Counters, Scroll Zoom, Data, and Chat Sites from one searchable grid.

---

## Repository layout

| Path | Purpose |
|---|---|
| `background.js` | Service worker and extension-level automation |
| `sidepanel.js`, `sidepanel.html`, `styles.css` | Panel UI |
| `content.js`, `content/` | Page-side automation, including chat-site adapters |
| `interceptor.js` | Request/response interception helpers |
| `omniai-sync/` | Profile sync data |
| `tests/` | Smoke and behaviour tests |
| `CHANGELOG.md` | Version history |
| `docs/screenshots/` | Screenshots used in this README |

---

## Releases

GitHub Releases contain the **stable** archival builds only. Asset filenames use one format:

```text
Omni-Flash-Assistant_v<version>_STABLE.zip
```

The source tree is currently version **4.27.0**, which is newer than the newest archived stable build (`v4.20.5`). There is no 4.27.0 release ZIP in the archive folder.

---

## Notes

This is a personal project. Screenshots were captured from a local browser profile and may show site URLs and sample settings, not credentials. No public licence is granted.
