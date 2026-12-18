"""Startup resolves explicit pack choices even when map configuration is env-pinned."""
import os
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import providers


@pytest.mark.asyncio
@pytest.mark.parametrize('choice,expected', [
    ({'packs': ['oregon', 'washington']}, {'odot-tripcheck', 'oregon-odin', 'odf-fire-danger', 'wsdot-travel', 'wsdot-workzones', 'wadnr-fire-danger', 'trimet-transit', 'cherriots-transit', 'ctran-transit', 'soundtransit-transit'}),
    ({'packs': []}, set()),
    ({'packs': ['washington']}, {'wsdot-travel', 'wsdot-workzones', 'wadnr-fire-danger', 'ctran-transit', 'soundtransit-transit'}),
    (None, {'odot-tripcheck', 'oregon-odin', 'odf-fire-danger', 'trimet-transit'}),
])
async def test_startup_selection_with_env_pinned_center(monkeypatch, choice, expected):
    root = Path(os.environ.get('REGION_PACKS_DIR', '/regions'))
    if not root.is_dir():
        root = Path(__file__).resolve().parents[2] / 'regions'
    monkeypatch.setenv('REGION_PACKS_DIR', str(root))
    monkeypatch.setattr(providers, 'env_locked', lambda settings: True)
    read = AsyncMock()
    monkeypatch.setattr(providers, '_read_stored', read)
    pool = SimpleNamespace(fetchrow=AsyncMock(return_value={'value': choice} if choice is not None else None))
    settings = SimpleNamespace(odot_api_key='fixture-key', wsdot_api_key='fixture-key', bbox_min_lat=45,
        bbox_max_lat=46.1, bbox_min_lon=-123.2, bbox_max_lon=-122)
    plan, errors, selected = await providers.resolve_startup(pool, settings)
    assert set(plan) == expected and errors == {} and selected == choice
    assert all(p['reason'] is None for pid, p in plan.items() if pid not in {'trimet-transit', 'ctran-transit', 'soundtransit-transit'})
    if 'trimet-transit' in plan: assert plan['trimet-transit']['reason'] == 'not_configured'
    if 'ctran-transit' in plan: assert plan['ctran-transit']['reason'] == 'access_unverified'
    if 'soundtransit-transit' in plan: assert plan['soundtransit-transit']['reason'] == 'outside_coverage'
    read.assert_not_awaited()


def test_factory_skips_disabled_and_empty_contract_providers():
    plan = {'wsdot-travel': {'reason': None, 'contracts': ['traffic.cameras']},
            'odot-tripcheck': {'reason': 'not_configured', 'contracts': ['traffic.cameras']},
            'oregon-odin': {'reason': None, 'contracts': []}}
    assert [p.name for p in providers.build_pollers(plan)] == ['wsdot']


@pytest.mark.asyncio
async def test_startup_finds_explicit_extra_pack(monkeypatch, tmp_path):
    import yaml

    root = Path(__file__).resolve().parents[2] / 'regions'
    manifest = yaml.safe_load((root / 'washington' / 'pack.yml').read_text())
    manifest['id'] = 'wa-extra'
    extra = tmp_path / 'wa-extra'
    extra.mkdir()
    (extra / 'pack.yml').write_text(yaml.safe_dump(manifest))
    monkeypatch.setenv('REGION_PACKS_DIR', str(root))
    monkeypatch.setenv('REGION_EXTRA_PACKS_DIR', str(tmp_path))
    monkeypatch.setattr(providers, 'env_locked', lambda settings: True)
    pool = SimpleNamespace(fetchrow=AsyncMock(return_value={'value': {'packs': ['wa-extra']}}))
    settings = SimpleNamespace(odot_api_key='', wsdot_api_key='fixture-key', bbox_min_lat=45,
        bbox_max_lat=46.1, bbox_min_lon=-123.2, bbox_max_lon=-122)
    plan, errors, selected = await providers.resolve_startup(pool, settings)
    assert selected == {'packs': ['wa-extra']}
    assert errors == {}
    assert 'wsdot-travel' in plan
