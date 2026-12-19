#!/usr/bin/env python3
"""Verify that every built-in map layer in layerCatalog.ts is covered in Help docs.

Standard-library only so it can run anywhere alongside scripts/subset_icons.py --check.
Usage:
    python3 scripts/check_layer_docs.py
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "frontend" / "src" / "layers" / "layerCatalog.ts"
DOCS = ROOT / "frontend" / "src" / "docs" / "content.tsx"

# Map layer keys whose documentation uses a slightly different phrasing than the exact UI label.
ALIASES: dict[str, tuple[str, ...]] = {
    "aircraft": ("aircraft",),
    "vessel": ("vessel",),
    "bus": ("bus",),
    "train": ("train",),
    "mesh_node": ("mesh node",),
    "aprs": ("aprs",),
    "radarVisible": ("radar",),
    "goesVisible": ("infrared",),
    "smokeVisible": ("visible",),
    "nwsAlertsVisible": ("nws alerts",),
    "lightningVisible": ("lightning",),
    "lightningDensityVisible": ("lightning density", "strike density"),
    "fire_incident": ("wildfire", "fire incidents"),
    "firePerimetersVisible": ("fire perimeters",),
    "fireDangerVisible": ("fire-danger", "fire danger"),
    "gaugesVisible": ("stream gauge", "river gauge"),
    "outagesVisible": ("power outage",),
    "dispatchVisible": ("dispatch",),
    "geofencesVisible": ("zone monitor", "geofenc"),
    "railTracksVisible": ("rail track", "rail line"),
    "camerasVisible": ("traffic cam", "camera"),
    "rf_sensor": ("rf sensor",),
    "trailsVisible": ("trail",),
}

LAYER_RE = re.compile(
    r"\{\s*key:\s*'([^']+)',\s*kind:\s*'(?:flag|entity)',\s*label:\s*'([^']+)'"
)


def main() -> int:
    catalog_src = CATALOG.read_text(encoding="utf-8")
    docs_src = DOCS.read_text(encoding="utf-8").lower()

    layers = LAYER_RE.findall(catalog_src)
    if not layers:
        print("ERROR: no layers parsed from layerCatalog.ts", file=sys.stderr)
        return 1

    missing: list[tuple[str, str]] = []
    for key, label in layers:
        terms = ALIASES.get(key, (label.lower(),))
        if not any(term in docs_src for term in terms):
            missing.append((key, label))

    if missing:
        print("ERROR: Map layers missing from frontend/src/docs/content.tsx:", file=sys.stderr)
        for key, label in missing:
            print(f"  - {key} ({label})", file=sys.stderr)
        return 1

    print(f"layer docs check passed ({len(layers)} built-in layers documented)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
