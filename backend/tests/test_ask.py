"""Ask Vertex: the lookups, the question loop and who may ask. All data is made up; no model or database is used."""
import asyncio
import json
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import ask
import ask_tools
import auth_middleware
from routers import ask as route

NOW = datetime(2026, 5, 31, 20, 0, tzinfo=timezone.utc)      # 13:00 in the test region
REGION = {"name": "Testville", "timezone": "America/Los_Angeles", "center": (45.0, -120.0),
          "bbox": {"min_lat": 44, "max_lat": 46, "min_lon": -121, "max_lon": -119}}
MILE = 1 / 69.0                                               # one mile in degrees of latitude


def iso(hours_ago: float) -> str:
    return (NOW - timedelta(hours=hours_ago)).isoformat()


def context(feeds=None, rows=(), entities=(), statements=None):
    """A context over made-up feeds; every SQL query returns `rows`, and is recorded in `statements`."""
    async def feed(key):
        return (feeds or {}).get(key)

    async def live(kind):
        return list(entities)

    class Session:
        async def execute(self, sql, params=None):
            if statements is not None:
                statements.append((str(sql), params))
            return SimpleNamespace(all=lambda: list(rows), first=lambda: None)

    @asynccontextmanager
    async def session():
        yield Session()

    return ask_tools.Context(feed=feed, entities=live, session=session, region=REGION, now=NOW)


def incident(miles_north=1.0, hours_ago=0.2, **extra):
    return {"category": "structure_fire", "severity": 4, "location": "100 Example St", "city": "Testville",
            "lat": 45.0 + miles_north * MILE, "lon": -120.0, "status": "active", "quote": "engine 1 respond",
            "first_seen": iso(hours_ago), "last_seen": iso(hours_ago), **extra}


def dispatch(*incidents, **extra):
    return {"radio:incidents": {"incidents": list(incidents), **extra}}


# ── lookups ──────────────────────────────────────────────────────────────────

async def test_times_are_local_and_carry_their_age():
    assert ask_tools.when(context(), iso(0.2)) == "Sun May 31 12:48 (12 min ago)"
    assert ask_tools.when(context(), "not a time") is None


async def test_period_is_read_as_local_time_and_says_when_it_was_cut():
    since, until, info = ask_tools.window(context(), "2026-05-31 06:00", "2026-05-31 08:00", 24)
    assert (since.astimezone(timezone.utc).hour, until.astimezone(timezone.utc).hour) == (13, 15)
    assert "incomplete" not in info
    _, _, info = ask_tools.window(context(), "2026-05-01", "", 24)
    assert "incomplete" in info
    for bad in (("tomorrow", ""), ("2026-06-02", ""), ("2026-05-01", "2026-05-02")):
        with pytest.raises(ask_tools.ToolError):
            ask_tools.window(context(), *bad, 24)


async def test_nothing_nearby_names_the_closest_one_further_out():
    out = await ask_tools.dispatch_incidents(context(dispatch(incident(7.5))), near="home")
    assert out["total"] == 0 and out["incidents"] == []
    assert out["closest_miles"] == 7.5
    assert "within 5 miles of home" in out["tell_the_user"] and "7.5 miles away" in out["tell_the_user"]
    out = await ask_tools.dispatch_incidents(context(dispatch(incident(7.5))), near="home", within_miles=10)
    assert out["total"] == 1 and "tell_the_user" not in out


async def test_total_counts_rows_that_are_not_listed():
    out = await ask_tools.dispatch_incidents(context(dispatch(*[incident() for _ in range(30)])))
    assert out["total"] == 30 and len(out["incidents"]) == ask_tools.MAX_ROWS
    assert "only 20 of 30" in out["listed_below"]


async def test_old_incident_is_not_called_active():
    out = await ask_tools.dispatch_incidents(context(dispatch(incident(hours_ago=0.2), incident(hours_ago=5))))
    assert sorted(i["status"] for i in out["incidents"]) == ["active", "probably over: no radio traffic for more than an hour"]


async def test_usual_level_is_unknown_until_there_is_a_baseline():
    assert ask_tools._usual(None).startswith("Not known")
    assert ask_tools._usual({"building": True, "categories": {"crash": {"count": 3, "usual": 1}}}).startswith("Not known")
    assert ask_tools._usual({"categories": {"crash": {"count": 3, "usual": 1}}})["crash"] == {"count": 3, "usual": 1}


async def test_any_fire_leaves_out_alarms():
    feeds = dispatch(incident(), incident(category="fire_alarm"), incident(category="outside_fire"))
    assert (await ask_tools.dispatch_incidents(context(feeds), category="any_fire"))["total"] == 2


async def test_searching_for_fire_skips_calls_that_only_mention_it():
    feeds = dispatch(incident(), incident(category="medical", quote="fire engine 1 sent"),
                     incident(category="other", quote="possible fire"), incident(category="other", quote="unknown"))
    out = await ask_tools.dispatch_incidents(context(feeds), search="fire")
    assert out["by_category"] == {"structure_fire": 1, "other": 1}


