# Dream Singles Notifier

A Chromium browser extension (Manifest V3) that surfaces real-time notifications
for **[dream-singles.com](https://www.dream-singles.com/)**:

- 🔔 Desktop notifications for new **chat invites** (via the site's
  `wss://ws.dream-singles.com/ws` WebSocket).
- ✉️ Desktop notifications for new **letters** in the members inbox.
- 🟢 Favicon indicator — green bell when the WebSocket is live, grey bell when
  it's disconnected.
- 🗣️ Optional **Text-to-Speech** announcements via `chrome.tts`.
- 💬 Optional **Telegram relay** — mirror every notification to a Telegram chat
  through your own bot.

It is a notification-focused trim of the existing `DreamAuto` extension — all
bot/auto-reply automation has been removed.

## Install (Load unpacked)

1. Clone this repo (or download `dream-singles-notifier.zip` from a release and
   unzip it).
2. Open `chrome://extensions` in Chrome / Edge / Brave.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the repo folder (the one containing
   `manifest.json`).
5. Log in to [dream-singles.com](https://www.dream-singles.com/login) in the
   same browser.

The first time Chrome asks to "Allow notifications from this extension" —
approve it, otherwise the desktop notifications won't pop.

## Configuration

Click the pink bell icon in the toolbar to toggle individual features, or open
**Settings…** to configure:

- **Text-to-Speech**: voice, rate, pitch, volume. Voices come from the OS
  (Chrome TTS). Test button plays a sample.
- **Telegram relay**: paste a bot token from
  [@BotFather](https://t.me/BotFather) and the target chat id. Use the **Send
  test message** button to verify delivery.

Nothing is sent anywhere other than to `api.telegram.org` (only if you enable
the Telegram relay yourself) and to the Dream Singles domain itself.

## How it works

- `content/ws-watcher.js` — content script on `/members/*` pages. Fetches the
  JWT via `/members/jwtToken` (same-origin, uses your session cookies), opens
  `wss://ws.dream-singles.com/ws`, subscribes to `chat-invites-response`, and
  forwards new invites to the background service worker.
- `content/letters-watcher.js` — polls the unread letter counter in the
  members-area sidebar every 15 s and fires a notification when it grows.
- `content/favicon.js` — replaces the page favicon with a green/grey bell
  based on recent WebSocket activity.
- `background.js` — service worker that owns `chrome.notifications`,
  `chrome.tts` and the Telegram HTTP relay.
- `ui/popup.html` / `ui/options.html` — toggles and settings.

## File tree

```
.
├── manifest.json
├── background.js
├── content/
│   ├── ws-watcher.js
│   ├── letters-watcher.js
│   └── favicon.js
├── ui/
│   ├── popup.html / popup.css / popup.js
│   └── options.html / options.css / options.js
├── images/
│   ├── icon.svg
│   └── icon-{16,32,48,128}.png
└── README.md
```

## Packaging a release zip

```bash
cd /path/to/dream-singles-notifier
zip -r dream-singles-notifier.zip . \
  -x "*.git*" "*.md" "node_modules/*" "dream-singles-notifier.zip"
```

Then upload the zip to Chrome Web Store developer dashboard, or share it with
users who will `chrome://extensions` → **Load unpacked**.

## Privacy

The extension does **not** collect analytics. The only network endpoints it
contacts are:

- `https://www.dream-singles.com/*` and `wss://ws.dream-singles.com/*` — the
  site you're already logged into.
- `https://api.telegram.org/*` — only when you enable the Telegram relay and
  only using the token + chat id you provide.

## License

MIT — see [LICENSE](LICENSE).
