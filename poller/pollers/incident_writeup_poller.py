"""Writes plain-language summaries for serious radio incidents, one model call at a time (see incident_writeups.py)."""
import json
import logging
import time
from datetime import datetime, timezone

import httpx

import incident_writeups as iw
import llm
from ai_gate import is_paused
from bus import get_bus
from config import settings
from .base import BasePoller
from .summary_context import region_tz

logger = logging.getLogger(__name__)

# An incident whose write-up failed is left alone this long, so it cannot hold up the others.
_RETRY_AFTER_S = 1800


class IncidentWriteupPoller(BasePoller):
    name = "incident_writeups"
    interval = 20

    def __init__(self):
        self._failed: dict[str, float] = {}

    async def poll(self):
        if await is_paused():
            return
        r = await get_bus()
        inputs = json.loads(await r.get(iw.INPUT_KEY) or "{}")
        if not inputs:
            return
        ids = list(inputs)
        stored = {i: json.loads(v) for i, v in zip(ids, await r.mget([iw.text_key(i) for i in ids])) if v}
        clock = time.monotonic()
        self._failed = {i: t for i, t in self._failed.items() if clock - t < _RETRY_AFTER_S}
        incident_id = iw.next_due(inputs, stored, datetime.now(timezone.utc), skip=self._failed)
        if incident_id is None:
            return
        item = inputs[incident_id]
        try:
            text = await self._generate(item)
        except Exception as exc:
            self._failed[incident_id] = time.monotonic()
            logger.warning("[incident_writeups] %s failed: %s", incident_id, str(exc) or type(exc).__name__)
            return
        if not text:
            return
        await r.set(iw.text_key(incident_id), json.dumps({
            "text": text, "call_count": item["call_count"], "ts": datetime.now(timezone.utc).isoformat(),
        }), ex=iw.TEXT_TTL_S)
        logger.info("[incident_writeups] wrote %s from %d calls in %.0fs", incident_id, item["call_count"],
                    time.monotonic() - clock)

    async def _generate(self, item: dict) -> str:
        own_base = settings.incident_writeup_api_base
        base = own_base or settings.summary_llm_api_base
        # The briefing's key is only sent to the briefing's server.
        key = settings.incident_writeup_api_key or ("" if own_base else settings.summary_llm_api_key)
        body = {
            "model": llm.model_name(settings.incident_writeup_model),
            "messages": [{"role": "system", "content": iw.SYSTEM_PROMPT},
                         {"role": "user", "content": iw.user_prompt(item, region_tz())}],
            "max_tokens": settings.incident_writeup_max_tokens,
            **llm.tier(llm.NORMAL),
        }
        if await is_paused():
            return ""
        async with httpx.AsyncClient(timeout=settings.incident_writeup_timeout_s) as client:
            resp = await client.post(llm.completions_url(base), json=body,
                                     headers={"Authorization": f"Bearer {key}"} if key else {})
        if resp.status_code >= 400:
            raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
        choice = resp.json()["choices"][0]
        if choice.get("finish_reason") == "length":
            raise RuntimeError("the model ran out of tokens before finishing")
        text = iw.clean_answer((choice.get("message") or {}).get("content"))
        if not text:
            raise RuntimeError("the model returned no text")
        return text