async def test_incident_transcript_with_a_patient_in_it_is_left_out():
    feeds = dispatch(incident(category="medical", quote="80-year-old male, conscious"))
    row = (await ask_tools.dispatch_incidents(context(feeds)))["incidents"][0]
    assert "transcript" not in row and row["category"] == "medical"


async def test_patient_reports_are_excluded_and_queries_are_read_only():
    statements = []
    await ask_tools.radio_transcripts(context(statements=statements), search="50% o'brien")
    assert statements[0][0] == "SET TRANSACTION READ ONLY" and "statement_timeout" in statements[1][0]
    sql, params = statements[2]
    assert "hosp(ital)?" in sql and "years?" in sql
    assert "o'brien" not in sql and params["w0"] == "%50\\%%"       # user text only travels as a parameter


async def test_a_dead_aircraft_snapshot_is_not_shown_as_now():
    plane = {"entity_id": "a", "display_name": "TEST1", "lat": 45.0, "lon": -120.0}
    for age, total in ((10, 1), (3600, 0)):
        feeds = {"aircraft_snapshot": {"now": NOW.timestamp() - age, "aircraft": [plane]}}
        assert (await ask_tools.on_the_map_now(context(feeds), kind="aircraft"))["total"] == total


async def test_every_lookup_survives_missing_data():
    for name in ask_tools.TOOLS:
        try:
            json.loads(ask_tools.as_text(await ask_tools.run(context(), name, {})))
        except ask_tools.ToolError:
            assert name == "dispatch_incidents"


async def test_bad_arguments_from_the_model_do_no_harm():
    ctx = context(dispatch(incident()))
    out = await ask_tools.run(ctx, "dispatch_incidents", {"near": "home", "within_miles": "lots", "made_up": 1, "search": None})
    assert out["within_miles"] == ask_tools.DEFAULT_MILES
    with pytest.raises(ask_tools.ToolError):
        await ask_tools.run(ctx, "delete_everything", {})


async def test_long_results_lose_rows_not_their_json():
    text = ask_tools.as_text({"total": 500, "tell_the_user": "x", "rows": [{"t": "y" * 100}] * 500})
    out = json.loads(text)
    assert len(text) <= ask_tools.MAX_RESULT_CHARS and out["total"] == 500 and "shortened" in out
    assert "tell_the_user" in out


# ── the question loop ────────────────────────────────────────────────────────

def call(name="dispatch_incidents", arguments='{"near": "home"}'):
    return {"tool_calls": [{"id": "1", "function": {"name": name, "arguments": arguments}}]}


async def play(monkeypatch, replies, feeds=None):
    """Runs a question against scripted model replies. Returns the events and what each request carried."""
    seen, script = [], iter(replies)

    async def complete(client, messages, may_look_up):
        seen.append((list(messages), may_look_up))
        return next(script)

    monkeypatch.setattr(ask, "_complete", complete)
    monkeypatch.setattr(ask, "settings", SimpleNamespace(ask_timeout_s=5))
    ctx = context(feeds if feeds is not None else dispatch(incident(7.5)))
    return [event async for event in ask.answer(ctx, "Any fires?", [])], seen


async def test_lookup_then_answer(monkeypatch):
    events, seen = await play(monkeypatch, [call(), {"content": "<think>hm</think>None within 5 miles."}])
    assert events == [
        {"type": "lookup", "label": "Dispatch incidents", "detail": "within 5 mi of home (none, closest 7.5 mi)", "ok": True},
        {"type": "answer", "text": "None within 5 miles."}]
    assert seen[1][0][-1]["role"] == "tool"


async def test_repeating_a_lookup_forces_the_answer(monkeypatch):
    events, seen = await play(monkeypatch, [call(), call(), {"content": "Done."}])
    assert [may for _, may in seen] == [True, True, False]
    assert events[-1] == {"type": "answer", "text": "Done."}


async def test_lookups_are_limited(monkeypatch):
    replies = [call(arguments=json.dumps({"near": "home", "within_miles": n + 1})) for n in range(ask.MAX_ROUNDS)]
    events, seen = await play(monkeypatch, [*replies, {"content": "Done."}])
    assert len(seen) == ask.MAX_ROUNDS + 1 and seen[-1][1] is False
    assert events[-1]["type"] == "answer"


async def test_unknown_and_broken_calls_go_back_to_the_model(monkeypatch):
    events, seen = await play(monkeypatch, [call("rm_rf"), call(arguments="{oops"), call(arguments="[1]"), {"content": "Sorry."}])
    assert [e["ok"] for e in events[:3]] == [False] * 3
    assert all("error" in json.loads(m["content"]) for m in seen[-1][0] if m["role"] == "tool")


