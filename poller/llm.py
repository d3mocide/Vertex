"""Shared pieces for calling an OpenAI-compatible model server: URLs, priorities and short structured answers.

Several Vertex workers share one model server. With AI_SERVICE_TIERS on, every request says how urgent it is through
the standard `service_tier` field, and the server (LocalAI 5.2+) starts waiting requests in that order. Work already
running is not interrupted. Off by default: other servers may reject the field.
"""
import json

import httpx

from config import settings

INTERACTIVE = "priority"   # someone is waiting for the answer
NORMAL = "default"         # time-sensitive, nobody waiting
BACKGROUND = "flex"        # can wait for everything else


def model_name(model: str) -> str:
    """Accept LiteLLM-style "openai/<model>" strings; send the bare model id."""
    return model.split("/", 1)[1] if model.startswith("openai/") else model


def completions_url(api_base: str) -> str:
    """OpenAI-compatible chat completions URL from a base like http://host:8080 or .../v1."""
    base = (api_base or "https://api.openai.com/v1").rstrip("/")
    return f"{base}/chat/completions" if base.endswith("/v1") else f"{base}/v1/chat/completions"


def tier(urgency: str) -> dict:
    """Request-body fields that give the request its place in the model server's queue."""
    return {"service_tier": urgency} if settings.ai_service_tiers else {}


class BadAnswer(ValueError):
    """The server answered, but not with usable JSON."""


async def ask_json(*, model: str, api_base: str, api_key: str, system: str, user: str, schema: dict, urgency: str,
                   timeout_s: float, reasoning_effort: str = "", max_tokens: int = 1000) -> dict:
    """One question answered as a JSON object. Raises httpx.HTTPError when the server fails, BadAnswer when the
    answer is unusable. The caller still has to check the values: not every server enforces the schema."""
    body = {
        "model": model_name(model),
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "max_tokens": max_tokens,
        "temperature": 0,
        "response_format": {"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": schema}},
        **tier(urgency),
    }
    if reasoning_effort:
        body["reasoning_effort"] = reasoning_effort
    async with httpx.AsyncClient(timeout=timeout_s) as client:
        resp = await client.post(completions_url(api_base), json=body,
                                 headers={"Authorization": f"Bearer {api_key}"} if api_key else {})
    resp.raise_for_status()
    try:
        answer = json.loads(resp.json()["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise BadAnswer(f"no usable JSON in the answer ({type(exc).__name__})") from exc
    if not isinstance(answer, dict):
        raise BadAnswer("the answer is not a JSON object")
    return answer
