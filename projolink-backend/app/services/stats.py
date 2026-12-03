from collections import Counter, defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import csv
import io

from app.core.config import settings
from app.core.security import utcnow
from app.models import Incident, RoomEvent, User
from app.repositories import IncidentRepository, RoomEventRepository, RoomRepository, SettingsRepository
from app.schemas.monitoring import StatsOut, StatsPoint
from app.services.audit import audit
from app.services.base import Service
from app.services.serializers import FAULT_LABELS

TZ = ZoneInfo(settings.APP_TIMEZONE)
RANGES = {"7d": (7, "day"), "30d": (30, "day"), "semester": (16 * 7, "week")}
# Faults that stop projection for the teacher (an Internet drop keeps local casting alive).
INTERRUPTING = {"projector_not_answering", "gateway_offline"}
# A session "succeeds first try" when no projector/gateway fault touches its first minutes.
FIRST_TRY_WINDOW = timedelta(minutes=10)


def _overlap_min(a0: datetime, a1: datetime, b0: datetime, b1: datetime) -> float:
    return max(0.0, (min(a1, b1) - max(a0, b0)).total_seconds() / 60)


def _merge(spans: list[tuple[datetime, datetime]]) -> list[tuple[datetime, datetime]]:
    """Merge overlapping time spans (one room can have two faults at once)."""
    out: list[tuple[datetime, datetime]] = []
    for s, e in sorted(spans):
        if out and s <= out[-1][1]:
            out[-1] = (out[-1][0], max(out[-1][1], e))
        else:
            out.append((s, e))
    return out


