// Dream Singles Notifier — MV3 service worker
// Handles desktop notifications, TTS playback and Telegram relay for
// events emitted by the content scripts on dream-singles.com.

function log(...args) {
  try { console.log("%c[DSN bg]", "color:#c71585", ...args); } catch (_) {}
}
function logErr(...args) {
  try { console.warn("%c[DSN bg]", "color:#c71585", ...args); } catch (_) {}
}

const DEFAULTS = {
  enableNotifications: true,
  enableTTS: true,
  enableTelegram: false,
  enableFavicon: true,
  ttsVoice: "",
  ttsRate: 1.0,
  ttsVolume: 1.0,
  ttsPitch: 1.0,
  botToken: "",
  chatId: "",
  lettersCount: 0,
  userName: ""
};

const NOTIF_IDS = {
  chat: "dsn-chat-notification",
  letters: "dsn-letters-notification"
};

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const patch = {};
  for (const [k, v] of Object.entries(DEFAULTS)) {
    if (stored[k] === undefined) patch[k] = v;
  }
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
});

// ----- settings helpers --------------------------------------------------

async function getSettings() {
  const s = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...s };
}

// ----- notifications -----------------------------------------------------

async function showChatInvites(payload) {
  const s = await getSettings();
  log("showChatInvites:", payload, "enabled=", s.enableNotifications);
  if (!s.enableNotifications) {
    log("desktop notifications disabled in settings, skipping chat invite");
    return;
  }

  const items = (payload.items || []).map(i => ({
    title: i.title || "Unknown User",
    message: i.message || ""
  }));

  const title = payload.title || "New chat invite";
  const message = payload.message || `You have ${items.length} new chat invites`;

  chrome.notifications.clear(NOTIF_IDS.chat, () => {
    const opts = {
      type: items.length > 0 ? "list" : "basic",
      iconUrl: chrome.runtime.getURL("images/icon-128.png"),
      title,
      message,
      priority: 2,
      requireInteraction: true,
      silent: false
    };
    if (items.length > 0) opts.items = items;
    chrome.notifications.create(NOTIF_IDS.chat, opts, (id) => {
      if (chrome.runtime.lastError) {
        logErr("notifications.create chat error:", chrome.runtime.lastError.message);
      } else {
        log("notifications.create chat ok, id=", id);
      }
    });
  });

  const ids = items
    .map(i => parseInt((i.message || "").split(": ")[1], 10))
    .filter(n => !Number.isNaN(n));
  await chrome.storage.local.set({ lastChatInvites: [...new Set(ids)] });

  if (s.enableTTS) {
    const speech = payload.speech ||
      `${s.userName || "You"}, you have chat invites from: ${items.map(i => i.title).join(", and ")}`;
    playTTS(speech, s);
  }
  if (s.enableTelegram && s.botToken && s.chatId) {
    let body = `${title}\n${message}`;
    if (items.length) {
      body += "\n";
      for (const it of items) body += `\n• ${it.title}: ${it.message}`;
    }
    sendTelegramMessage(s.botToken, s.chatId, body).catch(() => {});
  }
}

async function showLetters(payload) {
  const s = await getSettings();
  log("showLetters:", payload, "enabled=", s.enableNotifications);
  if (!s.enableNotifications) {
    log("desktop notifications disabled in settings, skipping letters");
    return;
  }

  const title = payload.title || "New letters";
  const message = payload.message || `You have new letters: ${payload.count || 1}`;

  chrome.notifications.clear(NOTIF_IDS.letters, () => {
    chrome.notifications.create(NOTIF_IDS.letters, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("images/icon-128.png"),
      title,
      message,
      priority: 2,
      requireInteraction: true,
      silent: false
    }, (id) => {
      if (chrome.runtime.lastError) {
        logErr("notifications.create letters error:", chrome.runtime.lastError.message);
      } else {
        log("notifications.create letters ok, id=", id);
      }
    });
  });

  if (s.enableTTS) {
    const speech = payload.speech ||
      `${s.userName || "You"}, you have ${payload.count || 1} new letters`;
    playTTS(speech, s);
  }
  if (s.enableTelegram && s.botToken && s.chatId) {
    sendTelegramMessage(s.botToken, s.chatId, `${title}\n${message}`).catch(() => {});
  }
}

