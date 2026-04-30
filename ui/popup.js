const TOGGLES = ["enableNotifications", "enableTTS", "enableTelegram", "enableFavicon"];

function timeAgo(ts) {
  if (!ts) return "—";
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

function setStatus(id, text, cls) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.remove("status-ok", "status-warn", "status-err");
  if (cls) el.classList.add(cls);
}

async function loadState() {
  const keys = [
    ...TOGGLES,
    "botToken",
    "chatId",
    "userName",
    "dsn:wsStatus",
    "dsn:lastInvitePoll",
    "dsn:lastLetterPoll"
  ];
  const s = await chrome.storage.local.get(keys);
  for (const id of TOGGLES) {
    const el = document.getElementById(id);
    if (el) el.checked = s[id] !== false;
  }
  const name = s.userName ? ` — hello, ${s.userName}` : "";
  document.getElementById("statusLine").textContent = `Ready${name}`;

  const telegramBtn = document.getElementById("testTelegram");
  if (!s.botToken || !s.chatId) {
    telegramBtn.disabled = true;
    telegramBtn.title = "Set bot token and chat id in Settings first";
  }

  // WS status
  const ws = s["dsn:wsStatus"];
  if (!ws) {
    setStatus("statusWs", "no data — open dream-singles.com /members/", "status-warn");
  } else {
    const stateLabel = `${ws.state}${ws.extra ? " (" + ws.extra + ")" : ""} · ${timeAgo(ws.at)}`;
    const cls = ws.state === "connected" ? "status-ok"
      : (ws.state === "connecting" || ws.state === "authenticating") ? "status-warn"
      : "status-err";
    setStatus("statusWs", stateLabel, cls);
  }

  // Invite poll
  const inv = s["dsn:lastInvitePoll"];
  if (!inv) setStatus("statusInvites", "no poll yet", "status-warn");
  else setStatus("statusInvites", `${inv.count} invite(s) · ${timeAgo(inv.at)}`,
                 inv.count > 0 ? "status-ok" : null);

  // Letter poll
  const ltr = s["dsn:lastLetterPoll"];
  if (!ltr) setStatus("statusLetters", "no poll yet", "status-warn");
  else setStatus("statusLetters",
                 `${ltr.count} new (prev ${ltr.previous ?? "n/a"}) · ${timeAgo(ltr.at)}`,
                 ltr.count > 0 ? "status-ok" : null);

  // OS notification permission
  try {
    const level = await chrome.notifications.getPermissionLevel();
    if (level === "granted") setStatus("statusOS", "granted", "status-ok");
    else setStatus("statusOS", level, "status-err");
  } catch (e) {
    setStatus("statusOS", "unknown", "status-warn");
  }
}

function bindToggles() {
  for (const id of TOGGLES) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener("change", () => {
      chrome.storage.local.set({ [id]: el.checked });
    });
  }
}

function bindButtons() {
  document.getElementById("testNotif").addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({ type: "testDesktopNotification" });
    showResult(res);
  });
  document.getElementById("testTTS").addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({
      type: "playTTS",
      text: "Dream Singles Notifier voice test"
    });
    showResult(res);
  });
  document.getElementById("testTelegram").addEventListener("click", async () => {
    const { botToken = "", chatId = "" } = await chrome.storage.local.get(["botToken", "chatId"]);
    const res = await chrome.runtime.sendMessage({ type: "testTelegram", botToken, chatId });
    showResult(res);
  });
  document.getElementById("openOptions").addEventListener("click", (ev) => {
    ev.preventDefault();
    chrome.runtime.openOptionsPage();
  });
}

function showResult(res) {
  const el = document.getElementById("testResult");
  if (!res) { el.textContent = "No response"; return; }
  el.textContent = res.ok ? "OK" : `Error: ${res.error || "unknown"}`;
  el.style.color = res.ok ? "inherit" : "#c33";
  setTimeout(() => { el.textContent = ""; }, 4000);
}

loadState();
bindToggles();
bindButtons();