class StatsService(Service):
    async def compute(self, range_key: str = "7d", building: str | None = None, offset: int = 0) -> StatsOut:
        """
        offset=0 is the current period (ending now); offset=1 the period just before it, etc.
        The UI compares both to show the ↑/↓ trend badges.
        """
        days, bucket = RANGES.get(range_key, RANGES["7d"])
        now = utcnow()
        today_local = now.astimezone(TZ).replace(hour=0, minute=0, second=0, microsecond=0)
        current_start = (today_local - timedelta(days=days - 1)).astimezone(now.tzinfo)
        start = current_start - timedelta(days=days * offset)
        end = now if offset == 0 else start + timedelta(days=days)

        room_ids = await RoomRepository(self.db).active_ids(building)
        n_rooms = max(1, len(room_ids))

        incidents = await IncidentRepository(self.db).overlapping(room_ids, start, end)

        # Buckets
        step = timedelta(days=1 if bucket == "day" else 7)
        edges = []
        cur = start
        while cur < end:
            edges.append((cur, min(cur + step, end)))
            cur += step

        def clipped(inc: Incident) -> tuple[datetime, datetime]:
            return (max(inc.started_at, start), min(inc.resolved_at or now, end))

        # Downtime = minutes a room had at least one open fault (Wi-Fi interference = degraded, not down).
        per_room: dict[str, list[tuple[datetime, datetime]]] = defaultdict(list)
        internet_per_room: dict[str, list[tuple[datetime, datetime]]] = defaultdict(list)
        for inc in incidents:
            if inc.fault_type == "wifi_interference":
                continue
            per_room[inc.room_id].append(clipped(inc))
            if inc.fault_type == "internet_drop":
                internet_per_room[inc.room_id].append(clipped(inc))
        merged = [span for spans in per_room.values() for span in _merge(spans)]
        internet_merged = [span for spans in internet_per_room.values() for span in _merge(spans)]

        series: list[StatsPoint] = []
        total_down = 0.0
        total_capacity = 0.0
        for b0, b1 in edges:
            cap = (b1 - b0).total_seconds() / 60 * n_rooms
            down = sum(_overlap_min(s, e, b0, b1) for s, e in merged)
            count = sum(1 for i in incidents if b0 <= i.started_at < b1)
            total_down += down
            total_capacity += cap
            down_pct = round(100 * down / cap, 2) if cap else 0.0
            local = b0.astimezone(TZ)
            if bucket == "day":
                label = "Today" if local.date() == today_local.date() else local.strftime("%a %d")
            else:
                label = f"Wk {local.strftime('%d %b')}"
            series.append(StatsPoint(label=label, start=b0, uptime_pct=round(100 - down_pct, 2),
                                     downtime_pct=down_pct, incidents=count))

        internet_down = sum((e - s).total_seconds() for s, e in internet_merged) / 60
        in_range = [i for i in incidents if start <= i.started_at < end]
        resolved = [i for i in in_range if i.resolved_at]
        mttr = round(sum((i.resolved_at - i.started_at).total_seconds() for i in resolved) / 60 / len(resolved), 1) if resolved else None
        detect = round(sum((i.detected_at - i.started_at).total_seconds() for i in in_range) / len(in_range), 1) if in_range else None
        auto_pct = round(100 * sum(1 for i in resolved if i.resolution == "auto") / len(resolved), 1) if resolved else None
        interruptions = sum(1 for i in in_range if i.fault_type in INTERRUPTING)
        worst = Counter(i.room_id for i in in_range).most_common(5)

        # ---- Before vs After banner -------------------------------------------------
        session_starts = await RoomEventRepository(self.db).session_starts(room_ids, start, end)
        blocking: dict[str, list[tuple[datetime, datetime]]] = defaultdict(list)
        for inc in incidents:
            if inc.fault_type in INTERRUPTING:
                blocking[inc.room_id].append((inc.started_at, inc.resolved_at or now))

        def first_try_ok(ev: RoomEvent) -> bool:
            w0, w1 = ev.at, ev.at + FIRST_TRY_WINDOW
            return not any(s < w1 and e > w0 for s, e in blocking.get(ev.room_id, []))

        ok_sessions = sum(1 for ev in session_starts if first_try_ok(ev))
        image_times = [ev.image_ready_sec for ev in session_starts if ev.image_ready_sec is not None]
        cfg = await SettingsRepository(self.db).get(1)

        return StatsOut(
            range=range_key,
            scope=(building or "ALL").upper(),
            rooms=len(room_ids),
            uptime_pct=round(100 - (100 * total_down / total_capacity if total_capacity else 0), 2),
            internet_uptime_pct=round(100 - (100 * internet_down / total_capacity if total_capacity else 0), 2),
            incidents=len(in_range),
            interruptions=interruptions,
            interruptions_per_week=round(interruptions / (days / 7), 2),
            mttr_min=mttr,
            avg_detect_sec=detect,
            auto_recovered_pct=auto_pct,
            series=series,
            by_fault_type={FAULT_LABELS[k]: v for k, v in Counter(i.fault_type for i in in_range).items()},
            worst_rooms=[{"roomId": r, "incidents": c} for r, c in worst],
            sessions=len(session_starts),
            first_image_min=round(sum(image_times) / len(image_times) / 60, 1) if image_times else None,
            first_try_pct=round(100 * ok_sessions / len(session_starts), 1) if session_starts else None,
            baseline_first_image_min=float(cfg.baseline_first_image_min) if cfg else None,
            baseline_first_try_pct=float(cfg.baseline_first_try_pct) if cfg else None,
            baseline_note=cfg.baseline_note if cfg else None,
        )

    async def export_csv(self, me: User, range_key: str, building: str | None) -> str:
        s = await self.compute(range_key, building)
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["Period", "Uptime %", "Downtime %", "Incidents"])
        for p in s.series:
            w.writerow([p.label, p.uptime_pct, p.downtime_pct, p.incidents])
        w.writerow([])
        w.writerow(["Overall uptime %", s.uptime_pct])
        w.writerow(["MTTR (min)", s.mttr_min])
        w.writerow(["Avg detection (s)", s.avg_detect_sec])
        audit(self.db, me, f"Exported statistics report ({range_key}, {s.scope})", "ALL")
        await self.db.commit()
        return buf.getvalue()
