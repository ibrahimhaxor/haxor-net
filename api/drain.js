// Vercel Log Drain receiver → Telegram.
// Configure in Vercel: Project Settings → Log Drains → POST https://<domain>/api/drain
// (Pro/Enterprise; Hobby has no log drains — SSRF/exfil still push via function code.)
const { sendTelegram } = require("./tg");
const { sendSlack } = require("./slack");

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return "";
  const chunks = [];
  let size = 0;
  return new Promise((resolve) => {
    req.on("data", (c) => {
      size += c.length;
      if (size > 2_000_000) {
        req.destroy();
        resolve("[truncated]");
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function summarizeDrain(payload) {
  // Vercel log drain: JSON array of { id, source, level, message, ... } or NDJSON
  let rows = [];
  try {
    const parsed = JSON.parse(payload);
    rows = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    rows = payload
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return { message: l };
        }
      });
  }

  const lines = rows.slice(0, 30).map((r) => {
    const lvl = (r.level || r.severity || "info").toString().toUpperCase();
    const src = r.source || r.kind || r.function || "log";
    const msg = (r.message || r.text || JSON.stringify(r)).toString().replace(/\s+/g, " ");
    return `[${lvl}] ${src}: ${msg.slice(0, 400)}`;
  });

  const head = `🧾 <b>Vercel Log Drain</b>  n=${rows.length}  ${new Date().toISOString()}`;
  return head + "\n" + lines.join("\n");
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method === "OPTIONS") return res.status(204).end();

  const body = await readBody(req);
  console.log("DRAIN", body.slice(0, 5000));

  const text = body ? summarizeDrain(body) : " empty drain ping";
  const tg = await sendTelegram(text);
  const sl = await sendSlack(text.replace(/<\/?b>/g, "").replace(/<code>|<\/code>/g, "`"));

  return res.status(200).json({
    ok: true,
    forwarded: tg.ok,
    slack: sl.ok,
    rows: body ? body.length : 0,
  });
};
