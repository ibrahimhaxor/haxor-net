// Blind SSRF / callback collector for authorized MSport testing.
// Logs every hit to Vercel function logs (dashboard → Deployments → [latest] → Functions).
// Unique path: /ssrf/<marker>  e.g. /ssrf/kyc-url-20261125

const { sendTelegram } = require("./tg");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return (req.headers["x-real-ip"] || (req.socket && req.socket.remoteAddress) || "unknown").replace("::ffff:", "");
}

async function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return "";
  const chunks = [];
  let size = 0;
  return new Promise((resolve) => {
    req.on("data", (c) => {
      size += c.length;
      if (size > 1_000_000) {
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

module.exports = async function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const marker = (url.pathname.replace(/^\/ssrf\/?/, "") || url.searchParams.get("m") || "default").slice(0, 120);
  const body = await readBody(req);

  const hit = {
    ts: new Date().toISOString(),
    event: "SSRF_HIT",
    marker,
    method: req.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    ip: clientIp(req),
    host: req.headers.host || "",
    headers: { ...req.headers },
    bodyPreview: body.slice(0, 4000),
    bodyLen: body.length,
    vercel: {
      region: process.env.VERCEL_REGION || "",
      depl: process.env.VERCEL_DEPLOYMENT_ID || "",
    },
  };

  // One-line log → Vercel dashboard Functions logs
  console.log(JSON.stringify(hit));

  // Push every SSRF callback to Telegram immediately
  const tgLines = [
    "🚨 <b>SSRF_HIT</b> " + hit.ts,
    "marker: <code>" + marker + "</code>",
    hit.method + " " + hit.path,
    "ip: " + hit.ip,
    "host: " + hit.host,
    "ua: " + (hit.headers["user-agent"] || "-"),
    "src: " + (hit.headers.referer || hit.headers.origin || "-"),
    "q: " + JSON.stringify(hit.query),
    "body: " + (hit.bodyPreview || "(empty)"),
  ];
  // fire-and-forget so response is not blocked
  sendTelegram(tgLines.join("\n")).catch(() => {});

  // Optional: if ?fmt=html return HTML (some SSRF fetchers render previews)
  const wantsHtml = (url.searchParams.get("fmt") || "").toLowerCase() === "html";
  const wantsImage = (url.searchParams.get("fmt") || "").toLowerCase() === "img";

  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("X-SSRF-Collector", "haxor-net");

  if (wantsImage) {
    res.setHeader("Content-Type", "image/png");
    return res.status(200).send(PNG);
  }

  if (wantsHtml) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res
      .status(200)
      .send(
        `<!doctype html><meta charset="utf-8"><title>ok</title><pre>` +
          JSON.stringify(hit, null, 2).replace(/</g, "&lt;") +
          `</pre>`
      );
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  // Echo minimal ack — full details are in Vercel logs
  return res.status(200).json({
    ok: true,
    marker,
    ts: hit.ts,
    ip: hit.ip,
    method: hit.method,
    seen: true,
    note: "Full headers/body in Vercel Functions logs",
  });
};
