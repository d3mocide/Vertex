"""AI verdicts on news stories: what is accepted, what they may change, and what happens when the model fails."""
import asyncio
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import httpx
import pytest

import llm
import news_enrichment as ne
import news_rank as nr
from pollers.news_enrichment_poller import NewsEnrichmentPoller

NOW = datetime(2026, 9, 28, 12, 0, tzinfo=timezone.utc)
OK = {"topic": "Government", "local": 2, "emergency": False}


def ranked(*titles, source="koin_6"):
    return nr.stories([{"title": t, "source": source, "link": t, "published": NOW.isoformat()} for t in titles], NOW)


def test_only_complete_in_range_verdicts_are_accepted():
    assert ne.valid({**OK, "extra": 1}) == OK
    for bad in ({}, {**OK, "topic": "Crime"}, {**OK, "local": 4}, {**OK, "local": "2"}, {**OK, "local": True},
                {**OK, "emergency": "no"}):
        assert ne.valid(bad) is None


def test_old_stories_are_not_worth_a_question():
    story = {"id": "a", "title": "t", "published": NOW.isoformat()}
    assert ne.wants_verdict(story, NOW)
    assert not ne.wants_verdict({**story, "published": (NOW - timedelta(days=8)).isoformat()}, NOW)
    assert not ne.wants_verdict({"title": "reference link"}, NOW)


def test_verdict_can_withdraw_an_emergency_and_reorders():
    stories = ranked("Wildfire forces evacuations near Sherwood", "Portland council approves budget")
    assert stories[0]["emergency"]
    out = nr.apply_verdicts(stories, {stories[0]["id"]: {"topic": "Other", "local": 0, "emergency": False}}, NOW)
    assert out[0]["title"].startswith("Portland council")
    assert not any(s["emergency"] for s in out)


def test_verdict_cannot_raise_an_emergency():
    stories = ranked("Portland council approves budget")
    out = nr.apply_verdicts(stories, {stories[0]["id"]: {"topic": "Safety", "local": 3, "emergency": True}}, NOW)
    assert out[0]["emergency"] is False and out[0]["topic"] == "Safety"


def test_sports_stay_capped_and_home_sources_stay_local():
    sport = ranked("Something happened in Tualatin")
    assert nr.apply_verdicts(sport, {sport[0]["id"]: {"topic": "Sports", "local": 3, "emergency": False}}, NOW)[0]["local"] == 1
    city = ranked("Notice", source="city_of_tualatin")
    assert nr.apply_verdicts(city, {city[0]["id"]: {"topic": "Government", "local": 0, "emergency": False}}, NOW)[0]["local"] == 3


def test_home_area_needs_a_home_place_in_the_text():
    for title, expected in (("Car drives through a craft store", 0), ("Crash in Tualatin", 3)):
        s = ranked(title)
        assert nr.apply_verdicts(s, {s[0]["id"]: {"topic": "Safety", "local": 3, "emergency": False}}, NOW)[0]["local"] == expected


def test_priority_field_is_opt_in():
    with patch.object(llm.settings, "ai_service_tiers", False):
        assert llm.tier(llm.BACKGROUND) == {}
    with patch.object(llm.settings, "ai_service_tiers", True):
        assert llm.tier(llm.BACKGROUND) == {"service_tier": "flex"}


def _run(titles, answers, paused=(False,)):
    stories = ranked(*titles)
    for s in stories:
        s["published"] = datetime.now(timezone.utc).isoformat()
    bus = AsyncMock()
    bus.get.return_value = json.dumps(stories)
    bus.mget.return_value = [None] * len(stories)
    poller = NewsEnrichmentPoller()
    ask = AsyncMock(side_effect=answers)
    gate = AsyncMock(side_effect=list(paused) + [paused[-1]] * 20)
    module = "pollers.news_enrichment_poller."
    with patch(module + "get_bus", AsyncMock(return_value=bus)), patch(module + "is_paused", gate), \
            patch(module + "llm.ask_json", ask):
        try:
            asyncio.run(poller.poll())
            error = None
        except Exception as exc:
            error = exc
    return poller, bus, ask, error


def test_poller_stores_good_answers_and_shelves_bad_ones():
    poller, bus, ask, error = _run(["One thing", "Another matter"], [llm.BadAnswer("x"), OK])
    assert error is None and ask.await_count == 2
    assert bus.set.await_count == 1 and json.loads(bus.set.await_args.args[1]) == OK
    assert len(poller._failed) == 1


def test_flagged_emergencies_are_asked_first_and_ahead_of_background_work():
    _, _, ask, _ = _run(["Portland council approves budget", "Wildfire forces evacuations near Sherwood"], [OK, OK])
    assert "Wildfire" in ask.await_args_list[0].kwargs["user"]
    assert [c.kwargs["urgency"] for c in ask.await_args_list] == [llm.NORMAL, llm.BACKGROUND]


def test_server_failure_stops_the_round_without_blaming_the_story():
    poller, bus, ask, error = _run(["One thing", "Another matter"], [httpx.ConnectError("down")])
    assert isinstance(error, httpx.ConnectError) and ask.await_count == 1
    assert not poller._failed and not bus.set.await_count


def test_pausing_stops_between_stories():
    _, _, ask, _ = _run(["One thing", "Another matter"], [OK, OK], paused=(False, False, True))
    assert ask.await_count == 1


@pytest.mark.parametrize("content", [None, "", "not json", "[1]"])
def test_unusable_answers_are_reported_as_such(content):
    reply = httpx.Response(200, json={"choices": [{"message": {"content": content}}]}, request=httpx.Request("POST", "http://x"))
    with patch("httpx.AsyncClient.post", AsyncMock(return_value=reply)), pytest.raises(llm.BadAnswer):
        asyncio.run(llm.ask_json(model="m", api_base="http://x", api_key="", system="", user="", schema={},
                                 urgency=llm.BACKGROUND, timeout_s=1))
