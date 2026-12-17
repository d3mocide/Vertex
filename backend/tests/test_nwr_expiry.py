"""Weather-radio alerts that have ended are not shown, even when the stored list is stale."""
from datetime import datetime, timedelta, timezone

from routers.nwr import current


def _in(delta):
    return (datetime.now(timezone.utc) + delta).isoformat()


def test_current_drops_ended_alerts_and_keeps_the_rest():
    items = [
        {"event": "Winter Storm Warning", "expires": _in(timedelta(days=-5))},
        {"event": "Flood Watch", "expires": _in(timedelta(hours=2))},
        {"event": "Dense Fog Advisory", "expires": ""},
        {"event": "No end field"},
        {"event": "Bad end", "expires": "soon"},
    ]
    assert [i["event"] for i in current(items)] == ["Flood Watch", "Dense Fog Advisory", "No end field", "Bad end"]
