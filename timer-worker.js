// OmniFlash Timer Worker — Immune to Chrome's background tab throttling.
// Web Workers run on a separate thread and their timers are NOT throttled
// when the parent tab/window is unfocused or occluded.
self.onmessage = function(e) {
  const { id, delay } = e.data;
  setTimeout(() => self.postMessage({ id }), delay);
};