// ----- TTS ---------------------------------------------------------------

function playTTS(text, s) {
  if (!text) return;
  chrome.tts.stop();
  chrome.tts.speak(text, {
    voiceName: s.ttsVoice || undefined,
    rate: Number(s.ttsRate) || 1.0,
    pitch: Number(s.ttsPitch) || 1.0,
    volume: Number(s.ttsVolume) || 1.0,
    enqueue: false
  });
}

// ----- Telegram ----------------------------------------------------------

async function sendTelegramMessage(botToken, chatId, text) {
  const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.description || `HTTP ${res.status}`);
  }
  return data;
}

// ----- click handling ----------------------------------------------------

async function focusDreamTab(preferredPath) {
  const tabs = await chrome.tabs.query({ url: "https://www.dream-singles.com/*" });
  const path = preferredPath || "/members/";
  let target = tabs.find(t => t.url && t.url.includes("/members/messaging/inbox")) || tabs[0];
  if (!target) {
    target = await chrome.tabs.create({ url: `https://www.dream-singles.com${path}`, active: true });
  } else {
    await chrome.tabs.update(target.id, { active: true });
    await chrome.windows.update(target.windowId, { focused: true });
  }
  return target;
}

chrome.notifications.onClicked.addListener(async (id) => {
  chrome.notifications.clear(id);
  if (id === NOTIF_IDS.chat) {
    await focusDreamTab("/members/messaging/inbox");
  } else if (id === NOTIF_IDS.letters) {
    await focusDreamTab("/members/messaging/inbox");
  }
});

// ----- message router ----------------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case "notificationChat":
          await showChatInvites(msg);
          sendResponse({ ok: true });
          break;
        case "notificationLetters":
          await showLetters(msg);
          sendResponse({ ok: true });
          break;
        case "playTTS": {
          const s = await getSettings();
          if (s.enableTTS) playTTS(msg.text, s);
          sendResponse({ ok: true });
          break;
        }
        case "testTelegram": {
          try {
            await sendTelegramMessage(
              msg.botToken,
              msg.chatId,
              "Dream Singles Notifier: Telegram relay is set up ✅"
            );
            sendResponse({ ok: true });
          } catch (e) {
            sendResponse({ ok: false, error: String(e.message || e) });
          }
          break;
        }
        case "testDesktopNotification": {
          const level = await chrome.notifications.getPermissionLevel();
          log("getPermissionLevel:", level);
          if (level !== "granted") {
            sendResponse({
              ok: false,
              error: `OS-level notifications are ${level}. Allow them for Chrome in your OS settings.`
            });
            break;
          }
          chrome.notifications.create("dsn-test-notification", {
            type: "basic",
            iconUrl: chrome.runtime.getURL("images/icon-128.png"),
            title: "Dream Singles Notifier",
            message: "Test notification — looks good!",
            priority: 2,
            requireInteraction: false
          }, (id) => {
            if (chrome.runtime.lastError) {
              sendResponse({ ok: false, error: chrome.runtime.lastError.message });
            } else {
              sendResponse({ ok: true, id });
            }
          });
          break;
        }
        case "getVoices":
          chrome.tts.getVoices(voices => sendResponse({ voices }));
          break;
        case "setUserName":
          if (typeof msg.userName === "string") {
            await chrome.storage.local.set({ userName: msg.userName });
          }
          sendResponse({ ok: true });
          break;
        default:
          sendResponse({ ok: false, error: "unknown message" });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String(e.message || e) });
    }
  })();
  return true; // async
});
