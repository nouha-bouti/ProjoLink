from datetime import datetime, timedelta, timezone

from app.services.incidents import IncidentFilter
from app.services.stats import _merge, _overlap_min

T0 = datetime(2026, 12, 2, 8, 0, tzinfo=timezone.utc)


def h(hours: float) -> datetime:
    return T0 + timedelta(hours=hours)


def test_overlapping_faults_of_one_room_are_counted_once():
    assert _merge([(h(0), h(2)), (h(1), h(3)), (h(5), h(6))]) == [(h(0), h(3)), (h(5), h(6))]


def test_overlap_minutes():
    assert _overlap_min(h(0), h(2), h(1), h(4)) == 60
    assert _overlap_min(h(0), h(1), h(2), h(3)) == 0


class Item:
    def __init__(self, minutes):
        self.duration_min = minutes


def test_duration_filter():
    items = [Item(1), Item(5), Item(6), Item(120)]
    assert [i.duration_min for i in IncidentFilter(duration="short").keep(items)] == [1, 5]
    assert [i.duration_min for i in IncidentFilter(duration="long").keep(items)] == [6, 120]
    assert len(IncidentFilter().keep(items)) == 4
