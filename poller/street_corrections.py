"""
Write real street names back into dispatch transcripts that misheard them.

A street mention is corrected only when all of this holds:
  1. no street of that name and type exists in the local gazetteer, in any direction;
  2. a similarly spelled street of that type does;
  3. that street is real *here*: it has the call's house number (when the misheard street is the
     address itself) or it crosses the street the call was dispatched to (cross streets);
  4. exactly one candidate passes.
Anything else is left as heard. Only the name's own words are replaced; the rest of the text is untouched.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone

from radio_incidents import _LEAD_WORDS, parse_call
from street_names import _ABBREVS, _SUFFIXES, format_street, parse_street

_MAX_NAME_WORDS = 3
_MAX_CANDIDATES = 12
_TOKEN = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?|\d+\w*|[^\sA-Za-z\d]+")
_BOUNDARY = frozenset(_LEAD_WORDS) | {"off", "and", "at", "cross", "street", "streets"}


def plausible(heard: str, real: str) -> bool:
    """Could `heard` be a mishearing of `real`? Close spellings, or looser ones that still end alike.

    "barbary"/"barberry" and "arnfield"/"field" pass; "tassel"/"laurel" and "castle"/"custer" do not.
    """
    a, b = heard.replace(" ", ""), real.replace(" ", "")
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[-1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    ratio = prev[-1] / max(len(a), len(b), 1)
    return ratio <= 0.34 or (ratio <= 0.5 and len(a) >= 3 and len(b) >= 3 and a[-3:] == b[-3:])


def street_mentions(text: str) -> list[tuple[int, int, str, str, str]]:
    """(start, end, direction, name, type) for each 'Name Boulevard' in raw text; start:end spans the name only."""
    tokens = list(_TOKEN.finditer(text))
    out = []
    for i, tok in enumerate(tokens):
        suffix = _SUFFIXES.get(tok.group().lower())
        if not suffix:
            continue
        name = []
        j = i - 1
        while j >= 0 and len(name) < _MAX_NAME_WORDS:
            word = tokens[j].group().lower()
            if not word[0].isalpha() or word in _BOUNDARY or word in _ABBREVS or word in _SUFFIXES:
                break
            name.append(tokens[j])
            j -= 1
        if not name:
            continue
        name.reverse()
        before = tokens[j].group().lower() if j >= 0 else ""
        core = " ".join(t.group().lower() for t in name)
        out.append((name[0].start(), name[-1].end(), _ABBREVS.get(before, ""), core, suffix))
    return out


async def _exists(pool, core: str, suffix: str) -> bool:
    # Any trailing part counts ("sir maple" exists if "maple" does), and so does any spacing ("oak wood"/"oakwood").
    words = core.split()
    tails = ["".join(words[k:]) for k in range(len(words))]
    return bool(await pool.fetchval(
        "SELECT EXISTS (SELECT 1 FROM street_names WHERE suffix = $2 AND replace(core, ' ', '') = ANY($1::text[]))",
        tails, suffix))


async def _candidates(pool, direction: str, core: str, suffix: str) -> list[str]:
    rows = await pool.fetch(
        """
        SELECT dir, core FROM street_names
        WHERE suffix = $3 AND ($1 = '' OR dir = $1 OR dir = '')
          AND length(core) >= 4
          AND levenshtein(replace(core, ' ', ''), $2) <= greatest(2, length($2) / 2)
        ORDER BY levenshtein(replace(core, ' ', ''), $2), (dir = $1) DESC
        LIMIT $4
        """,
        direction, core.replace(" ", ""), suffix, _MAX_CANDIDATES)
    out: dict[str, str] = {}
    for r in rows:
        if not plausible(core, r["core"]):
            continue
        out.setdefault(r["core"], format_street(r["dir"] or direction, r["core"], suffix))
    return list(out.values())


def _without_direction(street: str) -> str:
    parsed = parse_street(street)
    return format_street("", parsed[1], parsed[2]) if parsed else street


async def _crosses(geocoder, a: str, b: str) -> bool:
    if await geocoder._intersection(a, b):
        return True
    # OpenStreetMap often lacks the direction that dispatch reads out.
    bare = (_without_direction(a), _without_direction(b))
    return bare != (a, b) and bool(await geocoder._intersection(*bare))


async def correct(text: str, pool, geocoder) -> str | None:
    """The transcript with misheard street names replaced, or None when nothing should change."""
    call = parse_call(datetime.now(timezone.utc), None, "", text)
    m = re.match(r"^(\d+) (.+)$", call.location or "")
    if not m:
        return None
    number, address_street = m.groups()
    address = parse_street(address_street)
    edits = []
    for start, end, direction, core, suffix in street_mentions(text):
        if len(core.replace(" ", "")) < 4 or await _exists(pool, core, suffix):
            continue
        is_address = bool(address) and suffix == address[2] and (address[1].endswith(core) or core.endswith(address[1]))
        passed = []
        for cand in await _candidates(pool, direction, core, suffix):
            if is_address:
                ok = bool(await geocoder._address(f"{number} {cand}"))
            else:
                ok = await _crosses(geocoder, address_street, cand)
            if ok:
                passed.append(parse_street(cand)[1])
        if len(set(passed)) == 1:
            edits.append((start, end, passed[0].title()))
    if not edits:
        return None
    for start, end, name in reversed(edits):
        heard = text[start:end]
        text = text[:start] + (name.lower() if heard.islower() else name) + text[end:]
    return text
