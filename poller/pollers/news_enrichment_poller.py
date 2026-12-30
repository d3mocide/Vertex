"""Asks a model to double-check how each news story is sorted, one story at a time (see news_enrichment.py)."""
import json
import logging
import time
from datetime import datetime, timezone

import llm
import news_enrichment as ne
from ai_gate import is_paused
from bus import get_bus
from config import settings
from .base import BasePoller

logger = logging.getLogger(__name__)

_PER_POLL = 10
# A story the model could not answer is left to the rules this long, so it cannot hold up the others.
_RETRY_AFTER_S = 6 * 3600


class NewsEnrichmentPoller(BasePoller):
    name = "news_enrichment"
    interval = 30

    def __init__(self):
        self._failed: dict[str, float] = {}

    async def poll(self):
        if await is_paused():
            return
        r = await get_bus()
        now = datetime.now(timezone.utc)
        stories = [s for s in json.loads(await r.get("feed:news:local") or "[]") if ne.wants_verdict(s, now)]
        clock = time.monotonic()
        self._failed = {i: t for i, t in self._failed.items() if clock - t < _RETRY_AFTER_S}
        done = await ne.load(r, stories)
        todo = [s for s in stories if s["id"] not in done and s["id"] not in self._failed]
        # Flagged emergencies first (a wrong one is on screen as an alert), then in ranked order.
        todo.sort(key=lambda s: not s.get("emergency"))
        for story in todo[:_PER_POLL]:
            if await is_paused():
                return
            verdict = await self._ask(story)
            if verdict:
                await ne.save(r, story["id"], verdict)

    async def _ask(self, story: dict) -> dict | None:
        own_base = settings.news_enrichment_api_base
        try:
            verdict = ne.valid(await llm.ask_json(
                model=settings.news_enrichment_model,
                api_base=own_base or settings.summary_llm_api_base,
                # The briefing's key is only sent to the briefing's server.
                api_key=settings.news_enrichment_api_key or ("" if own_base else settings.summary_llm_api_key),
                system=ne.system_prompt(), user=ne.user_prompt(story), schema=ne.SCHEMA,
                urgency=llm.NORMAL if story.get("emergency") else llm.BACKGROUND,
                timeout_s=settings.news_enrichment_timeout_s,
                reasoning_effort=settings.news_enrichment_reasoning_effort.strip(),
            ))
        except llm.BadAnswer as exc:
            verdict = None
            logger.warning("[news_enrichment] %s: %s", story["id"], exc)
        if verdict is None:
            self._failed[story["id"]] = time.monotonic()
        return verdict      # server errors propagate: the poll loop reports them and backs off
