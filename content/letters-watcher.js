// Polls the Dream Singles members page for the unread letter count and
// forwards increments to the background service worker as notifications.

(() => {
  if (window.__dsnLettersWatcherActive) return;
  window.__dsnLettersWatcherActive = true;

  const POLL_INTERVAL_MS = 15_000;
  const STORAGE_KEY = "dsn:lettersLastCount";

  function readCount(docLike) {
    const container = (docLike || document).querySelector(".col-sm-6.pl10.pr0");
    if (!container) return null;
    const link = container.querySelector('a[href*="/messaging/inbox"]');
    if (!link) return null;
    const badge = link.querySelector(".total-count.has-new");
    if (!badge) return 0;
    const n = parseInt((badge.textContent || "").trim(), 10);
    return Number.isNaN(n) ? null : n;
  }

  function previousCount() {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw == null ? null : parseInt(raw, 10);
  }

  async function poll() {
    try {
      let count = readCount(document);
      if (count == null) {
        // Fallback: hit the members page directly to refresh counter.
        try {
          const res = await fetch(window.location.href, { credentials: "same-origin" });
          if (res.ok) {
            const html = await res.text();
            const parsed = new DOMParser().parseFromString(html, "text/html");
            count = readCount(parsed);
            // Also patch the visible DOM so other parts of the page stay in sync.
            const liveEl = document.querySelector(".col-sm-6.pl10.pr0");
            const freshEl = parsed.querySelector(".col-sm-6.pl10.pr0");
            if (liveEl && freshEl) liveEl.innerHTML = freshEl.innerHTML;
          }
        } catch (_) {}
      }
      if (count == null) return;

      const prev = previousCount();
      if (prev == null || count > prev) {
        if (count > 0) {
          chrome.runtime.sendMessage({
            type: "notificationLetters",
            title: "New Letters",
            message: `You have new letters: ${count}`,
            count
          });
        }
      }
      localStorage.setItem(STORAGE_KEY, String(count));
    } catch (_) {}
  }

  // Initial delayed poll + periodic refresh.
  setTimeout(poll, 2_000);
  setInterval(poll, POLL_INTERVAL_MS);

  // Reset baseline when the user focuses the tab so a single pre-existing
  // letter doesn't re-notify, but we still re-detect increments.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      setTimeout(poll, 500);
    }
  });
})();
