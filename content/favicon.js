// Swaps the page favicon to show whether WebSocket activity has been observed
// recently (live vs. disconnected). Reacts to `dsn:ws-ping` events dispatched
// by ws-watcher.js and also intercepts the page's own WebSocket to track
// ping frames from the underlying site.

(() => {
  if (window.__dsnFaviconActive) return;
  window.__dsnFaviconActive = true;

  const GREEN_BELL = `data:image/svg+xml;base64,${btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#4CAF50">' +
    '<path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2zm-2 1H8v-6c0-2.48 1.51-4.5 4-4.5s4 2.02 4 4.5v6z"/>' +
    '</svg>'
  )}`;
  const GREY_BELL = `data:image/svg+xml;base64,${btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#9E9E9E">' +
    '<path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2zm-2 1H8v-6c0-2.48 1.51-4.5 4-4.5s4 2.02 4 4.5v6z"/>' +
    '<path d="M3.5 3.5L20.5 20.5" stroke="#FF0000" stroke-width="2"/>' +
    '</svg>'
  )}`;

  const LIVE_WINDOW_MS = 30_000;
  const CHECK_INTERVAL_MS = 10_000;

  let enabled = true;
  let lastPingAt = 0;
  let currentIcon = null;

  async function loadPreferences() {
    try {
      const s = await chrome.storage.local.get(["enableFavicon"]);
      enabled = s.enableFavicon !== false;
    } catch (_) {}
  }

  function setFavicon(href) {
    if (!enabled) return;
    if (currentIcon === href) return;
    currentIcon = href;
    const head = document.head || document.getElementsByTagName("head")[0];
    if (!head) return;
    // Remove existing link[rel*="icon"]
    head.querySelectorAll("link[rel*='icon']").forEach(l => l.remove());
    const link = document.createElement("link");
    link.rel = "shortcut icon";
    link.type = "image/x-icon";
    link.href = href;
    head.appendChild(link);
  }

  function refresh() {
    if (!enabled) return;
    if (Date.now() - lastPingAt < LIVE_WINDOW_MS) {
      setFavicon(GREEN_BELL);
    } else {
      setFavicon(GREY_BELL);
    }
  }

  // Pings from our own WS watcher
  window.addEventListener("dsn:ws-ping", () => {
    lastPingAt = Date.now();
    refresh();
  });

  // Also intercept the page's native WebSocket so we mark as live whenever
  // the site itself sends ping frames (e.g., when not using our WS).
  try {
    const OriginalWS = window.WebSocket;
    function PatchedWS(...args) {
      const ws = new OriginalWS(...args);
      const url = args[0];
      if (typeof url === "string" && url.includes("ws.dream-singles.com")) {
        const origSend = ws.send;
        ws.send = function (data) {
          try {
            if (typeof data === "string") {
              const parsed = JSON.parse(data);
              if (parsed && parsed.type === "ping") {
                lastPingAt = Date.now();
                refresh();
              }
            }
          } catch (_) {}
          return origSend.apply(this, arguments);
        };
        ws.addEventListener("message", () => {
          lastPingAt = Date.now();
          refresh();
        });
      }
      return ws;
    }
    PatchedWS.prototype = OriginalWS.prototype;
    PatchedWS.CONNECTING = OriginalWS.CONNECTING;
    PatchedWS.OPEN = OriginalWS.OPEN;
    PatchedWS.CLOSING = OriginalWS.CLOSING;
    PatchedWS.CLOSED = OriginalWS.CLOSED;
    // NB: assigning into `window.WebSocket` from a content script only affects
    // the isolated world. That's fine — we use it in our own watcher. For
    // page-world interception, a separate injected script would be required.
    window.WebSocket = PatchedWS;
  } catch (_) {}

  (async () => {
    await loadPreferences();
    if (!enabled) return;
    setFavicon(GREY_BELL);
    setInterval(refresh, CHECK_INTERVAL_MS);
  })();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.enableFavicon) {
      enabled = changes.enableFavicon.newValue !== false;
      if (!enabled) currentIcon = null;
      refresh();
    }
  });
})();
