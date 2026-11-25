#!/usr/bin/env python3
"""Stream Vercel function/platform logs → Telegram.

Usage:
  export VERCEL_TOKEN=...          # https://vercel.com/account/tokens
  export VERCEL_TEAM_ID=...        # optional
  export VERCEL_PROJECT_ID=...     # optional (from .vercel/project.json)
  # optional overrides:
  export TELEGRAM_BOT_TOKEN=...
  export TELEGRAM_CHAT_ID=...

  python3 vercel_logs_to_telegram.py            # poll once
  python3 vercel_logs_to_telegram.py --follow   # poll every 15s
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

TG_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN") or "5776327343:AAH7ehdXl5qNap_18jZaIPt6hQozWniwpY4"
TG_CHAT = os.environ.get("TELEGRAM_CHAT_ID") or "6192076871"
VC_TOKEN = os.environ.get("VERCEL_TOKEN", "")
PROJECT_JSON = Path.home() / "haxor-net" / ".vercel" / "project.json"


def project_ids() -> tuple[str, str]:
    org = os.environ.get("VERCEL_TEAM_ID", "") or os.environ.get("VERCEL_ORG_ID", "")
    proj = os.environ.get("VERCEL_PROJECT_ID", "")
    if PROJECT_JSON.exists():
        try:
            data = json.loads(PROJECT_JSON.read_text())
            org = org or data.get("orgId") or data.get("teamId") or ""
            proj = proj or data.get("projectId") or ""
        except Exception:
            pass
    return org, proj


def api(path: str, params: dict | None = None) -> Any:
    if not VC_TOKEN:
        raise SystemExit("VERCEL_TOKEN not set — create one at https://vercel.com/account/tokens")
    q = ""
    if params:
        from urllib.parse import urlencode

        q = "?" + urlencode(params)
    req = urllib.request.Request(
        f"https://api.vercel.com{path}{q}",
        headers={
            "Authorization": f"Bearer {VC_TOKEN}",
            "Content-Type": "application/json",
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode())


def send_tg(text: str) -> None:
    text = text[:3900]
    body = json.dumps(
        {
            "chat_id": TG_CHAT,
            "text": text,
            "disable_web_page_preview": True,
        }
    ).encode()
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{TG_TOKEN}/sendMessage",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            resp.read()
        print("TG ok")
    except Exception as e:
        print("TG fail", e)


def fetch_events() -> list[dict]:
    org, proj = project_ids()
    # Recent deployments → their build/function logs via events API is limited on Hobby.
    # Use /v2/events or deployments list + /v1/... log endpoints when available.
    events: list[dict] = []
    try:
        if org:
            data = api(f"/v2/events", {"teamId": org, "limit": "30"})
        else:
            data = api(f"/v2/events", {"limit": "30"})
        if isinstance(data, list):
            events = data
        elif isinstance(data, dict):
            events = data.get("events") or data.get("data") or []
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:500]
        events = [{"error": f"events_api {e.code}", "detail": detail}]
    except Exception as e:
        events = [{"error": str(e)}]

    # Fallback: list latest deployment for status ping
    if not events or any("error" in e for e in events):
        try:
            qs = {"limit": "5", "target": "production"}
            if org:
                qs["teamId"] = org
            if proj:
                qs["projectId"] = proj
            deps = api("/v6/deployments", qs)
            items = deps.get("deployments") or []
            for d in items[:3]:
                events.append(
                    {
                        "type": "deployment",
                        "payload": {
                            "id": d.get("uid") or d.get("id"),
                            "name": d.get("name"),
                            "state": d.get("state"),
                            "url": d.get("url"),
                            "created": d.get("created"),
                        },
                    }
                )
        except Exception as e:
            events.append({"error": f"deployments {e}"})
    return events


def format_events(events: list[dict]) -> str:
    lines = [f"📋 <b>Vercel events</b> {time.strftime('%Y-%m-%d %H:%M:%S')}"]
    for e in events[:20]:
        typ = e.get("type") or e.get("error") or "event"
        payload = e.get("payload") or e.get("detail") or e
        if isinstance(payload, dict):
            # keep short
            keys = ("id", "name", "state", "url", "created", "projectId", "type", "message", "error")
            short = {k: payload.get(k) for k in keys if k in payload}
            if not short:
                short = {k: payload.get(k) for k in list(payload)[:6]}
            body = json.dumps(short, ensure_ascii=False)
        else:
            body = str(payload)[:300]
        lines.append(f"• <code>{typ}</code> {body[:400]}")
    return "\n".join(lines)


def main() -> None:
    follow = "--follow" in sys.argv
    if not VC_TOKEN:
        # still allow drain-only mode note
        print("VERCEL_TOKEN missing — cannot pull platform logs.")
        print("Function→Telegram still works on SSRF/exfil without this script.")
        print("Set VERCEL_TOKEN to enable this poller.")
        if not follow:
            sys.exit(1)
    print(f"project={project_ids()} follow={follow} tg_chat={TG_CHAT}")
    while True:
        try:
            events = fetch_events()
            send_tg(format_events(events))
        except Exception as e:
            send_tg(f"⚠️ vercel_logs_to_telegram error: {e}")
        if not follow:
            break
        time.sleep(15)


if __name__ == "__main__":
    main()