@pytest.mark.parametrize("content", ["", None, "<|tool_call>call:news{}<tool_call|>"])
async def test_no_usable_answer_is_an_error(monkeypatch, content):
    with pytest.raises(ask.AskError):
        await play(monkeypatch, [{"content": content}])


async def test_request_is_urgent_and_failures_are_explained(monkeypatch):
    monkeypatch.setattr(ask, "settings", SimpleNamespace(
        ask_model="openai/test", ask_reasoning_effort="none", ai_service_tiers=True,
        summary_llm_api_base="http://llm.example/v1", summary_llm_api_key="k"))
    sent, status = [], 200

    def server(request):
        sent.append(json.loads(request.content))
        return httpx.Response(status, json={"choices": [{"message": {"content": "hi"}}]} if status == 200 else {})

    async with httpx.AsyncClient(transport=httpx.MockTransport(server)) as client:
        assert (await ask._complete(client, [], True))["content"] == "hi"
        assert sent[0]["service_tier"] == "priority" and sent[0]["model"] == "test" and sent[0]["tools"]
        await ask._complete(client, [], False)
        assert "tools" not in sent[1]
        status = 500
        with pytest.raises(ask.AskError):
            await ask._complete(client, [], True)


# ── who may ask ──────────────────────────────────────────────────────────────

def client_for(monkeypatch, role="viewer", auth=True, paused=False, model="test"):
    settings = SimpleNamespace(auth_enabled=auth, auth_secret_key="x" * 40, ask_model=model)
    monkeypatch.setattr(auth_middleware, "settings", settings)
    monkeypatch.setattr(route, "settings", settings)
    monkeypatch.setattr(auth_middleware.jwt, "decode", lambda *a, **k: {"sub": "someone", "ver": 0})
    user = SimpleNamespace(username="someone", role=role, token_version=0)

    @asynccontextmanager
    async def session():
        yield SimpleNamespace(scalar=AsyncMock(return_value=user))

    async def answer(ctx, question, history):
        yield {"type": "answer", "text": f"You asked: {question}"}

    monkeypatch.setattr(auth_middleware, "async_session_factory", session)
    monkeypatch.setattr(route, "get_ai_generation", AsyncMock(return_value={"paused": paused}))
    monkeypatch.setattr(route, "load_effective", AsyncMock(return_value=REGION))
    monkeypatch.setattr(route.ask, "answer", answer)
    app = FastAPI()
    app.add_middleware(auth_middleware.AuthMiddleware)
    app.include_router(route.router, prefix="/api/v1")

    @app.post("/api/v1/ask/other")
    async def other():
        return {}

    app.dependency_overrides[route.get_db] = lambda: None
    return TestClient(app, cookies={"vertex_session": "t"})


ASK = {"json": {"question": "Any fires?"}, "headers": {"X-Vertex-Request": "1"}}


def test_a_viewer_may_ask_but_not_from_another_site(monkeypatch):
    client = client_for(monkeypatch)
    resp = client.post("/api/v1/ask", **ASK)
    assert resp.status_code == 200 and resp.headers["x-accel-buffering"] == "no"
    assert json.loads(resp.text.removeprefix("data: ")) == {"type": "answer", "text": "You asked: Any fires?"}
    assert client.post("/api/v1/ask", json=ASK["json"]).status_code == 403          # no app header
    assert client.post("/api/v1/ask/other", **ASK).status_code == 403               # only this one path is open
    assert client.post("/api/v1/ask", json={"question": "  "}, headers=ASK["headers"]).status_code == 422


async def test_a_slow_model_does_not_leave_the_connection_silent(monkeypatch):
    monkeypatch.setattr(route, "_KEEPALIVE_S", 0.01)
    stopped = []

    async def slow():
        try:
            await asyncio.sleep(0.05)
            yield {"type": "answer"}
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            stopped.append(True)
            raise

    events = route._with_keepalive(slow())
    got = [await anext(events)]
    while got[-1] is None:
        got.append(await anext(events))
    assert got[0] is None and got[-1] == {"type": "answer"}
    assert await anext(events) is None
    await events.aclose()              # the user pressed Stop
    await asyncio.sleep(0)
    assert stopped == [True]


def test_refused_without_sign_in_when_paused_busy_or_not_set_up(monkeypatch):
    client = client_for(monkeypatch, auth=False)
    assert client.post("/api/v1/ask", **ASK).status_code == 403
    assert client.get("/api/v1/ask/status").json() == {"enabled": False, "paused": False}
    client = client_for(monkeypatch, paused=True)
    assert client.post("/api/v1/ask", **ASK).status_code == 409
    assert client.get("/api/v1/ask/status").json() == {"enabled": True, "paused": True}
    assert client_for(monkeypatch, model="").post("/api/v1/ask", **ASK).status_code == 404
    monkeypatch.setattr(route, "_active", route._MAX_ACTIVE)
    assert client_for(monkeypatch).post("/api/v1/ask", **ASK).status_code == 429
