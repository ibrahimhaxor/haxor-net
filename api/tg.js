// Telegram notifier — env overrides, fallback to project defaults.
const DEFAULT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "5776327343:AAH7ehdXl5qNap_18jZaIPt6hQozWniwpY4";
const DEFAULT_CHAT = process.env.TELEGRAM_CHAT_ID || "6192076871";

function truncate(s, n = 3500) {
  s = String(s == null ? "" : s);
  return s.length > n ? s.slice(0, n) + "\n…[truncated]" : s;
}

async function sendTelegram(text, opts = {}) {
  const token = opts.token || DEFAULT_TOKEN;
  const chatId = opts.chatId || DEFAULT_CHAT;
  if (!token || !chatId) return { ok: false, error: "missing_token" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: truncate(text, 3900),
        disable_web_page_preview: true,
        parse_mode: opts.parseMode || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: !!data.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

module.exports = { sendTelegram, truncate, DEFAULT_TOKEN, DEFAULT_CHAT };
