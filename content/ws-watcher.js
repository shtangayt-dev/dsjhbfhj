// Connects to wss://ws.dream-singles.com/ws from the page's session so that
// cookies/auth apply, authenticates with the JWT, and forwards chat-invite
// notifications to the background service worker.
//
// Also broadcasts WebSocket liveness events on `window` for favicon.js.

(() => {
  if (window.__dsnWsWatcherActive) return;
  window.__dsnWsWatcherActive = true;

  const WS_URL = "wss://ws.dream-singles.com/ws";
  const JWT_URL = "/members/jwtToken";

  const RECONNECT_MIN_DELAY_MS = 2_000;
  const RECONNECT_MAX_DELAY_MS = 60_000;
  const PING_INTERVAL_MS = 5_000;
  const INVITES_INTERVAL_MS = 6_000;
  const AUTH_TIMEOUT_MS = 30_000;
  const CYCLE_LIFETIME_MS = 15 * 60_000;

  let ws = null;
  let pingTimer = null;
  let invitesTimer = null;
  let authTimeoutTimer = null;
  let lifetimeTimer = null;
  let reconnectDelay = RECONNECT_MIN_DELAY_MS;
  let lastSeenInvites = new Set();
  let userName = "";

  function log(...args) {
    try { console.log("%c[DSN ws]", "color:#c71585", ...args); } catch (_) {}
  }
  function logErr(...args) {
    try { console.warn("%c[DSN ws]", "color:#c71585", ...args); } catch (_) {}
  }

  function setStatus(state, extra) {
    chrome.storage.local.set({
      "dsn:wsStatus": { state, extra: extra || null, at: Date.now() }
    }).catch(() => {});
  }

  function emitLive() {
    window.dispatchEvent(new CustomEvent("dsn:ws-ping"));
  }

  function clearTimers() {
    clearInterval(pingTimer); pingTimer = null;
    clearInterval(invitesTimer); invitesTimer = null;
    clearTimeout(authTimeoutTimer); authTimeoutTimer = null;
    clearTimeout(lifetimeTimer); lifetimeTimer = null;
  }

  function closeSocket() {
    if (!ws) return;
    try {
      ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch (_) {}
    ws = null;
  }

  function cleanupCycle() {
    clearTimers();
    closeSocket();
  }

  function scheduleReconnect(reason) {
    cleanupCycle();
    const delay = reconnectDelay;
    reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_DELAY_MS);
    log("scheduling reconnect in", delay, "ms:", reason);
    setTimeout(connect, delay);
  }

  function sendJson(payload) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send(JSON.stringify(payload)); } catch (_) {}
  }

  function extractUserName() {
    try {
      const el = document.querySelector(".userbox .profile-name, .user-name, .username, .my-profile-name");
      if (el && el.textContent) return el.textContent.trim();
      const meta = document.querySelector('meta[name="dream-username"]');
      if (meta && meta.content) return meta.content.trim();
    } catch (_) {}
    return "";
  }

  function handleChatInvites(invites) {
    const fresh = [];
    for (const inv of invites) {
      const userId = inv?.user?.id;
      if (userId && !lastSeenInvites.has(userId)) {
        lastSeenInvites.add(userId);
        fresh.push(inv);
      }
    }
    log("handleChatInvites: total=", invites.length, "fresh=", fresh.length);
    if (fresh.length === 0) return;
    // Cap memory
    if (lastSeenInvites.size > 200) {
      lastSeenInvites = new Set([...lastSeenInvites].slice(-100));
    }

    const items = fresh.map(inv => ({
      title: inv?.user?.displayname || "Unknown User",
      message: `ID: ${inv?.user?.id ?? "?"}`
    }));
    const whoList = items.map(i => i.title).join(", and ");
    const greet = userName ? `${userName}, ` : "";

    chrome.runtime.sendMessage({
      type: "notificationChat",
      title: `${greet}New Chat Invite`.trim(),
      message: `You have new chat invites: ${items.length}`,
      items,
      speech: `${greet}You have chat invites from: ${whoList}`
    });
  }

  async function fetchJwt() {
    log("fetching JWT from", JWT_URL);
    const res = await fetch(JWT_URL, { credentials: "same-origin" });
    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get("Retry-After") || "60", 10);
      throw Object.assign(new Error("rate-limited"), { retryAfter });
    }
    if (!res.ok) throw new Error(`jwt http ${res.status}`);
    const text = (await res.text()).trim();
    log("JWT received, length=", text.length, "preview=", text.slice(0, 24) + "…");
    return text;
  }

  async function connect() {
    cleanupCycle();
    setStatus("connecting");
    log("connect()");
    userName = extractUserName() || userName;
    if (userName) chrome.runtime.sendMessage({ type: "setUserName", userName }).catch(() => {});

    let token;
    try {
      token = await fetchJwt();
    } catch (e) {
      const delay = e.retryAfter ? e.retryAfter * 1000 : reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_DELAY_MS);
      logErr("jwt fetch failed:", e.message, "retry in", delay);
      setStatus("jwt-failed", e.message);
      setTimeout(connect, delay);
      return;
    }

    try {
      ws = new WebSocket(WS_URL);
      log("WebSocket constructor ok, opening…");
    } catch (e) {
      logErr("ws ctor failed:", e.message);
      scheduleReconnect("ctor failed: " + e.message);
      return;
    }

    authTimeoutTimer = setTimeout(() => {
      logErr("auth timeout");
      scheduleReconnect("auth timeout");
    }, AUTH_TIMEOUT_MS);

    ws.addEventListener("open", () => {
      log("WS opened, sending auth");
      setStatus("authenticating");
      emitLive();
      sendJson({
        type: "auth",
        connection: "invite",
        subscribe_to: [
          "auth-response",
          "chat-invites-response",
          "chat-message",
          "chat-echo-message",
          "delete-invites-from"
        ],
        payload: token
      });
    });

    ws.addEventListener("message", (ev) => {
      emitLive();
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      log("WS message:", data.type, data);

      switch (data.type) {
        case "auth-response":
          clearTimeout(authTimeoutTimer);
          authTimeoutTimer = null;
          if (!data.success) {
            logErr("auth failed", data);
            setStatus("auth-failed", JSON.stringify(data).slice(0, 200));
            scheduleReconnect("auth failed");
            return;
          }
          log("auth success — starting ping & invites pollers");
          setStatus("connected");
          reconnectDelay = RECONNECT_MIN_DELAY_MS;
          pingTimer = setInterval(() => sendJson({ type: "ping" }), PING_INTERVAL_MS);
          invitesTimer = setInterval(() => sendJson({ type: "chat-invites" }), INVITES_INTERVAL_MS);
          // Re-cycle the WS periodically so stale connections don't silently drop.
          lifetimeTimer = setTimeout(() => scheduleReconnect("cycle lifetime"), CYCLE_LIFETIME_MS);
          break;
        case "chat-invites-response": {
          const invites = Array.isArray(data.payload) ? data.payload : [];
          log("chat-invites-response: count=", invites.length);
          chrome.storage.local.set({ "dsn:lastInvitePoll": { count: invites.length, at: Date.now() } }).catch(() => {});
          if (invites.length) handleChatInvites(invites);
          break;
        }
        case "chat-message":
        case "chat-echo-message":
          // Not turned into notifications in this extension (too chatty); live pings only.
          break;
        default:
          break;
      }
    });

    ws.addEventListener("close", (ev) => {
      logErr("WS close, code=", ev.code, "reason=", ev.reason);
      setStatus("closed", `code=${ev.code}`);
      scheduleReconnect("socket close");
    });
    ws.addEventListener("error", (ev) => {
      logErr("WS error", ev);
      setStatus("error");
      scheduleReconnect("socket error");
    });
  }

  // Reset invite dedupe if tab is hidden for a long time and the user is
  // likely to want re-notification once they come back.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      // reset so that any still-pending invite re-notifies
      lastSeenInvites = new Set();
    }
  });

  // Stop WS work when the page is unloaded — Chrome will do it anyway but it
  // avoids noisy reconnect logs.
  window.addEventListener("pagehide", cleanupCycle);

  connect();
})();
