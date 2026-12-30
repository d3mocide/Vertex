"""Ask Vertex: a question in plain words, answered from Vertex's own data."""
import asyncio
import json
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

import ask
import ask_tools
from config import settings
from db.session import async_session_factory
from deps import get_db
from redis_bus import get_all_entities, get_feed
from routers.admin import get_ai_generation
from routers.region import load_effective

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ask", tags=["ask"])

# Questions answered at the same time by one backend worker; more would only wait in the model server's queue.
_MAX_ACTIVE = 2
_KEEPALIVE_S = 15   # nginx, like most proxies, drops a connection that is silent for 60 s; a busy model takes longer
_active = 0


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class Question(BaseModel):
    question: str = Field(max_length=500)
    history: list[Turn] = Field(default=[], max_length=8)

    @field_validator("question")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Ask a question")
        return value.strip()


@router.get("/status")
async def get_status(db: AsyncSession = Depends(get_db)):
    """Whether questions can be asked here. Without sign-in the API is read-only and refuses every POST."""
    configured = bool(settings.ask_model and settings.auth_enabled)
    return {"enabled": configured, "paused": configured and (await get_ai_generation(db))["paused"]}


@router.post("")
async def post_question(body: Question, db: AsyncSession = Depends(get_db)):
    """Answers as server-sent events: `lookup` for each lookup run, then `answer` or `error`."""
    global _active
    if not settings.ask_model:
        raise HTTPException(404, "Ask Vertex is not set up here")
    if (await get_ai_generation(db))["paused"]:
        raise HTTPException(409, "AI features are paused by an administrator")
    if _active >= _MAX_ACTIVE:
        raise HTTPException(429, "Other questions are being answered. Try again in a moment.")
    ctx = ask_tools.Context(feed=get_feed, entities=get_all_entities, session=async_session_factory,
                            region=await load_effective(db))
    history = [turn.model_dump() for turn in body.history]

    async def events():
        global _active
        if _active >= _MAX_ACTIVE:
            yield _event({"type": "error", "text": "Other questions are being answered. Try again in a moment."})
            return
        _active += 1
        try:
            async for event in _with_keepalive(ask.answer(ctx, body.question, history)):
                yield _event(event) if event else ": waiting\n\n"
        except ask.AskError as exc:
            yield _event({"type": "error", "text": str(exc)})
        except asyncio.CancelledError:   # the user closed the panel
            raise
        except Exception:
            logger.exception("[ask] failed")
            yield _event({"type": "error", "text": "Something went wrong while answering."})
        finally:
            _active -= 1

    # X-Accel-Buffering: nginx would otherwise hold the steps back until the answer is done.
    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


async def _with_keepalive(events):
    """The same events, with None whenever nothing has come for a while."""
    waiting = None
    try:
        while True:
            waiting = waiting or asyncio.ensure_future(anext(events, None))
            done, _ = await asyncio.wait({waiting}, timeout=_KEEPALIVE_S)
            if not done:
                yield None
                continue
            event, waiting = waiting.result(), None
            if event is None:
                return
            yield event
    finally:
        if waiting:   # stopped part-way: end the request to the model too
            waiting.cancel()


def _event(data: dict) -> str:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"
