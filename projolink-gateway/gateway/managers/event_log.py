"""
Local event memory (TP1 objective 4): every state change, command and broker loss is
appended to var/events.jsonl, so a technician can read what happened on the box even when
the broker or the campus network was down.

    tail -f var/events.jsonl
    python -m gateway --events      # last 30 events, readable
"""

from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path


class EventLog:
    def __init__(self, path: Path, keep: int = 1000):
        self.path = path
        self.keep = keep
        self._lock = threading.Lock()
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def add(self, kind: str, title: str, **data) -> dict:
        event = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "kind": kind, "title": title, **data}
        with self._lock:
            with self.path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(event, ensure_ascii=False) + "\n")
            self._trim()
        return event

    def recent(self, n: int = 30) -> list[dict]:
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()[-n:]
        except OSError:
            return []
        out = []
        for line in lines:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return out

    def _trim(self) -> None:
        # Cheap rotation: only rewrite when the file is twice the limit (SD cards dislike writes).
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()
        except OSError:
            return
        if len(lines) > 2 * self.keep:
            self.path.write_text("\n".join(lines[-self.keep:]) + "\n", encoding="utf-8")
