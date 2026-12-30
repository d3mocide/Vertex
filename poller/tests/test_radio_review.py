"""AI verdicts on garbled dispatch calls: which calls are asked about and how little a verdict may change."""
import asyncio
import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import httpx

import llm
import radio_review as rr
from pollers.radio_review_poller import RadioReviewPoller
from radio_incidents import cluster, parse_call

NOW = datetime(2026, 1, 15, 20, 0, tzinfo=timezone.utc)
GARBLED = "Engine 58, respond to code 1-6 person at 2209 Main Street. Cross streets are Oak Street and Elm Street."
SPELLED = "Part two three five, can I get you guys to respond? Go through to this traffic accident, please. One, two, three, four, zero. Southeast Main Street."


def call(text, tag="WC Fire Disp"):
    return parse_call(NOW, 1, tag, text)


def verdict(category="medical", address=None):
    return {"category": category, "address": address}


class Redis(dict):
    async def get(self, k):
        return dict.get(self, k)

    async def set(self, k, v, ex=None):
        self[k] = v

    async def mget(self, ks):
        return [dict.get(self, k) for k in ks]


def test_only_calls_the_rules_could_not_read_are_asked_about():
    assert rr.doubtful(call(GARBLED))
    assert rr.doubtful(call(SPELLED, "CC AMR Disp"))
    assert not rr.doubtful(call("Engine 58, respond to chest pain at 2209 Main Street. Cross streets are Oak Street and Elm Street."))
    assert not rr.doubtful(call("I don't think we're really just in the water.", "WC OPS 34"))


def test_verdicts_are_checked():
    assert rr.valid({**verdict(), "reason_as_heard": "x"}) == verdict()
    assert rr.valid(verdict("explosion")) is None
    assert rr.valid(verdict(address=5)) is None
    assert rr.valid({}) is None


def test_garbled_reason_gets_a_type():
    c = rr.apply(call(GARBLED), verdict("medical"))
    assert (c.category, c.severity, c.ai) == ("medical", 1, ["type"])
    assert cluster([c])[0].to_dict()["ai"] == ["type"]


def test_a_model_cannot_rate_a_call_serious():
    c = rr.apply(call(GARBLED), verdict("structure_fire"))
    assert c.category == "structure_fire" and c.severity < 3


def test_a_serious_call_is_never_changed_or_hidden():
    c = call(SPELLED, "CC AMR Disp")
    assert c.category == "crash" and c.severity >= 3
    for category in ("not_an_incident", "medical", "structure_fire", "unclear"):
        assert rr.apply(c, verdict(category)) == c


def test_a_serious_call_can_gain_its_address():
    c = rr.apply(call(SPELLED, "CC AMR Disp"), verdict("crash", "12340 Southeast Main Street"))
    assert c.location == "12340 SE Main St" and c.key and c.ai == ["address"] and c.severity >= 3


def test_an_address_that_was_not_said_is_refused():
    c = call(SPELLED, "CC AMR Disp")
    for invented in ("12340 Southeast Maple Street", "12341 Southeast Main Street", "2340 Southeast Main Street",
                     "Southeast Main Street", "somewhere", None):
        assert rr.apply(c, verdict("crash", invented)) == c


def test_a_known_address_is_kept():
    c = call(GARBLED)
    assert rr.apply(c, verdict("medical", "58 Oak Street")).location == c.location


def test_routine_traffic_can_be_dropped():
    chatter = call("Copy, Medic 23, inflation 21, responding code 1 now.")
    assert not chatter.key and rr.apply(chatter, verdict("not_an_incident")) is None
    move_up = call("Rescue 35, respond to a move-up at 3100 East Main Street. Cross streets are Oak Street and Elm Street.")
    assert move_up.key and rr.apply(move_up, verdict("not_an_incident")) is None


def test_a_dispatch_to_an_address_is_not_dropped():
    c = call(GARBLED)
    assert rr.apply(c, verdict("not_an_incident")) == c


def test_unanswered_calls_are_queued_serious_first_and_answers_are_applied():
    r, calls = Redis(), [call(GARBLED), call(SPELLED, "CC AMR Disp")]
    assert asyncio.run(rr.review(r, calls)) == calls
    waiting = asyncio.run(rr.pending(r))
    assert [w["serious"] for w in waiting] == [True, False]
    asyncio.run(rr.save(r, rr.call_key(calls[0]), verdict("medical")))
    assert [c.category for c in asyncio.run(rr.review(r, calls))] == ["medical", "crash"]
    assert len(asyncio.run(rr.pending(r))) == 1


def _poll(answers, paused=False):
    r = Redis()
    asyncio.run(rr.review(r, [call(GARBLED), call(SPELLED, "CC AMR Disp")]))
    poller, ask, error = RadioReviewPoller(), AsyncMock(side_effect=answers), None
    module = "pollers.radio_review_poller."
    with patch(module + "get_bus", AsyncMock(return_value=r)), patch(module + "llm.ask_json", ask), \
            patch(module + "is_paused", AsyncMock(return_value=paused)):
        try:
            asyncio.run(poller.poll())
        except Exception as exc:
            error = exc
    return r, poller, ask, error


def test_poller_stores_answers_and_shelves_unusable_ones():
    r, poller, ask, error = _poll([llm.BadAnswer("x"), verdict("medical")])
    assert error is None and len(poller._failed) == 1
    assert [json.loads(v) for k, v in r.items() if ":verdict:" in k] == [verdict("medical")]
    assert [c.kwargs["urgency"] for c in ask.await_args_list] == [llm.NORMAL, llm.BACKGROUND]


def test_poller_stops_when_the_server_fails_or_generation_is_paused():
    _, poller, ask, error = _poll([httpx.ConnectError("down")])
    assert isinstance(error, httpx.ConnectError) and ask.await_count == 1 and not poller._failed
    _, _, ask, _ = _poll([], paused=True)
    assert ask.await_count == 0
