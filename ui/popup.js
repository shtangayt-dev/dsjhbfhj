const TOGGLES = ["enableNotifications", "enableTTS", "enableTelegram", "enableFavicon"];

async function loadState() {
  const s = await chrome.storage.local.get([...TOGGLES, "botToken", "chatId", "userName"]);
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
