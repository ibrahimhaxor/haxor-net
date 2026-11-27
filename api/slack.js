// Slack incoming-webhook notifier — env only (no secrets in repo).
const DEFAULT_WEBHOOK = process.env.SLACK_WEBHOOK_URL || "";

function truncate(s, n = 3500) {
  s = String(s == null ? "" : s);
  return s.length > n ? s.slice(0, n) + "\n…[truncated]" : s;
}

async function sendSlack(text, opts = {}) {
  const webhook = opts.webhook || DEFAULT_WEBHOOK;
  if (!webhook || !webhook.includes("hooks.slack.com/services/")) {
    return { ok: false, error: "missing_webhook" };
  }
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: truncate(text, opts.max || 3900),
        ...(opts.channel ? { channel: opts.channel } : {}),
      }),
    });
    const raw = await res.text();
    return { ok: res.ok, status: res.status, raw: raw.slice(0, 200) };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

module.exports = { sendSlack, truncate, DEFAULT_WEBHOOK };
