const TOGGLES = ["enableNotifications", "enableTTS", "enableTelegram", "enableFavicon"];
const TEXT_FIELDS = ["botToken", "chatId"];
const NUM_FIELDS = ["ttsRate", "ttsPitch", "ttsVolume"];
const SELECT_FIELDS = ["ttsVoice"];

async function loadState() {
  const keys = [...TOGGLES, ...TEXT_FIELDS, ...NUM_FIELDS, ...SELECT_FIELDS];
  const s = await chrome.storage.local.get(keys);
  for (const id of TOGGLES) {
    const el = document.getElementById(id);
    if (el) el.checked = s[id] !== false;
  }
  for (const id of TEXT_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.value = s[id] || "";
  }
  for (const id of NUM_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.value = s[id] ?? (id === "ttsVolume" ? 1.0 : 1.0);
  }
  const { voices } = await chrome.runtime.sendMessage({ type: "getVoices" });
  const select = document.getElementById("ttsVoice");
  select.innerHTML = '<option value="">System default</option>';
  (voices || []).forEach(v => {
    const opt = document.createElement("option");
    opt.value = v.voiceName || "";
    opt.textContent = `${v.voiceName || "(unnamed)"} — ${v.lang || ""}`;
    if (s.ttsVoice && s.ttsVoice === v.voiceName) opt.selected = true;
    select.appendChild(opt);
  });
}

function persist(key, value) {
  chrome.storage.local.set({ [key]: value });
  flash("Saved");
}

function bindInputs() {
  for (const id of TOGGLES) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => persist(id, el.checked));
  }
  for (const id of TEXT_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => persist(id, el.value.trim()));
  }
  for (const id of NUM_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => persist(id, parseFloat(el.value) || 1.0));
  }
  for (const id of SELECT_FIELDS) {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => persist(id, el.value));
  }
}

function bindButtons() {
  document.getElementById("testTTS").addEventListener("click", async () => {
    const res = await chrome.runtime.sendMessage({
      type: "playTTS",
      text: "Dream Singles Notifier voice test"
    });
    flash(res?.ok ? "Playing…" : `Error: ${res?.error || "unknown"}`);
  });
  document.getElementById("testTelegram").addEventListener("click", async () => {
    const { botToken = "", chatId = "" } = await chrome.storage.local.get(["botToken", "chatId"]);
    if (!botToken || !chatId) {
      flash("Fill in bot token and chat id first");
      return;
    }
    const res = await chrome.runtime.sendMessage({ type: "testTelegram", botToken, chatId });
    flash(res?.ok ? "Telegram message sent" : `Error: ${res?.error || "unknown"}`);
  });
}

let flashTimer = null;
function flash(text) {
  const el = document.getElementById("saveStatus");
  el.textContent = text;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { el.textContent = ""; }, 3000);
}

loadState();
bindInputs();
bindButtons();
