"""Asks a model about dispatch calls the rules could not make sense of, one at a time (see radio_review.py)."""
import logging
import time

import llm
import radio_review as rr
from ai_gate import is_paused
from bus import get_bus
from config import settings
from .base import BasePoller

logger = logging.getLogger(__name__)

_PER_POLL = 10
_TIMEOUT_S = 300
# A call the model could not answer is left to the rules this long, so it cannot hold up the others.
_RETRY_AFTER_S = 6 * 3600


class RadioReviewPoller(BasePoller):
    name = "radio_review"
    interval = 20

    def __init__(self):
        self._failed: dict[str, float] = {}

    async def poll(self):
        if await is_paused():
            return
        r = await get_bus()
        clock = time.monotonic()
        self._failed = {k: t for k, t in self._failed.items() if clock - t < _RETRY_AFTER_S}
        todo = [p for p in await rr.pending(r) if p["key"] not in self._failed]
        for item in todo[:_PER_POLL]:
            if await is_paused():
                return
            try:
                verdict = rr.valid(await llm.ask_json(
                    model=settings.radio_review_model, api_base=settings.summary_llm_api_base,
                    api_key=settings.summary_llm_api_key, system=rr.SYSTEM_PROMPT, user=rr.user_prompt(item),
                    schema=rr.SCHEMA, urgency=llm.NORMAL if item["serious"] else llm.BACKGROUND, timeout_s=_TIMEOUT_S,
                    reasoning_effort=settings.radio_review_reasoning_effort.strip(),
                ))
            except llm.BadAnswer as exc:
                verdict = None
                logger.warning("[radio_review] %s: %s", item["key"], exc)
            if verdict is None:
                self._failed[item["key"]] = time.monotonic()
            else:
                await rr.save(r, item["key"], verdict)
