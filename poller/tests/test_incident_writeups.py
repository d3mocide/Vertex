"""Which radio incidents get an AI write-up, when it is rewritten, and how it reaches the feed."""
import asyncio
import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import incident_writeups as iw

NOW = datetime(2026, 1, 15, 20, 0, tzinfo=timezone.utc)


def incident(**kw):
    base = {"id": "a", "category": "crash", "severity": 4, "call_count": 4,
            "last_seen": (NOW - timedelta(minutes=10)).isoformat()}
    return {**base, **kw}


def item(calls=4, severity=4, quiet_min=10):
    return {"severity": severity, "call_count": calls, "last_seen": (NOW - timedelta(minutes=quiet_min)).isoformat()}


def saved(calls=4, age_min=10):
    return {"text": "x", "call_count": calls, "ts": (NOW - timedelta(minutes=age_min)).isoformat()}


def test_eligible():
    assert iw.eligible(incident(), NOW)
    assert not iw.eligible(incident(call_count=1), NOW)
    assert not iw.eligible(incident(severity=2), NOW)
    assert not iw.eligible(incident(category="fire_alarm"), NOW)
    assert not iw.eligible(incident(last_seen=(NOW - timedelta(hours=25)).isoformat()), NOW)


def test_waits_for_the_opening_burst():
    assert iw.next_due({"a": item(quiet_min=1)}, {}, NOW) is None
    assert iw.next_due({"a": item(quiet_min=2)}, {}, NOW) == "a"


def test_most_severe_first():
    assert iw.next_due({"a": item(severity=3, quiet_min=3), "b": item(severity=5)}, {}, NOW) == "b"


def test_rewritten_only_for_new_calls_and_not_too_often():
    assert iw.next_due({"a": item(calls=4)}, {"a": saved(calls=4)}, NOW) is None
    assert iw.next_due({"a": item(calls=6)}, {"a": saved(calls=4, age_min=2)}, NOW) is None
    assert iw.next_due({"a": item(calls=6)}, {"a": saved(calls=4, age_min=6)}, NOW) == "a"


def test_failed_incident_does_not_block_the_rest():
    assert iw.next_due({"a": item(severity=5), "b": item()}, {}, NOW, skip={"a"}) == "b"


def test_prompt_is_in_time_order_and_local_time():
    calls = [SimpleNamespace(ts=NOW - timedelta(minutes=1), tag="Ops", text="second"),
             SimpleNamespace(ts=NOW - timedelta(minutes=5), tag="Dispatch", text="first")]
    built = iw.input_for(SimpleNamespace(calls=calls), incident())
    assert iw.user_prompt(built, timezone(timedelta(hours=-8))) == "[11:55] (Dispatch) first\n[11:59] (Ops) second"


def test_clean_answer():
    assert iw.clean_answer("<think>hmm</think>\n Engine 1 responded. ") == "Engine 1 responded."
    assert iw.clean_answer(None) == ""


def test_attach_publishes_stored_text_and_queues_eligible_incidents():
    class Redis:
        def __init__(self):
            self.data = {iw.text_key("b"): json.dumps(saved(calls=3))}

        async def set(self, key, value, ex=None):
            self.data[key] = value

        async def mget(self, keys):
            return [self.data.get(k) for k in keys]

    published = [incident(id="a"), incident(id="b", category="medical")]
    objects = [SimpleNamespace(calls=[SimpleNamespace(ts=NOW, tag="t", text="hello")], to_dict=lambda d=d: d)
               for d in published]
    r = Redis()
    asyncio.run(iw.attach(r, objects, published, NOW))
    assert list(json.loads(r.data[iw.INPUT_KEY])) == ["a"]
    assert "writeup" not in published[0]
    assert published[1]["writeup"] == {"text": "x", "call_count": 3}
