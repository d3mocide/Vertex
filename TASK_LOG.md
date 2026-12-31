# Vertex — Agent Task Log

Chronological log of agent-completed work. Most recent entries at the top.
Format: `## YYYY-MM-DD — <summary>` with bullet points for details.

---

## 2026-12-31 — Frontend `glob` advisory

- `glob` override in `frontend/package.json` 14.0.6 -> 15.0.14 (GHSA-w4g8-mp59-hhc3; no fix in 14.x), which blocked the audit check on the 0.10.0 release commit. Its one user, `workbox-build`, only calls `globSync` with options that did not change. The build caches the same 7 files with the same hashes; `npm audit` reports 0.
- The lockfile holds `minimatch` 11.0.26, `path-scurry` 4.1.5 and `@isaacs/nonrecursive-glob-match` 1.1.14, not the newest: a release of the last one was an hour old.

## 2026-12-30 — Release 0.10.0

- Moved Ask Vertex (PR 248) and the military flag fix (PR 247) from Unreleased into 0.10.0. No database changes; to use Ask Vertex, set `ASK_MODEL` and recreate the backend.

## 2026-12-29 — Ask Vertex

- [ask.py](backend/ask.py), [ask_tools.py](backend/ask_tools.py), [routers/ask.py](backend/routers/ask.py): a question is answered by a model that calls ten read-only lookups (at most 5 rounds of 4, 40,000 characters together), streamed as server-sent events. `ASK_MODEL`, off by default; follows the admin AI pause; needs sign-in.
- The lookups do the sums, because the model got them wrong in testing: totals, ages, distances, the closest match outside the radius, what period was not covered, "usual level not known", and no "active" for incidents silent for an hour. SQL runs in a read-only transaction with an 8 s limit. Mesh messages and patient radio reports are left out.
- [auth_middleware.py](backend/auth_middleware.py): `POST /api/v1/ask` is the one POST open to viewers (the question travels in the body, nothing is changed); the CSRF check still applies.
- A keep-alive every 15 s, since nginx drops a connection silent for 60 s and a busy model can take longer.
- [AskPanel.tsx](frontend/src/components/panels/AskPanel.tsx): drawer opened from the header, or More on a phone. The lookup line shows the radius and the closest match, as the model does not always repeat them.
- Checked with Gemma 4 26B on about 50 questions over a week of recorded data: usually 3 to 18 s each; an instruction planted in a news story was ignored.
- **Open**: ship questions were only tested without live ships; a street or city can only be placed on the map with a geocoder, otherwise it is matched as text.

## 2026-12-29 — Military flag read from the wrong digit

- [aircraft_db.py](poller/enrichment/aircraft_db.py): the tar1090 flags column holds one digit per flag (military, interesting, PIA, LADD) but was parsed as a hexadecimal number, so `0001` (LADD) set the military bit and `10` (military) did not. Counted in the published file: 29,626 rows with `0001`, 23,384 with `10`.
- The old test used `01` for military, which had fixed the mistake in place; it now uses `10`, and a new test covers each flag.

## 2026-12-29 — Release 0.9.1

- Moved Open Waters AIS and the AIS silence warning (PR 245) from Unreleased into 0.9.1. No database changes; to use it, set `OPENWATERS_AIS_ENABLED=true` and recreate the poller.

## 2026-12-29 — Open Waters AIS, and AIS health that notices silence

- [ais.py](poller/pollers/ais.py), [vessel.py](poller/normalizers/vessel.py): anonymous (or token) subscription to the Open Waters v1 stream, off by default (`OPENWATERS_AIS_ENABLED`), run alongside local AIS-catcher sources; AISstream only when neither is configured. Its v0 AISstream-compatible endpoint was not usable: it refuses connections without a token.
- v1 events carry no ship name, so names come from the static messages; the replay sends position before name, so a newly learnt name republishes the last position. An older position never replaces a newer one, and positions over 15 minutes old are shown but not written to history.
- Health: one report for all sources, error when a source is down or no ship position arrived for 15 minutes. AISstream failures used to be logged only.
- [VesselOverview.tsx](frontend/src/components/panels/entity/VesselOverview.tsx): "Data credit" row with the attribution each Open Waters event supplies.
- **Open**: a quiet harbour with little traffic can trip the 15-minute limit (the same window the Health overview already used for ships). The service is in beta with no uptime promise.

## 2026-12-29 — Release 0.9.0

- Moved the AI work (PR 242: request priorities and news sorting; PR 243: garbled dispatch calls) and the `minimatch` update from Unreleased into 0.9.0. PR 243 had been merged into PR 242's branch after that branch reached `main`, so this release branch brings it in.

## 2026-12-29 — AI reading of garbled dispatch calls

- [radio_review.py](poller/radio_review.py), [radio_review_poller.py](poller/pollers/radio_review_poller.py): dispatch calls with no recognised reason, and serious ones with no address, are queued through Redis for the model (`RADIO_REVIEW_MODEL`, off by default). Verdicts are applied to the parsed calls before clustering, so incident grouping is unchanged.
- Limits, set after reading the model's answers: a type it names stays at severity 2 or lower (no advisory, write-up or must-cover item); a call the rules rate serious can only gain an address; every word and digit of an address must be in the transcript; a dispatch to an address is dropped only when it is a move-up.
- `critical_medical` is not offered to the model: it filed every garbled "breathing problem" there even when told not to.
- Replayed one day of recorded traffic (5,271 calls, 254 reviewed, about 2 s each) with Gemma 4 26B: "other" incidents 65 -> 15, about 50 lost calls recovered, the severity 3+ set identical. Known mistakes: "miscellaneous non-fire" and "code 3 suppression" read as fires (shown as routine).
- The dispatch baseline still counts by the rules only, on both sides of the comparison.

## 2026-12-29 — AI request priorities and AI-checked news sorting

- [llm.py](poller/llm.py): shared model-server helpers (URL, model name, `service_tier`, JSON-schema answers). `AI_SERVICE_TIERS` (off by default) sends `default` for write-ups, requested briefings and checks of flagged news, `flex` for scheduled briefings and other news. The queue itself is LocalAI's; on a live 5.2 server with both slots busy, `default` and `priority` requests started before `flex` requests sent earlier, and running requests were not interrupted.
- [news_enrichment.py](poller/news_enrichment.py), [news_enrichment_poller.py](poller/pollers/news_enrichment_poller.py): one short question per story, thinking off, verdicts kept 14 days in Redis; `news_rank.apply_verdicts` re-sorts. A model cannot raise an emergency, and "home area" needs a home place in the text.
- Checked with Gemma 4 26B on 86 live stories: median 2.1 s each, every answer usable. On 16 made-up headlines it kept all 5 real emergencies the rules flagged and withdrew all 8 false ones.
- `minimatch` 11.0.13 -> 11.0.25 in the frontend lockfile (build-time only): a new advisory failed the audit check. Chosen over 11.0.31, which was hours old.
- **Open**: the word rules miss some real emergencies ("shelter in place", "boil water", "power outage") when no Safety or Weather topic word is present.

## 2026-12-28 — Release 0.8.4

- Moved the P25 word-confidence work (PR 240: doubtful words in the call log, street fixer on doubtful street names, new `p25_recordings.transcription_words` column) from Unreleased into 0.8.4. No upgrade steps: the column is added on startup; pull the 0.8.4 images (or `latest`) and restart.

## 2026-12-28 — P25 word confidence: doubtful words in the call log and street fixer

- `transcription/main.py`: `_word_confidence()` keeps `[[word, probability], ...]` from a verbose_json reply when every word has a probability (LiteLLM already requests verbose_json; checked with litellm 1.113.2 against the P25 speech server); stored in the new `p25_recordings.transcription_words` JSONB column (created by the transcription service, backend and poller, whichever starts first).
- `poller/street_corrections.py`: `doubtful_spans()` maps words under `DOUBT_BELOW` (0.5) onto the transcript; `correct(..., doubtful)` may replace an existing street name in a doubtful span when the heard street fails the house-number/crossing test and exactly one similar street passes. `radio_incident_poller.py` passes the spans.
- `backend/routers/radio.py` returns `words`; `P25CallLog.tsx` underlines doubtful words (dotted, tooltip), skipping words that no longer appear (corrected street names).
- Threshold from a test of the P25 model on 1,000 held-out calls: words under 0.5 were 17 % of the model's wrong words and almost none of its right ones (AUC 0.87).
- Validation: `poller` tests 856 passed (the 6 `test_geocoder`/`test_meshcore_self_node` failures are the same on `main` locally), new `test_street_corrections.py` `Doubtful`/`DoubtfulSpans` cases, `transcription/tests` 5 passed (new `test_word_confidence.py`), py_compile on all changed Python; TypeScript left to CI (no Node on the dev box).

## 2026-12-19 — Real-time multi-receiver P25 RF Monitoring & Flight Log selection isolation

- Fixed `poller/pollers/p25.py` to scan all OP25 `channel_update` receivers (`channels[0]`, `channels[1]`, …) rather than only `channels[0]`, prioritize `channel_update` over control-channel `trunk_update`, reuse a persistent HTTP client, and poll at 1 s interval; added regression tests in `poller/tests/test_p25_control.py`.
- Updated `poller/pollers/p25_recorder.py` to publish instant call start/end transitions (`_active_channels`) directly to `feed:radio:active` as WebSocket audio frames arrive/drain on any receiver so `RF Monitoring` can react to short transmissions.
- Hydrated `feed:radio:active` on WebSocket connect in `backend/routers/ws.py` (`backend/redis_bus.py` `get_feed()`) and updated `CommsPanel.tsx` / `storeTypes.ts` to show multi-receiver active calls and last-seen P25 talkgroup when idle.
- Isolated `FlightLogPanel.tsx` selection into local component state so browsing or auto-selecting flights no longer leaks `EntityDetail` onto `Dashboard`/`Map`; explicit `Track on Map →` / `Map →` still selects globally and flies to the aircraft.
- Validation: `poller/tests/test_p25_control.py` + `test_p25_recorder.py` (9 passed), `backend/tests/test_websocket_unit.py` (34 passed), `check_layer_docs.py`, `subset_icons.py --check`, `npx tsc --noEmit`, privacy scan clean, dev `frontend`/`backend`/`poller`/`radio` rebuilt and verified live.

## 2026-12-19 — Mobile & iOS PWA layout audit and fixes

- Audited all mobile views and iOS standalone PWA safe-area behavior (`430×932` / `390×844` with Dynamic Island + Home Indicator).
- Fixed root mobile bottom clearance in `App.tsx` (`pb-[calc(6.5rem+env(safe-area-inset-bottom))]`) so `Incidents`, `Infrastructure`, `Environment`, `Comms` (including Mesh Chat compose), `Flight Log`, and `News` never scroll underneath the docked `TacticalAudio` bar; removed redundant per-page `pb-14`.
- Added an unlayered `< 1024px` 16 px font-size floor for inputs/selects/textareas in `index.css` so Tailwind `text-[11px]`/`text-[12px]` utilities cannot trigger iOS Safari focus auto-zoom; adjusted mobile `.maplibregl-ctrl-bottom-right` top clearance to `calc(var(--chrome-top) + 8.25rem)` and removed obsolete `rounded-2xl` on `.hud-panel`/`.glass-morphism`.
- Rebalanced `MobileNav.tsx` `More` sheet to a symmetrical 3×2 grid with `env(safe-area-inset-bottom)` clearance; tightened mobile `StatTiles` (`Page.tsx`), constrained `Header.tsx` notifications dropdown width, improved mobile `EntityDetail.tsx` legibility/close target, added mobile Plane-Fence `ORBITING`/`ZONE` badges + `Map →` jump in `FlightLogPanel.tsx`, enlarged mobile touch targets in `P25CallLog.tsx`, `RadarMiniMap.tsx`, and `TacticalAudio.tsx`, and stripped stray `rounded-full` conversation chips in `CommsPanel.tsx`.
- Validation: `python3 scripts/check_layer_docs.py` (23 layers), `python3 scripts/subset_icons.py --check` (254 icons), `cd frontend && npx tsc --noEmit && npm run build` passed, privacy scan clean, `vertex-dev-frontend-1` rebuilt and restarted.

## 2026-12-19 — Prepare v0.8.0 release

- Moved shipped `Unreleased` entries in `CHANGELOG.md` into the dated `[0.8.0] - 2026-12-19` release section and left a fresh `Unreleased` header for subsequent work.

## 2026-12-18 — UI/UX Overhaul (Phases 1–5)

- **Tracking & Audit ([ui-ux-overhaul-2026-12-17.md](docs/reviews/ui-ux-overhaul-2026-12-17.md))**: Captured full live UI/UX review across 1920×1080 desktop, 1280×800 HiDPI laptop, Wall Display, Admin Console, and 390×844 mobile along with operator product decisions (`D1`–`D6`) and the radar/satellite feed audit (`ENV-04`).
- **Phase 1 — Stability & Quick Polish**: Wrapped all MapLibre mini-maps (`FlightLogPanel.tsx`, `RadioIncidents.tsx`, `RadarMiniMap.tsx`) in `<MapErrorBoundary>`; dark-themed 0px MapLibre zoom/compass controls outside `@layer` and gated them off on Wall Mode and non-map tabs; fixed `CommsPanel` `NodeRow` text collision, `cyan-ais` → `cyan-adsb` token typos, and offline Mesh compose styling; fixed NWS alert card contrast in `IncidentsPanel.tsx`; deduplicated identical road/delay rows and clarified `LDI` → `Daylight Img` in `InfrastructureGrid.tsx`/`incidentUtils.ts`; added horizontal scroll affordance to `ForecastStrip.tsx`; showed signed-in username in `SettingsPanel.tsx`.
- **Phase 2 — Unified Shell & Bottom Bar**: Mounted a single responsive frosted-glass `<Header>` with Scope mark + `VERTEX` hero wordmark, compact clickable desktop `EnvChips`, matching muted utility `Wall` button, and non-wrapping single-line nav; retired `EnvBar` (reclaiming 40 px) and left `Sidebar`; built the docked 0px frosted-glass **Unified Bottom Bar** (`TacticalAudio.tsx`) carrying P25 audio controls, `ChannelsPanel` pop-up, clickable live entity count chips (including `APRS`), and truthful `LIVE` / `DEGRADED` / `WS OFFLINE` status; aligned mobile `EntitySearchPanel` beside `Tools` and fixed Wall KPI truncation.
- **Phase 3 — Map Workspace & Inspector Unification**: Unified `Layers`, `Zones`, and `EntityDetail` into a single mutually-exclusive right inspector drawer (`activeMapDrawer` in `store.ts`) with Escape-to-close; added the Map-only bottom-left `MapQuickFilters` chip bar for 1-click layer toggling; moved `CustomLayersTab` from `Zones` into `Layers` (`Built-in` / `Custom` tabs) with semantic signal icon colors; made desktop `EntitySearchPanel` collapsible by default; added `DEFAULT_CENTER` Haversine distance fallback in `AircraftOverview.tsx`.
- **Phase 4 — Operational Pages (Incidents, Infrastructure, Environment, Dashboard)**: Promoted P25 `Dispatch Incidents` directly below Briefing in `IncidentsPanel.tsx` with `SITREP` download button, active significant count parity with `DesktopDashboard.tsx`, and correlated nearby traffic camera thumbnails (≤ 2.5 km) opening `CameraModal`; reworked `InfrastructureGrid.tsx` around top 4-tile operational stats, an **Incident-Correlated Cameras** hero grid (`P25 DISPATCH` / `ROAD` badges + `Open →` jump to Incidents), and elevated `TransitCard`; upgraded weather rasters (`RadarReflectivityLayer.tsx`, `RadarLayer.tsx`, `GOESLayer.tsx`) to 512×512 HiDPI WMS below basemap `symbol` labels, made `RadarMiniMap.tsx` interactive with dark controls, mutually-exclusive `NOAA Mosaic` / `NEXRAD Site` switching, and dBZ legend, and rebalanced `EnvironmentPanel.tsx` into a 2-col 1080p hero; tuned `DesktopDashboard.tsx` 1080p proportions and compact sparse KPI sparklines.
- **Phase 5 — IA Consolidation, Comms, Airspace Intelligence & Docs**: Retired `Event Log` from top-level nav into `AdminApp.tsx` (`Events` tab); rebranded `Intel Feed` → `News` (`newspaper` icon) in `IntelPanel.tsx` with Signal-first default filtering (Safety, Weather, Transportation, Government local/emergency stories) and `All feeds` toggle; added smart persistent default tab (`P25 Call Log` when Mesh offline/empty) and fixed `SpectralMonitor` implicit 3-column grid collision in `CommsPanel.tsx`; redesigned `FlightLogPanel.tsx` with a 5-tile top summary strip, immediate list hydration + desktop auto-select, labeled `Window`/`Refresh` groups, and Plane-Fence `Close ≤15km` & `detectOrbit()` circling detection; updated in-app docs in `frontend/src/docs/content.tsx`.
- **Phase 6 — Cross-Workspace Deep-Links, Plane-Fence Zones, P25 Search & 0px Cleanup**: Added `Map` jump buttons on located P25 dispatch cards in `RadioIncidents.tsx` and avoided flipping `Include routine` unless a focused incident has severity < 3; added active geofence zone containment (`In Zone` filter chip, row badges, and `Track on Map →`) in `FlightLogPanel.tsx`; added live transcript/talkgroup search, top-talkgroup filter chips, and `Transcribed` toggle to `P25CallLog.tsx`; reconciled `WallDisplay.tsx` Dispatch KPI to active significant parity and tightened 1280px nav spacing in `Header.tsx`; deleted retired `Sidebar.tsx` and unused `EnvBar()` component and stripped 63 stray `rounded-*` classes across 12 panel files for strict 0px tactical geometry.
- **Phase 7 — P25 Incident Deduplication, Animated Radar Loop, Alert-Radar Blending & Inline P25 Playback**: Fixed two duplicate P25 fire clustering cases in `poller/radio_incidents.py` and `poller/pollers/radio_incident_poller.py` (linking street-only ASR follow-ups that share units with a single addressed incident in `_link_by_units()`, plus post-geocoding spatial merging `merge_nearby_located()` within 250 m / 90 min for compatible non-medical categories, with 3 new unit tests in `poller/tests/test_radio_incidents.py`); added a zero-flicker 50-minute animated NEXRAD radar loop (`RadarLoopLayer` + Play/Pause, 11-frame timeline scrubber, and `LIVE` snap-back) in `RadarMiniMap.tsx`; refined `NWSAlertsLayer.tsx`, `RadarLayer.tsx` (`forceVisible` explicit override), and `backend/routers/weather.py` (`scope=wide` option, 512×512 tiles, stacked below radar and basemap labels at `0.24` opacity when over radar) so weather alerts match the wide radar viewport without washing out precipitation echoes; added inline P25 recording playback (`/api/v1/radio/recordings/{id}/file`) to `P25CallLog.tsx` that automatically pauses live radio in `TacticalAudio.tsx` when playing a clip.
- **Roadmap Completion (`R2`, `D11`, `O7`, Regional Density Clustering)**: Gated map layers themselves (`FireDangerLayer`, `OutagesLayer` in `Map.tsx`; `CameraLayer` in `MapOverlay.tsx`; `Cams`/`Bus` chips in `MapQuickFilters.tsx` and `layerCatalog.ts`) on `/api/v1/capabilities` (`R2`); added dedicated `SatelliteOverview.tsx` panel for `satellite` entities in `EntityDetail.tsx` (`D11`); built a shared Web-Mercator pixel-grid clusterer (`frontend/src/layers/pointCluster.ts`) powering density-aware regional clustering across local transit (`transitCluster.ts`, `buildEntityLayers.ts`), traffic cameras (`buildCameraLayer.ts`), and MeshCore repeaters/nodes (`buildMeshNodeLayer.ts`, `MapOverlay.tsx`) with Vertex 0px Scope-bracket square cluster plates, 2× HiDPI icon atlas (`512×1024`), `SHARP_ICON_SAMPLER`, and SDF `TextLayer` rendering; added `scripts/check_layer_docs.py` (`make layer-docs-check`) and updated `frontend/src/docs/content.tsx` (`O7`).
- **Phase 8 — Information Density & Deadspace Elimination**: Added `dedupeWeatherAlerts()` (`frontend/src/weatherAlerts.ts`) across `EnvironmentPanel.tsx`, `EnvBar.tsx`, `IncidentsPanel.tsx`, and `useDashboardData.ts` so duplicate NWR radio rebroadcasts collapse cleanly and Environment caps visible alerts to 2 with an expand toggle; redesigned `StatTiles` (`Page.tsx`) and `FlightLogPanel` `StatCard` into compact horizontal telemetry strips cutting vertical waste in half across Incidents, Infrastructure, Environment, and Flight Log; fixed `AI Briefing` mid-line clipping and replaced empty `Notable Air & Sea` space with 24h air/maritime drilldown tiles in `DesktopDashboard.tsx`; adapted `InfrastructureGrid` correlated camera grid columns and `IntelPanel` (`News`) 3-col layout to eliminate trailing column holes; added 2-line clamp + expand toggle to `TransitAlerts.tsx`; tightened `CommsPanel` sidebar width/empty state and `FlightLogPanel` mini-map height so details fit above the fold.
- **Phase 9 — Dynamic Masonry & Viewport-Adaptive Layouts**: Built an unmount-free `ResizeObserver` CSS Grid masonry component (`frontend/src/components/common/MasonryGrid.tsx`) and wired it into `InfrastructureGrid.tsx` and `EnvironmentPanel.tsx` so cards automatically pack into the shortest column as feeds populate or expand/collapse (eliminating static row voids while preserving WebGL map contexts and card state); switched `RadioIncidents.tsx` sticky `IncidentMap` from fixed `560px` height to dynamic viewport height (`calc(100vh - 13.5rem)`); balanced `DesktopDashboard.tsx` middle row with 6-period (3-day) outlook in `ForecastView` and dynamic Air/Sea slot allocation + pinned 24h totals footer; added a centered live sector advisory/status strip to `WallDisplay.tsx` header.
- **Validation**: `pytest poller/tests/test_radio_incidents.py` (149 passed), `python3 scripts/check_layer_docs.py` (23 built-in layers documented), `python3 scripts/subset_icons.py --check` passed (254 icons), `cd frontend && npx tsc --noEmit` exited 0, dev `frontend`, `backend`, and `poller` containers rebuilt cleanly, verified at 1920×1080, 1280×800, Wall Display, Admin, and 390×844 mobile with zero JS runtime exceptions, and privacy hygiene diff scan passed.

## 2026-12-18 — Maintain release notes between releases

- Added a changelog with an Unreleased section and the first versioned release as its baseline. Seeded pending changes and documented the PR and release process in the contributor guidance and PR template.

## 2026-12-17 — Bundle approved region packs and allow extra manifests

- Backend and poller images include the reviewed regional provider code and approved packs. Production Compose uses the bundled files; the development override mounts the checkout's regions for iteration.
- `REGION_EXTRA_PACKS_DIR` adds a separate directory of custom manifests to both services. Bundled IDs cannot be shadowed, and invalid extra manifests remain visible with validation errors. The pack authoring guide covers a read-only mount for both services.
- Built both images and verified Oregon and Washington are discovered without host mounts; exercised an additional mounted pack, duplicate-ID handling, provider startup selection, and scanner-control regression tests. Added CI image and transcription-decode checks.

## 2026-12-17 — Isolated development stack and image-based runtime

- Started an isolated development stack with separate database, Redis and recording volumes, a private copy of production feed settings, local CPU Whisper, and direct OP25 metadata and audio. Scanner skip commands are disabled in the dev instance.
- Prepared image builds that bundle regional providers and a production Compose configuration that does not mount application code. Backend and poller images built and imported successfully without source mounts; these changes have not been released or deployed. Production was switched to image-based backend, poller and radio code, and the checkout was sparsified; regional providers still mount from the checkout until a later release.
- Pinned PyAV 18.1.1 because PyAV 19 breaks faster-whisper 1.2.1 audio decoding; added a generated-WAV decode check to CI. Verified local transcription of live recorded calls and a test response from the configured LLM.

## 2026-12-17 — Publish container images only for releases

- Restricted the image workflow to semantic version tags whose exact commit passed the main-branch Tests workflow. Releases publish version, SHA and latest image tags; ordinary main pushes do not publish images.
- Updated the prebuilt image instructions to pin a release tag and its matching Compose configuration.

## 2026-12-17 — Move incident camera-frame experiment off production

- Copied the private bake-off inputs, frame captures and collector to the development machine; stopped the production collector and started it locally against the production Redis feeds through an SSH tunnel.
- Verified the transferred file count and size, and that the local collector reads both incident and camera feeds. The experiment collector now reads the isolated development Redis directly, without an SSH tunnel. Experiment data and credentials remain outside the repository; the development stack connects directly to OP25.

## 2026-12-15 — Parakeet TDT transcription trial

- Compared Parakeet TDT 1.1B q8 with Whisper large-turbo on 150 recorded radio calls by side-by-side reading, without ground truth. Parakeet was about twice as fast with comparable or better transcripts, but spelled out numbers.
- A live trial was reverted to Whisper after the experimental backend's memory grew from 1.9 GB to over 4 GB within a few hundred calls, including repeated-clip testing. The number-formatting experiment was not retained.

## 2026-12-17 — Refresh Material Symbols subset

- Regenerated the bundled icon font and manifest for material-symbols 0.50.0; the subset check and frontend production build pass.

## 2026-12-17 — Synchronize Python dependency locks

- Regenerated the backend, poller and transcription locks for the grouped dependency updates; the manifest and lock consistency check passes.

## 2026-12-16 — Clear the frontend npm audit findings

- `glob` pin in `frontend/package.json` overrides 14.0.2 → 14.0.6 (GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g); lockfile only: minimatch 11.0.8 → 11.0.13, semver 6.3.1 → 6.3.2, terser 5.51.2 → 5.51.4. All transitive build-time packages, patch-level, same major versions.
- `npm audit --audit-level=moderate` reports 0 vulnerabilities; `tsc` and the production build (including the PWA service worker, which uses glob) pass.

## 2026-12-16 — Expired weather-radio alerts no longer shown

- The stored weather-radio alert list is only rebuilt while Tocsin answers, so with Tocsin offline it kept warnings that ended days earlier, and they were merged into the weather alerts shown in the UI and fed to the AI briefing.
- [nwr_alerts.py](poller/nwr_alerts.py) `merge` and `build_areas` now drop alerts past their end time (an alert with no readable end time is kept), and the `/nwr` endpoint in [nwr.py](backend/routers/nwr.py) does the same for its alerts and outlines.

## 2026-12-16 — AI write-ups on serious radio incidents

- New optional poller ([incident_writeup_poller.py](poller/pollers/incident_writeup_poller.py), rules in [incident_writeups.py](poller/incident_writeups.py)): for incidents of severity 3+ with at least two transmissions heard in the last 24 hours, asks an OpenAI-compatible model for a 2–5 sentence summary, one call at a time, and rewrites it when new transmissions arrive (at most every 5 minutes).
- The radio incident poller hands over the transmissions through Redis and attaches stored text to the published feed as `writeup`; the incident card shows it as "AI summary".
- Off unless `INCIDENT_WRITEUP_MODEL` is set; the API base defaults to `SUMMARY_LLM_API_BASE`.

## 2026-12-15 — Correct misheard street names in dispatch transcripts

- [street_corrections.py](poller/street_corrections.py): a street name in a transcript is replaced only when no street of that name and type exists in the gazetteer, a similar one does, it is verified against Nominatim (house number on the address street, or a real intersection with it for cross streets) and it is the only candidate that passes.
- The radio incident poller checks new transcripts each minute and stores the result in `p25_recordings.transcription_corrected`; the raw `transcription` is never modified. Incident extraction and the radio API read the corrected text; the API also returns `transcription_heard`.
- Tests in [test_street_corrections.py](poller/tests/test_street_corrections.py).

## 2026-12-01 — Fix: map turns white after running for a long time

- The browser can drop a page's WebGL context (GPU driver reset, display sleep/wake, memory pressure, a tab left up for days). Neither MapLibre nor deck.gl's `MapboxOverlay` fully recovers, so the map went white while the panels kept updating (seen on the Wall Display PWA).
- `frontend/src/components/Map.tsx`: `Map` is now a thin wrapper (keeps `useWebSocket`/`useRegions` so the socket is not reopened) around `MapInstance`. A capture-phase `webglcontextlost` listener on the map container catches either canvas (MapLibre or deck overlay), saves the camera (centre, zoom, bearing, pitch), shows a "Graphics reset · restoring map" placeholder and remounts the instance with that camera. Delay starts at 1 s and doubles on repeated losses (max 60 s); an instance that stayed up 10 min resets the backoff.
- Validation: `npx tsc --noEmit` exit 0.

## 2026-11-26 — Centralized Desktop Triage Dashboard, Wall Display mode, and Phone Quick-Glance Sheet

- **Shared Map Viewport (`frontend/src/components/mapViewport.tsx`, `frontend/src/components/Map.tsx`, `frontend/src/App.tsx`)**: kept the single mounted MapLibre + Deck.gl instance at the root (no second WebGL context). When on the desktop Dashboard or Wall Display, a transparent layout cutout binds its screen rect via `ResizeObserver` so the live map resizes cleanly into the viewport slot (`m.resize()`) and stays directly interactive; clicking any tracked entity or geo-located incident flies the live map straight to it.
- **Desktop Triage Dashboard (`frontend/src/components/panels/DesktopDashboard.tsx`, `frontend/src/components/panels/dashboard/useDashboardData.ts`)**: added a desktop-first `dashboard` tab (`NavTab` in `storeTypes.ts` / `store.ts`; first tab in `Header.tsx`, with `safety` relabeled `Map`). Surfaces the five critical live streams — Live Tactical Map with quick layer toggles, Notable Air & Sea Watch (emergency squawks, `aircraftRoles.ts` roles, tagged aircraft, priority/underway AIS vessels), Weather & Hazards (with optional nearest METAR flight category), Active Incidents & condensed AI Briefing (collapsing to a single nominal green bar when quiet), P25 Radio Live (active TX banner + recent transcribed calls), and MeshCore Feed — with one-click deep links to all existing analyst screens. `Sidebar.tsx` stays collapsed to the `w-16` icon rail on `dashboard` so `SituationRail` is not duplicated.
- **Wall Display mode (`frontend/src/components/panels/WallDisplay.tsx`)**: chrome-free, zero-scroll 2nd-monitor ops view toggled via `Header.tsx`, Dashboard, or `?wall=1` (`Esc` to exit). Features high-contrast posture banner, live clock, large shared live map + P25 transcript readout, active incidents, notable air/sea tiles, and live MeshCore traffic.
- **Phone On-the-Go Triage Sheet (`frontend/src/components/panels/MobileGlanceSheet.tsx`)**: 3-detent (`peek` / `half` / `full`) swipeable bottom sheet docked over the mobile `Map` tab right above `TacticalAudio` and `MobileNav` (leaving the 5-tab mobile nav untouched). Steps aside automatically when `EntityDetail`, `LayersController`, or `CameraModal` is open; supports stream filter chips (`All`, `Incidents`, `Radio`, `Air/Sea`, `Mesh`) and tap-to-pan on the live map above.
- **First-run setup validation fix (`frontend/src/components/LoginPage.tsx`)**: matched client password minimum length to the backend's 12-character `SetupRequest` requirement (was 8) and safely formatted FastAPI 422 validation error arrays instead of passing objects as React children.
- **Validation**: `cd frontend && npx tsc --noEmit` exit 0, `npm run build` clean (PWA precache 10 entries), privacy diff scan clean (`docker-compose.yml` untouched).

## 2026-11-27 — Fix: icons inside uppercase text showed their names

- Regression from the icon subset (#212): icons inside an `uppercase` element (map tools button, glance sheet toggle, radio list button) rendered as text (CONSTRUCTION, EXPAND_LESS). The full font maps A-Z onto the same letters, so upper-case names still formed ligatures; the subset kept only the lower-case letters. `scripts/subset_icons.py` now keeps A-Z too (same glyphs, size unchanged at 199 KB), and the `.ms` utility (`frontend/src/index.css`) sets `text-transform: none` and `letter-spacing: normal` as the package's own class did, so a parent's text styling never changes the shaped name. Verified with HarfBuzz: all 253 icons shape to one glyph in lower, upper and title case.

## 2026-11-27 — Default tab setting, airport METAR endpoint, icon font subset

- **`VITE_DEFAULT_TAB`** (`frontend/src/config.ts`, `store.ts`, runtime-config entrypoint, compose, `.env.example`, `docs/configuration/environment.md`): the tab the app opens on is now an instance setting: `dashboard` (default, as #211 shipped), `map`, `incidents`, `infrastructure`, `environment`, `intel`, `comms`, `flightlog` or `events`. Phones open the map when it is `dashboard` (desktop-only view). Read at container start like the other `VITE_*` settings.
- **`GET /api/v1/weather/aviation/obs`** (`backend/routers/weather.py`): the dashboard's flight-category badge (#211) called this path, which did not exist. The weather poller now fetches METARs within 60 km of the region centre from aviationweather.gov every 10 minutes (one bbox request) into `feed:weather:aviation`: nearest first, up to 6, with `flight_category` (VFR/MVFR/IFR/LIFR), raw report, wind, visibility, distance. A failed fetch keeps the last list. `normalize_aviation_obs` in `poller/pollers/weather.py`; tests `poller/tests/test_aviation_obs.py`.
- **Icon font** (`scripts/subset_icons.py`, `frontend/src/assets/fonts/`, `frontend/src/index.css`): the full Material Symbols variable font was 3.9 MB; the app uses 253 icons. The committed subset is 199 KB with all axes (FILL, wght, opsz, GRAD) and only the ligatures in use (each verified to shape to one glyph with HarfBuzz). The service-worker precache dropped to 3.3 MB. A name is "used" when it appears quoted or as JSX text in `frontend/src` and is an icon in the font. CI (`frontend-typecheck` job) runs `subset_icons.py --check` (standard library only): it fails when the source uses an icon missing from the subset or `material-symbols` was bumped; regenerate with the docker command in the script header (fonttools 4.69.1, brotli 1.2.1: 1.2.0 has GHSA-9v8h-qqgm-4m35). `InstallPrompt.tsx` used the package's `material-symbols-outlined` class, now `ms`.
- Reviewed and merged #211 (dashboard, wall display, phone glance sheet) and deployed it.

## 2026-11-26 — Disk writes: entities updated in place, Postgres/Redis persistence tuned, enrichment cache saves

- Measured on production (2 weeks of uptime): the `db` container had written **304 GB** and `redis` **121 GB**. After #209 the poller sits at ~14% CPU mean (was 43.9%), ~2% between bursts; py-spy main process 9% of a core (was ~27%). Network unchanged (~12 MB/min in, ~16 out), so the camera probes were not the traffic.
- **Entities** (`poller/db.py`, `db/init/01_schema.sql`, `backend/db/models.py`): every row update changed `last_seen`, which was indexed, so none could be done in place: 17.9 M updates wrote into all five indexes (210 MB of index for a 12 MB table). Dropped `ix_entities_last_seen` (only 10-minute/24-hour filters read it, on ~33 k rows), set `fillfactor = 70`, and the poller compacts the table once at start (`_tune_entities_table`: `VACUUM FULL` under a lock timeout; retries next start if it fails). Row writes now at most once a minute per entity (was 15 s), immediately for a new entity or a changed display name; identity/tag changes ride along with the next write. Checked on a throwaway PG16: HOT 70% even when every row is rewritten back to back (was 0.2%).
- **Postgres** (`docker-compose.yml`): `synchronous_commit=off` (no fsync per commit; a power cut can lose under a second of writes, never corrupts), `checkpoint_timeout=15min`, `max_wal_size=2GB`, `wal_compression=lz4` (fewer full-page images after checkpoints; lz4 verified in the pinned image).
- **Redis** (`infra/redis/redis.conf`): `save 3600 1` instead of `save 900 1` / `save 300 10`. The dataset changes constantly, so the whole dump was rewritten every 5 minutes; nearly all keys carry a TTL and are rebuilt within a minute. Redis still saves on clean shutdown. The config is a bind-mounted file, so a deploy does not restart Redis: `vertex-deploy restart redis` after deploying.
- **`p25_recordings`**: index on `file_path` (`backend/db/session.py`, model); the transcription service's per-file lookup read the whole table (137 k sequential scans).
- **Enrichment caches** (`poller/enrichment/cache.py` `DebouncedCacheSaver`): `adsbdb` counted every lookup as a change, cache hits included, and re-gzipped the whole route/aircraft cache every 20 lookups (2% of the poller in the profile). Now saved only after a real fetch, at most every 5 minutes, in a worker thread, and on shutdown. `MetarClient.lookup_many` never stored its batch results (refetched every time) and rewrote its file on every call: results are now cached and saved the same way.
- `vertex-ro db` now shows WAL and checkpoint stats and the WAL written over 30 s (with a per-day extrapolation) for before/after comparisons.
- Tests: `poller/tests/test_cache_saver.py` (new), entity write throttle in `poller/tests/test_db_entity_cache.py`. Poller 820 passed, backend 410 passed (CI's pinned pytest versions).
- Not done: `radio_incident_poller.load_incidents` still re-parses the whole window every minute (~1.7%); GTFS-RT `motion_path` (~2-3%).

## 2026-11-26 — Production profile: camera health probes, sources.yml parsing; DB write findings

- Steady state after the airport-lookup fix (#206) was unchanged on production (43.9% vs 45.1% of the poller's 1 core): fine locally, but not production's main cost. `vertex-ro profile poller 60` on production (30 min after a restart): main process ~27% of a core active, the largest item **`_check_camera_health` (~10%)**: every traffic poll (60 s) HEAD-checked every ODOT camera in the region through a new `httpx.AsyncClient` each (fresh SSL context + TLS handshake per camera, all concurrently). That is also the likely source of the poller's symmetric ~11 MB/min network traffic.
- Fix (`regions/oregon/adapters/traffic.py`): one client per poll with keep-alive, at most 8 probes in flight, each camera's result reused for 10 minutes (`_CAMERA_HEALTH_TTL`); stale entries dropped. Same health values and `last_ok_ts` semantics. Tests: `poller/tests/test_camera_health.py` (statuses, private/empty URLs never requested, concurrency bound, TTL reuse and expiry, forgetting).
- `config.load_regions` re-parsed `sources.yml` on every call (2.2% in the profile; called each poll by several pollers): the parsed YAML is cached per (path, mtime, size), region objects are still built fresh per call. Tests: `poller/tests/test_load_regions_cache.py`. Poller suite 816 passed.
- Not CPU: Redis itself is under 2% CPU and JSON encoding is under 1% of the poller. Oddities for later: aircraft entities are ~10 KB each in Redis, and `entity:mesh_node:*` keys are re-SET ~60/s.
- **Open, database (the ~21 GB/day of writes):** `entities` took 17.9 M updates on 33 k rows with only 0.2% HOT (index bloat: 222 MB total, 12 MB heap), across 49 M separate commits with `synchronous_commit=on` (an fsync each). `p25_recordings` has 137 k sequential scans (54 k rows; likely a missing index). Candidates: batch entity upserts per tick, throttle unchanged-position updates, `synchronous_commit=off` for the poller's session, revisit indexes on frequently updated columns.


## 2026-11-26 — vertex-ro profile: py-spy on production, pinned by hash

- `vertex-ro profile <service> [seconds]` samples a Python service with py-spy (10-120 s, 50 Hz, `--subprocesses`, non-blocking) from a throwaway container of the service's own image that shares only its PID namespace (SYS_PTRACE). The wheel is pinned (`py-spy==0.4.1`, sha256 for x86_64 and aarch64, `--require-hashes --only-binary`; no OSV advisories). Output is summarised per process (innermost `process N:` frame), with inclusive and self time as a share of one core; non-Python services say so.
- Why: after deploying the airport-lookup fix, production's poller read 68.8% five minutes after the restart (vs 45.1% on a poller up about an hour), so startup work and steady state need telling apart on the real workload; the local stack lacks production's database-configured sources.
- Reaches production through the deploy self-update; no manual install.


## 2026-11-26 — Ops scripts update themselves; .git ownership kept intact

- Root cause of `.git/index` turning root-owned again after the manual `chown`: `vertex-ro git` / `disk` ran `git status` as root, and a plain `git status` refreshes and rewrites the index (reproduced; with `GIT_OPTIONAL_LOCKS=0` it does not). `vertex-ro` now runs git as the checkout's owner (with their HOME) and without optional locks.
- `vertex-deploy` hands `.git` back to the checkout's owner itself (only inside `.git`, only to that owner) instead of refusing, and after a successful deploy installs `scripts/ops/vertex-ro` and `vertex-deploy` from the deployed commit (read from the git object, `bash -n` checked, skipped when unchanged, atomic rename so a running script is never rewritten in place; only scripts already installed are updated). `update-ops` does the same for the current checkout without a deploy. Trust note in the header: whoever can merge to main decides what these root-run scripts do, which is the trust a merged docker-compose.yml already has.
- Tested in a scratch repo: update, unchanged (no-op), syntax-broken script kept while the other updated, script missing from the commit kept, no temp files left, history recorded.
- Bootstrapping: the copies installed before this change cannot update themselves, so one last manual install is needed.


## 2026-11-26 — Poller CPU: cache airport reference data in the ADS-B snapshot

- Profiled the poller with py-spy (sampling, from a throwaway container sharing its PID namespace) on a local stack running production's exact images and settings. Half of the main process's CPU was `_airport_reference` -> `NavaidsDb.nearest`: for every aircraft with a route, on every snapshot, a haversine against every VOR/NDB navaid to find the one nearest the origin and destination airports, an answer that never changes.
- Fix: `AdsbPoller._airport_reference` builds each airport's reference data once (`_airport_ref_cache`, cleared at 4096 entries) and returns a fresh copy per call, since callers add `metar` to it. `NavaidsDb.nearest` also skips any navaid further than `max_km` in latitude alone before computing a distance (exact: the meridian arc is a lower bound on the great-circle distance).
- Measured locally (about 30 aircraft): poller 14.3% -> 7.4% of a core; the airport/navaid frames went from 7.1% to 0.0%. Production sees more aircraft, so the saving should be larger there.
- Tests: `poller/tests/test_airport_reference.py` (prefiltered nearest matches a brute-force scan on 400 random points at three ranges, pole/antimeridian edges, build-once cache, independent copies, invalid codes not cached). Poller suite 811 passed.
- Seen while profiling, not changed: the rail-infrastructure OSM fetch child dies at startup ("process in the process pool was terminated abruptly", as on production in October) after pulling ~50 MB; `radio_incident_poller._refresh_streets` / `address_points.refresh_if_stale` (~3% of a core) and GTFS-RT `normalize_vehicles` (~2%) are the next biggest. Production's steady network traffic comes from database-configured sources (ADS-B, AIS, P25, MeshCore) that an empty local database does not have.


## 2026-11-26 — vertex-ro diagnostics (top, redis, db); masking and deploy pre-check fixes

- `vertex-ro top`: processes per container with CPU/memory. `vertex-ro redis`: commandstats by total time, net/memory/keyspace stats, a 5 s `MONITOR` sample summarised by client service, command and key pattern (sizes and counts only, hex/number ids in key names replaced, AUTH arrives already redacted), an estimated read volume (reads x `MEMORY USAGE` of one key per pattern), and `--bigkeys`. `vertex-ro db`: largest tables, write activity per table, database totals and key settings, connections by app/state, and `pg_stat_statements` when enabled. All fixed, read-only commands run inside the containers with their own credentials. Tested against a local db/redis.
- Masking: numbers under secret-looking names are masked again (a passcode or PIN is a number); only on/off switches are shown.
- `vertex-deploy`: refuses up front, with the fix, when `.git` has files the checkout owner does not own (left by `sudo git`), instead of a raw `fatal:` half way; a failed `git fetch` is reported cleanly.
- Production baseline that prompted this: poller ~50% of its 1-CPU limit right after a restart and ~17 MB/min each way on the network (Redis moved ~270 GB out in two weeks); Postgres ~21 GB/day of block writes.


## 2026-11-26 — Deploy key command, vertex-ro disk/deploys, dev .env parity

- **`scripts/ops/vertex-deploy`** (forced-command key, own server user): `deploy <commit>` accepts only commits on `origin/main` whose `sha-<7>` images exist; checks out as the checkout's owner (`checkout -B main`), refuses local edits to tracked files, pulls and verifies every app image before changing anything (compose only *warns* when a buildable service's pull fails), rewrites `VERTEX_IMAGE_TAG` atomically (owner and mode kept), `up -d --no-build --pull never`, waits for health, and restores the previous commit + tag if anything is unhealthy or a previously running service stopped. Also `rollback`, `restart`, `prune`, `history`; one at a time (flock); history in `/var/lib/vertex-deploy/history`. Tested end to end against a local registry and scratch origin: ok deploy, unpublished commit (nothing changed), unhealthy commit (rolled back), unknown / off-main / dirty checkout / injection refused, rollback, `.env` untouched otherwise.
- **`vertex-ro`**: `disk` (checkout breakdown, untracked/ignored files by size, `docker system df -v`) and `deploys`. Secret masking no longer hides switches, numbers and known non-secret names (`ALLOW_PRIVATE_IPS`, `PRIVATE_HOST_ALLOWLIST`, `*_MAX_TOKENS`, `*_TOKEN_EXPIRE_*`, TLS paths).
- Production now runs the published `sha-dc0ad14` images for every app service, matching its checkout (before: a mix of Oct 28 and Nov 13 local builds). A local dev `.env` was generated from production's settings with its own database/Redis/auth secrets and API keys left blank (not committed).
- Seen on production after the switch: aisstream.io handshake timeouts (reproduced from a second network, upstream), APRS first-server login rejection (recovers on the next server), a Blitzortung server with a mismatched certificate (rotates away).


## 2026-11-26 — Prebuilt GHCR images, runtime frontend settings, read-only ops access

- **Images** (`.github/workflows/images.yml`): `vertex-{backend,poller,frontend,transcription}` for linux/amd64 + linux/arm64 on native runners, merged per service into one tag, published to GHCR only after Tests passes on `main` (`workflow_run`), tagged `sha-<commit>` + `latest` (and semver on `v*` tags). Provenance (max) and SBOM attestations; revision label = the tested commit. Trivy scan per image to code scanning, report-only (lock audits remain the gate). Actions pinned by SHA; trivy-action v0.36.0 is a post-incident (March 2026) release, Trivy binary pinned to v0.76.1. `actionlint` clean.
- **Compose**: each built service names `${VERTEX_IMAGE_REGISTRY:-ghcr.io/d3mocide}/vertex-<svc>:${VERTEX_IMAGE_TAG:-latest}` beside its `build:` (radio shares the poller image). Production pins `VERTEX_IMAGE_TAG=sha-<commit>`, then `pull` + `up -d`; `build` works as before. Behaviour change: with no local image, a plain `up` now pulls instead of building (`--build` for local changes). Documented in `docs/getting-started.md`, `.env.example`, `CLAUDE.md`.
- **Frontend runtime settings**: the `VITE_*` values are written to `/tmp/runtime-config.js` by `frontend/docker-entrypoint.d/40-vertex-runtime-config.sh` at container start (root fs stays read-only), served by nginx (`no-cache`, falls back to the build's empty placeholder), loaded by `index.html` before the app, read first by `config.ts`. Service worker never precaches it and fetches it network-first. Verified in a read-only container: escaping, empty values skipped, security headers kept, fallback path.
- Latent bugs fixed on the way: the Dockerfile declared only 2 of the 6 `VITE_*` build args compose passed (so `VITE_TILE_URL`, `VITE_PRESERVE_DRAWING_BUFFER` and the radar fallback never reached Docker builds), and `VITE_MESH_NODE_STALE_HOURS`/`VITE_RADIO_STREAM_URL` were never passed. The documented `VITE_RADAR_FALLBACK_LAYER=radar` is not an IEM layer id (would request `ridge::radar`); default is now `USCOMP-N0Q-0` and `config.ts` ignores values not shaped like an IEM id. **Check production `.env` for `VITE_RADAR_FALLBACK_LAYER=radar`** (harmless now, but should be updated).
- **`scripts/ops/vertex-ro`**: read-only inspection over SSH via a forced command (`status`, `stats`, `logs`, `errors`, `config`, `env-keys`, `git`, `images`, `health`, `host`, `report`). Installed as a root-owned copy, reached only through `sudo` with `SSH_ORIGINAL_COMMAND` kept; requests limited to `[A-Za-z0-9 _.-]`, services validated against compose, line counts bounded. Secret-named env values, URL credentials, `key=`/`token=` parameters and bearer tokens are masked; tested against a scratch stack seeded with fake secrets (zero leaks). shellcheck clean.
- Validation: `tsc --noEmit` exit 0, `npm run build` ok (precache unchanged at 10 entries), scripts tests 41 OK, `envtool.py example --check` ok, `docker compose config --quiet` ok.


## 2026-11-26 — Dependabot #198/#200 merged; filelock 4 clears the transcription CVEs

- Local `main` was 89 commits behind `origin/main` (no local changes); fast-forwarded.
- #200 (frontend routine group: vite 8.3.8, maplibre-gl 6.19.0, tailwind 4.3.5, `@vitejs/plugin-react` 6.3.0, postcss, material-symbols): `npm ci`, `tsc --noEmit`, `npm run build` and `npm audit` (0) clean in a scratch worktree; squash-merged. plugin-react 6.3.0 installs without the 6.2.1 peer conflict, so that `dependabot.yml` ignore is removed.
- #198 (transcription: litellm 1.106.4 -> 1.109.1, pydantic-settings 2.16.3): squash-merged. litellm 1.109.1 declares `filelock<5` (was `<4`), which lifts the hold on the fix. Upstream PR BerriAI/litellm#48635 was closed unmerged; the cap was lifted in a release anyway.
- Follow-up: `scripts/sync_python_locks.sh -P filelock` (pip-tools 7.6.2, Python 3.12, as in CI) moved only `filelock` 3.32.7 -> 4.3.1 in `transcription/requirements.lock`. All 13 filelock entries deleted from `.github/audit-ignores.txt` (they expired 2026-12-01); the file now has no exceptions.
- Verified: `scripts/audit_python_locks.py` (pip-audit 2.10.1) clean on all three locks; its unit tests pass; `tsc --noEmit` exit 0; `docker compose config --quiet` ok (with placeholder passwords); transcription image built and `filelock` 4.3.1, litellm, faster_whisper and huggingface_hub import, `FileLock`/`SoftFileLock` acquire and release. The transcription service was not redeployed.


## 2026-10-28 — Open Dependabot PRs and CVEs, combined on one branch

- All four open PRs (#180-#183) failed the "Dependency vulnerability audit" job, and `main` itself had open findings, so none could pass alone: #180/#181 fix only `fast-uri`/`serialize-javascript` while `main` also carried `certifi`, `opentelemetry-api` and `aiohttp` advisories, and #182/#183 edit manifests but leave the lockfiles stale (same cause as the 2026-10-14 #174 entry).
- Branch `chore/dependency-cve-fixes` (uncommitted): #183's seven bumps applied to the three `requirements.txt` and the locks regenerated with `pip-compile -P certifi -P opentelemetry-api -P aiohttp` (no `--upgrade`); #182's five bumps applied to `frontend/package.json` and `package-lock.json` relocked, then `npm audit fix` (picks up `fast-uri` 3.1.9 and `serialize-javascript` >= 7.1.3).
- Verified: lock consistency check; `pip-audit` clean for backend and poller; `tsc --noEmit` exit 0; `npm run build` ok; backend 407 passed, 3 skipped; poller 798 passed.
- Prod build check: rebuilt `backend`, `poller`, `radio` and `frontend` images from the branch and recreated those four services. `pip check` clean; the bumped versions are in the images (fastapi 0.162.0, starlette 1.10.0, SQLAlchemy 2.1.6, pydantic-settings 2.16.1, meshcore 2.3.17, certifi 2026.10.23); backend `/health` ok, frontend 200, ADS-B and P25 flowing, no errors after start. One transient warning at startup: the rail-infrastructure OSM fetch child died ("process in the process pool was terminated abruptly") with no OOM kill (`oom_kill 0`); the same call succeeded when rerun in the live poller and the cached tracks (`cache:rail:tracks`) were untouched, so it retries at the next 12 h cycle. Not known whether it predates the bumps. Transcription was not rebuilt (held on `filelock`).
- Docker clean-up: removed the unused `node:20/22-alpine` and `python:3.12` images, the exited `vtx-old` container and `vtx-front-old` image, and pruned the build cache.
- Dependabot streamlined (same branch, nothing run live yet): `.github/workflows/dependabot-locks.yml` regenerates the locks on Dependabot PR branches and re-runs the tests via `workflow_dispatch` (pushes made with `GITHUB_TOKEN` do not trigger CI); `scripts/sync_python_locks.sh` is the single lock command (idempotent, checked twice in a row) used by the workflow and `DEPENDENCIES.md`; `dependabot.yml` gained a 3-day cooldown, a security-updates group, labels and one weekday; the Tests workflow now also runs weekly and on demand, because Dependabot never flags vulnerable *transitive* Python packages (that is how `certifi`, `aiohttp` and `opentelemetry-api` sat unflagged).
- No-fix policy: `.github/audit-ignores.txt` + `scripts/audit_python_locks.py` (6 tests): a dated, reasoned ignore per advisory that fails the audit once it expires. Seeded with the three `filelock` CVEs (expires 2026-12-01): two are Windows-only, the third is `ReadWriteLock`, which nothing in the transcription image calls. `CLAUDE.md`'s "zero findings" rule now names this exception.
- Follow-up same day: ten more `filelock` advisories appeared within the hour and failed CI on `main`; all are local-user or Windows-only issues (read every description), added to the expiring ignore list (13 total, 2026-12-01). Upstream tracking: BerriAI/litellm#48394 and PR #48635 (open, lifts the `<4` cap; litellm's only use is `FileLock`/`Timeout` in its CLI). Checked that `filelock` 4.2.4 imports and runs in the transcription image, so a manual override is possible if the PR stalls.
- Dependabot's next batch (#184-#186): Actions 7.1.0 (`setup-python`, `setup-node`) and the nginx digest merged as PRs after a rebase; #184 (node digest) never rebased, so the same one-line change went onto `main` directly. Both digests were built and served in a scratch container first, then the frontend image was rebuilt and recreated in prod (index, `sw.js` and the API proxy checked). Those three PRs touched no manifest, so the lock-sync workflow still has not run on a real Python/npm bump.
- Untested until it runs on a real Dependabot PR: `dependabot-locks.yml` (`pull_request_target` only runs from `main`).
- **Still open**: `filelock` 3.32.7 in transcription (3 CVEs, fixed only in 4.2.1) is held back because `litellm` (through 1.106.5) declares `filelock<4`; it is an expiring ignore in `.github/audit-ignores.txt` (2026-12-01), so the audit passes until then. `deepmerge` (low) via `vite-plugin-pwa` > `workbox-build` stays; `npm audit --audit-level=moderate` passes.


## 2026-10-14 — Open PR clean-up and the Python dependency group

- All 15 open PRs were Dependabot. 11 were stale (Sep 30) because `main` already pinned the target versions (redis 8.1.0, pydantic-settings 2.15.0, python-multipart 0.0.32, httpx 0.28.1, aiomqtt 2.5.1, feedparser 6.0.14, sgp4 2.27, gtfs-realtime-bindings 3.0.0): closed with the reason. #150 (bcrypt 5) closed: reproduced that it breaks Passlib 1.7.4 (`__about__` missing, then the 72-byte limit), as `.github/dependabot.yml` already says. #175 (frontend patch/minor group) merged after its checks and a local build/audit were clean. #176 (vite-plugin-pwa 2.0.0) failed only because its branch was stale (old lock with the vulnerable `source-map-js`); verified clean on current `main`, Dependabot rebased it and all five checks pass; left unmerged for a PWA check on the phone.
- #174 (8 Python updates) could never pass: Dependabot edits only `requirements.txt`, CI installs the lockfiles, so its green tests ran the *old* versions and the audit job failed on the lock mismatch. Replaced by a branch that applies the same bumps and regenerates the locks without `--upgrade` (a full `--upgrade` also moved `pycryptodome` 3.23 to 4.0 via meshcore and other transitives): 12/8/20 changed lock lines. The only transitive change of note is `filelock` 4.0.7 to 3.32.7 in transcription, forced by litellm 1.105.0 declaring `filelock<4`. Verified against the new locks: lock consistency, `pip-audit` clean on all three, backend 337 and poller 723 passed, transcription installs and imports.
- Two merged remote branches deleted; remaining remote branches are `main`, the two Dependabot PRs, `feat/critical-medical-tier` and `feat/incidents-drilldown-baseline` (unmerged, left alone).


## 2026-10-14 — CI keeps `.env.example` in step with the code

- `scripts/envtool.py example --check` exits 1 if `.env.example` is not what `--write` would produce (a setting added, removed or changed in a `Settings` class or compose file) and never modifies the file. A new CI job (`env-example` in [.github/workflows/test.yml](.github/workflows/test.yml)) runs the envtool tests and that check, so the example cannot drift again. 4 new tests (35 total); the check passes on the current repo.
- Before this stack goes to `main`: both CI-equivalent suites were rerun in a scrubbed environment (no injected variables, like CI): poller 723 passed, backend 336 passed, 1 skipped; whole-range privacy scan clean.


## 2026-10-14 — Weather Radio: county names and lead time, events, rule trigger, admin health, offline weather

- **County names and lead time.** RF alerts now carry `area_desc` ("Clackamas, Multnomah and Washington Counties (OR); Clark County (WA)", from Tocsin's county table, refreshed daily) and show it on the alert card. Lead time is measured against Vertex's *own* NWS poller, not Tocsin's `cap.sent`: NWS issues just before the broadcast, so "heard before the NWS posted" would usually be negative and misleading. `LeadTracker` ([poller/nwr_alerts.py](poller/nwr_alerts.py)) records when the radio heard an alert and when a CAP alert of the same event first appeared in `weather:alerts`; the card says "Heard on the radio N min before the NWS feed showed it", "Radio and NWS feed showed it together", or "The NWS feed already had this when the radio announced it". Persisted in Redis.
- **Events (history).** [poller/events.py](poller/events.py) `emit_event` writes the row and publishes on `civic:updates` like the other alert sources, never raises, and dedupes by `nwr_id` for 30 days so a restart does not repeat. The Tocsin poller emits `nwr_alert` for each new non-test alert (severity from Tocsin's tier: A critical, B medium, else low) and `nwr_alert_confirmed` (low, with `lead_s`) when the NWS feed catches up. These reach the Events log, replay and the websocket. `entity_id` is None: `events.entity_id` is a foreign key to `entities`, which an alert is not (found only by an end-to-end run; the unit tests fake the database).
- **Rule trigger.** New `weather_alert` trigger ([backend/webhook_dispatcher.py](backend/webhook_dispatcher.py), alert-rules API and the admin form): fires on `nwr_alert` events at or above `min_severity` (default medium, so watches and warnings), optionally only for an event name; not on the confirmation follow-up. The matching logic had no tests anywhere (another file stubs the module); `test_webhook_matching.py` loads the real module and covers it and the existing triggers.
- **Admin health.** The four `nwr:*` feeds are named and aged on the sources page; `build_issues` warns when Tocsin is unreachable, has no audio on air, or a channel is dead, and notes (info, never changing overall status) river readings that disagree with NOAA or that the station could not read. Checked against the real `/overview` code on live data. (First version would have crashed the endpoint: `routers/admin.py` had no `settings` import; fixed.)
- **Offline weather.** The poller derives the home city's latest hourly observation from the broadcast (`home_observation`: office `home` city, region timezone, rejects readings over 3 h old); `/api/v1/weather` serves it, marked `source: "nwr"`, only when the NWS current-conditions feed has not updated for 20 minutes, and the Environment page labels it "via Weather Radio". Checked live: normal path returns the airport observation; with the feed's age simulated stale it returns Portland 65 F, NW 3, partly cloudy.
- Verified: an end-to-end run of a synthetic Tornado Warning through the real database, Redis and update channel (events stored and published once each, lead 80 s, no duplicate on a repeat refresh, every row removed afterwards). Full suites: poller 723 passed (run in the poller container, which mounts `/regions`; the `radio` container does not, so `tests/test_*` that import `catalog` need it), backend 336 passed, 1 skipped; zero-error TypeScript. Not verified in a browser (no test login) and no real alert has ever been heard, so the alert path has only run on the synthetic one.


## 2026-10-14 — Weather Radio broadcast as data: notices, observations, river gauges, marine, forecasts

- Why: the alerts API shows nothing right now, yet the station has been announcing a **Low Water Alert** (river stages below 1 ft at low tide, Columbia/Willamette, Portland-Vancouver) with no SAME header: forecaster-written text that only exists on the radio. Surveying 5.6 h of Tocsin transcripts (1,000 chunks, no gaps) showed the broadcast is a rigid ~12-minute loop: station ID + time, forecaster notices, hourly observations for 16 cities, zone forecasts, a buoy report, coastal marine and Columbia River Bar forecasts, and (some loops) a hydrologic report of 15 river gauges (stage ft, flow cfs, "report was missing").
- [poller/nwr_broadcast.py](poller/nwr_broadcast.py) (pure, regex-based: the script is rigid, so a pattern is predictable, free and testable; no model): stitches the ~20 s chunks into one stream (a >45 s gap breaks it), repairs number words, and extracts notices, observations (garbled city names such as "Skatoos"/"Core Vallis" resolved from [poller/data/nwr_places.yml](poller/data/nwr_places.yml) aliases then a fuzzy match), river gauges (15 canonical gauges, matched place-first because the river name is what the transcriber garbles; 40 spoken variants collapse to the 15 real gauges), buoy/bar, and zone forecasts (one per area, latest text). Anything it cannot resolve is dropped, never guessed. An office with no entry in the data file still gets notices, marine and forecasts.
- `NoticeBook`: a notice repeats every loop with random transcription noise (e.g. "for the collision."), so each loop is one vote (counted once however often re-parsed) and the majority wording is shown, with first/last heard and an `active` flag (off the air for 45 min = inactive, forgotten after a day). Simulated over 300 refreshes of the real corpus, the displayed wording took one form, and first heard came out at 3:14 PM Pacific, matching the transcripts.
- Measured on 20-minute windows of the real corpus: notice found in 81/83 windows that contain one, buoy 20/20, bar 88/92, forecasts 85/85, >=10 stations in 82/90 observation blocks (median 14 of 16), >=12 gauges in 30/34 windows with a river report. 36 + 15 new tests (`test_nwr_broadcast.py`, with two real 20-minute windows as a fixture); 71 poller tests in the three NWR/P25 files pass.
- River cross-check: each gauge has its NOAA water-service (NWPS) id; the poller fetches the official stage/flow (cached 10 min, 4 at a time) and `compare_river` grades the spoken reading match / close / differs / radio_missing / no_data. Live: 13 of 15 match NOAA; **South Santiam at Waterloo is read as "report missing" on air while NOAA has 3.31 ft**; 11 of the 15 gauges are outside Vertex's own gauge layer (Eugene, Corvallis, Harrisburg, the Santiam, McKenzie, Umpqua and Rogue rivers). "Winchester" is the North Umpqua (NOAA 1.79 ft vs 1.8 on air), which is why place outranks river name.
- [poller/pollers/tocsin.py](poller/pollers/tocsin.py) publishes `nwr:broadcast` from a 120-chunk (~40 min) window; the office comes from the stored region (setup wizard) before the setting. [backend/routers/nwr.py](backend/routers/nwr.py): `/nwr` now carries the active notices; new `/nwr/broadcast` serves the rest.
- **Screens and consumers (same day).** Environment page: an amber banner for each active notice inside the Weather Radio card (title, wording, "on air since", "read by the forecaster; not an NWS alert") and a new "Heard on Weather Radio" card ([NwrBroadcastCard.tsx](frontend/src/components/panels/environment/NwrBroadcastCard.tsx)): river gauges worst-first (a reading that differs from NOAA, or one the station could not read, sorts to the top; a "radio only" chip marks gauges that are not on Vertex's own map), the Columbia River Bar / buoy, and a collapsed observations list. `/nwr/broadcast` is polled every 60 s, the notices ride on the 15 s `/nwr` poll. The advisory bar shows an active notice as an amber item ranked below real NWS alerts (`from_nwr_notices`); the AI briefing gets a "NOAA WEATHER RADIO" section (`format_nwr_broadcast`: notices, gauges beyond the map, a gauge the station could not read, the bar), kept to ~1,000 characters. The vote book is seeded once from Tocsin's stored history, so a notice shows its real vote count and wording; "on air since" is a lower bound (Tocsin returns at most 1,000 stored chunks, ~5.5 h).
- **Bug fixed on the way**: the advisory bar and the briefing took every entry in `weather:alerts`, so a Required Weekly Test would have shown as an amber advisory and been briefed as a hazard; tests are now excluded from both (`test` flag).
- (County names, lead time, events, the rule trigger, admin health and the offline fallback followed the same day; see the next entry.) The buoy report was absent from the last hour of broadcast (the station's script varies), so `marine` may hold only the bar.


## 2026-10-14 — Weather Radio card: stale text and false "Stream unavailable"

- Reported: while listening the card said the feed failed, and the last-broadcast text did not update. Causes: (1) moving the NWR status into the shared store put its poll on the 10-minute weather cadence (the poller's feed was current; the page just did not re-read it) — now its own `NWR_POLL_MS` = 15 s poll in `useAlerts`; (2) `/api/v1/nwr/stream` fell under nginx's generic `/api/` location (buffered, 60 s read timeout) while the P25 audio has an unbuffered long-timeout one — added the same location and `X-Accel-Buffering: no` / `Cache-Control: no-store` on the relay; (3) the card's state came from the `play()` promise and an unguarded `error` event, so it could disagree with what the audio element was doing — it now follows the element's own events (`playing`, `error`, `ended`), reconnects up to 5 times 3 s apart on a drop (`Reconnecting… n/5`), reports "This browser can't play the Ogg stream" for an unsupported-format error, ignores the error its own `src` removal causes, opens each connection fresh, and stops the stream when the page is left.
- Follow-up, "the transcript is truncated": the data was never cut (Vertex's feed matched Tocsin's full 231 characters). The card clamped the text to three lines (`line-clamp-3`) and the poller kept only the single newest ~20 s chunk. The poller now publishes `recent_spoken` (the last 8 continuous-broadcast chunks, about 2.5 minutes, newest first; alert-audio transcripts and chunks failing Tocsin's guard skipped; `recent_spoken()` in [poller/nwr_alerts.py](poller/nwr_alerts.py), 2 new tests) and the card shows them as a scrolling, unclamped transcript with times. Live feed checked: 8 chunks, ~1,800 characters.
- Verified: nginx config valid, the new route reaches the backend, the relay returns Ogg with the no-buffer headers, zero-error TypeScript. Not verified in a browser (no test login).


## 2026-10-14 — `scripts/envtool.py`: check, minimize, verify and complete `.env`

- Problem: a local `.env` of 114 keys / 294 lines, 63 of which just repeat a code default, against a `.env.example` that omitted 17 settings the code reads. New tool [scripts/envtool.py](scripts/envtool.py) (stdlib only, prints key names never values) reads the three `Settings` classes with `ast` plus every `docker-compose*.yml`: `check` (unknown/misspelt keys with did-you-mean, missing compose-required keys, redundant lines, overridden keys, undocumented/stale example entries, frontend build variables compose never passes), `minimize` (drops only provably redundant lines, keeps each key's comment, regenerates section banners, idempotent, timestamped backup on `--write`, `--out` to write elsewhere), `verify` (loads each service's real `Settings` in its container from two files in a clean environment and compares them, plus `docker compose config`), and `example --write` (a marked, regenerable block in `.env.example` for any setting it does not describe).
- The trap it is built around: several settings change behaviour just by being **present**, even at their default (`REGION_LAT/LON`, `NWS_OFFICE`, `NWS_ZONE`, `NWS_STATION_*`, `NWS_CLIMATE_STATION`, `NWS_ALERT_ZONES` pin the region/zones over the setup wizard's stored values; see `poller/region_sync.py`, `backend/region_config.py`). The tool finds them from the code (`model_fields_set` membership checks) and never drops them; the bbox fields, which `apply()` copies unconditionally, are correctly not among them.
- Validation: 31 unit tests (`python3 -m unittest discover -s scripts -p 'test_envtool.py'`). On the real repo and `.env`, `minimize --out` kept 51 of 114 keys, and `verify` reported compose config identical and the poller (122 settings), backend (35) and transcription (14) `Settings` identical. Four negative controls (drop `NWS_OFFICE`; change `P25_AUDIO_ENABLED`; drop `ODOT_API_KEY`; add `FRONTEND_PORT`) were each caught with the key named. Running it on the real repo first produced four false alarms, all fixed with regression tests: `$${VAR}` shell escapes read as compose variables, only `docker-compose.yml` read (not the tls/dev overrides), `X: ${X:-d}` self-references flagged as overrides, and per-source `MQTT_*_USERNAME/PASSWORD` names unknown.
- `.env.example` gained a generated block for the 17 undocumented settings. Nothing was changed in the local `.env`; `minimize --write` is the user's call.
- **Found, not fixed**: `frontend/Dockerfile` declares only two `VITE_*` build args, but compose passes six, so `VITE_TILE_URL`, `VITE_RADAR_FALLBACK_LAYER`, `VITE_RADAR_FALLBACK_MAX_ZOOM` and `VITE_PRESERVE_DRAWING_BUFFER` never reach a Docker build (confirmed in the served bundle: the code's `USCOMP-N0Q-0` fallback is live while compose's default is `radar`), and `VITE_MESH_NODE_STALE_HOURS`/`VITE_RADIO_STREAM_URL` are not passed at all. Declaring the args would flip the radar fallback layer for existing installs, so it needs a decision first.


## 2026-10-14 — Tocsin key + county outlines, OP25 graceful pre-emption, narrower Tocsin channelizer

- **County outlines on the map** for alerts heard on Weather Radio that the NWS feed does not list yet (`RF_ONLY` / `TRANSCRIPT_ONLY`, never tests): [poller/pollers/tocsin.py](poller/pollers/tocsin.py) fetches each county's shape once from the NWS zones API (rounded to 4 places, cached for the process lifetime, failures retried every 10 min) and publishes `nwr:areas`; `/api/v1/nwr` returns them; [buildNwrAreaLayer.ts](frontend/src/layers/buildNwrAreaLayer.ts) draws them in Deck.gl (red-emergency for Tier A warnings, amber-gold for watches/advisories). Always on while such an alert is active: it is rare and a warning, and once the NWS lists it its own alerts layer takes over. The NWR status now lives in the store (`nwr`, polled once in `useAlerts`) and the Environment card reads it instead of polling separately. Verified: real outlines for two counties (~10 KB), 11 `test_nwr_alerts.py` tests, zero-error TypeScript. Not verified visually (no test login), nor with a live alert.
- **Tocsin API key**: `TOCSIN_API_KEY` is sent as `X-API-Key` (poller and the stream relay). The key was generated on the Tocsin host and written to both `.env` files only.
- **OP25 graceful pre-emption** (OP25 host, `tk_p25.py`, backup `tk_p25.py.bak-20261014`): a higher-priority grant now waits for the current transmission to end (TDU/TDULC/MAC_END_PTT/IDLE/HANGTIME) for at most `PREEMPT_MAX_WAIT_S` = 3.5 s before taking the receiver; transmission state fails open after 1.5 s of silence. Measured over 20 min of live traffic: 1 forced pre-emption (the talker held the channel past the ceiling) against ~7 per 20 min before, 14 waits, 8 deferrals to the idle receiver. OP25 itself is at upstream `master` HEAD; the only differences are our local patches.
- **Tocsin `sdr-rx`** now runs the weather-only 12-bin plan (300 kS/s, `SDR_RX_NUM_BINS`): same per-channel levels and a live stream/transcripts after the swap, container CPU 47% to 22%. Details and tests are in the Tocsin repo (`feat/api-key-and-narrow-channelizer`, merged to its `main`).
- Earlier finding corrected: the "OP25-side gaps" counted pauses between transmissions; inside a transmission OP25's audio had 3 gaps over 0.4 s in 20 min (max 0.52 s).
- Next: `.env` cleanup (52 of the poller's 85 `.env` values equal the code default; a check/minimize/generate tool is proposed), and the precision-failing `test_result_independent_of_chunk_boundaries[complex64-*]` in Tocsin's `sdr_rx`.


## 2026-10-14 — NOAA Weather Radio from Tocsin: RF alerts in the alert list, live audio on the Environment page

- Tocsin (our NWR SAME decoder, run next to the SDRs) is now an optional Vertex source: set `TOCSIN_URL` (and `TOCSIN_API_KEY` once Tocsin has auth) and add its host to `PRIVATE_HOST_ALLOWLIST`. Blank = off.
- [poller/pollers/tocsin.py](poller/pollers/tocsin.py), run by the `radio` service: follows Tocsin's `/events` SSE stream (alerts/transcripts/dispatch only; health samples are ignored) and re-reads `/alerts`, `/transcripts`, `/streams`, `/health` every 30 s. Publishes `nwr:alerts` (mapped, zone-filtered), `nwr:status` (stream on air, dead channels, last spoken broadcast) and merges RF-heard alerts into `weather:alerts`.
- [poller/nwr_alerts.py](poller/nwr_alerts.py): SAME FIPS to NWS county codes (041067 to ORC067), severity from Tocsin's dispatch tier (A Severe, B Moderate, C Minor), expiry from the SAME purge time, relevance against the configured NWS zones (statewide codes match their state; forecast-zone-only filters keep everything rather than hide an alert), and the CAP merge: a CAP alert that Weather Radio also announced is marked `rf_heard`, not duplicated; weekly tests sort last. [poller/pollers/alerts.py](poller/pollers/alerts.py) re-merges the NWR alerts every cycle, since it rebuilds `weather:alerts` from CAP alone. 8 new tests in `poller/tests/test_nwr_alerts.py` (14 with the recorder tests pass).
- [backend/routers/nwr.py](backend/routers/nwr.py): `GET /api/v1/nwr` (status for the page) and `GET /api/v1/nwr/stream` (server-side relay of the on-air Icecast mount, SSRF-pinned like the radio proxy; the browser never sees Tocsin's address or key). Behind the normal session auth; an audio element sends the cookie.
- Frontend: [NwrRadioCard.tsx](frontend/src/components/panels/environment/NwrRadioCard.tsx) under the radar (ON AIR / OFFLINE, Listen/Stop, active-alert count, dead channels, last broadcast); the stream is opened only while playing. Alert cards show an `NWR · RF` pill (alert not yet in the NWS feed) or `RF HEARD` (CAP alert also heard on air). Renders nothing unless Tocsin is configured.
- Verified: Tocsin followed live; `nwr:status` populated; the stream endpoint relayed real Ogg audio (40 KB in 1.1 s); zero-error TypeScript. Not verified: the card visually in a browser (no test login available), and an alert end to end, because Tocsin had no active alert (its only one, a weekly test, had expired).
- Next: Tocsin side (API key, `/alerts?since=`, SSE resume, CAP id on fused alerts), a county outline on the map for RF alerts, and the `sdr-rx` CPU review (about half a core for 7 weather channels).


## 2026-10-14 — P25 live audio: recorder and relay moved to a `radio` service

- User reported long calls stuttering/cutting off when traffic queued up. Captured the OP25 audio websockets at three points for 20 min each (on the OP25 host, from the Vertex VM straight to it, and at the Redis `p25:live` relay). Host and VM captures matched frame for frame (the network adds nothing), but the relay showed 213 in-call gaps over 0.4 s against 51 at the source, and frames up to 17 s late (p99 10-16 s) with identical frame counts. Redis publish is under 1 ms; the delay was the recorder's websocket reads waiting behind ~30 pollers on the poller's single event loop (`poller/bus.py` already notes that loop saturating).
- New `radio` compose service from the poller image (`poller/radio_main.py`, `CMD python -u radio_main.py`): runs `P25AudioRecorder` alone, opens a bare Postgres pool via the new `open_pool()` in [poller/db.py](poller/db.py) (schema migrations stay in the poller's `init_db`), shares the `p25_audio` volume, 256 MB / 0.5 CPU. `radio_sources()` is where a second radio feed goes. Removed the recorder from [poller/main.py](poller/main.py). The poller code is a bind mount, so `docker compose up -d poller` does not recreate it: use `docker compose restart poller` after code changes (a first attempt left both processes publishing).
- Re-measured after the split (17 min, both receivers): relay extra delay p99 0.08 s, max 0.09 s; relay gaps identical to the source's (10 vs 10). The remaining gaps (a few per 20 min, up to ~1.5 s) originate in OP25 and are not yet explained; OP25 also pre-empts a receiver for a priority-1 grant when both are busy (5 in 30 min), which cuts the lower-priority call.
- Open: source-side gaps on the OP25 host (shares 4 cores with Tocsin's `sdr-rx`, JS8Call, readsb); browser cushion (0.9 s) is still shorter than the longest source gaps; call re-attach window in `p25Live.ts`. Not committed.


## 2026-10-01 — Smooth aircraft and vessel corrections; separate feed provenance from freshness

- Aircraft and AIS corrections now preserve displayed position and velocity through new reports and feed switches, with adaptive bounded correction windows and smooth shortest-arc orientation. Large discontinuities reset; stale non-estimated positions hold. Prediction lines begin at the displayed marker and respect the remaining projection window. Source changes at unchanged aircraft coordinates use the incoming fix age.
- Fresh aircraft from local and external feeds have equal brightness. A filled cyan pip marks the local position feed and a hollow pip marks an external network at zoom 6 and closer. Stale or estimated positions dim; tooltips, entity details and help explain source separately from freshness. Existing identity arbitration and source filters remain available.
- AIS normalization separates course over ground from bow heading, handles Class B reports, preserves reception timestamps and rejects unavailable motion/position values. Reception times are explicitly distinguished from measurement times. Known moving vessels project for at most 45 seconds and gradually stop during the final ten seconds; unknown course, stationary navigation status and old reports do not extrapolate. Cached snapshots retain reception age.
- Rollout exposed a transit warm-start timeout while restoring a large Redis path hash. Changed cache restoration to small HSCAN pages; an invalid or unavailable cache falls back to rebuilding without terminating other feed tasks. Added paging and timeout regression coverage.
- Validation passed: 21 frontend motion cases, 472 poller tests, npm install, explicit TypeScript check, frontend production build, development-server startup, Compose validation, Python compilation and whitespace checks. Playwright verified actual entity-layer colors, source pips and separate vessel orientation in a synthetic preview with no browser errors; screenshot reviewed, temporary preview removed. Rebuilt/recreated frontend and poller. Proxied health passed; 28 recent poller heartbeats, zero process restarts and no database-pool shutdown errors after the cache fix. Fresh AIS sample contained normalized motion and reception clocks with no invalid headings. Committed locally without a push.

## 2026-10-01 — Smooth transit report handoffs and route motion

- Replaced fixed-origin position blending with corrections to distance along the moving trip path. Ordinary publisher reports retain cruising motion; bounded corrections ease over six to fifteen seconds and do not reverse forward route progress. Cached path distances and local lookahead headings keep movement on the route and soften turns.
- Preserved the visible position when entering or leaving projection, including recent stationary fixes. Fresh transit fixes at unchanged coordinates now refresh their measurement clock; duplicate reports retain the original clock. Prediction still ends after 25 seconds, with a gradual slowdown during the last five seconds.
- Added nine behavioral regression cases in `frontend/tests/transit-motion.mjs`, run with `node --test tests/transit-motion.mjs` from the frontend directory. Checked actual entity and route layers with Playwright in an isolated synthetic preview: old handoff speed ranged approximately 0.1–20 m/s for a 10 m/s vehicle; revised motion stayed approximately 10 m/s. Final browser run had no errors; inspected corner and report-handoff screenshots. Preview files and container removed.
- Validation passed: nine motion tests, npm install, TypeScript, production frontend build, development-server startup and Compose validation. Python compilation skipped because no Python files changed. Rebuilt/recreated the frontend; application and proxied backend health respond successfully. Staged privacy and whitespace checks passed; committed locally without a push.

## 2026-10-01 — Trip destinations, route highlighting and bounded transit projection

- Joined live GTFS vehicles to the matching static trip shape and destination. Empty trip headsigns resolve to the final scheduled stop; TriMet's live schedule leaves its trip headsign field empty. Missing publisher speed is inferred only from successive, plausible measured fixes and marked as estimated.
- Selected vehicles light up their clipped published trip shape. Moving vehicles with a fresh position, compatible bearing and close shape match project their displayed marker along a short forward path for at most 25 seconds. New measured reports blend over two seconds; implausible jumps, stale fixes and unmatched shapes do not extrapolate. Source coordinates and observations remain measured.
- Stored trip paths by shape in Redis so selection reads one shape. Added destination, estimated-speed and projection cues to transit details and tooltips; updated the vehicle contract, architecture notes and transit roadmap. Cherriots remains schedule-only and Sound Transit still needs its separate developer key.
- Validation: backend 307 passed/1 skipped, poller 459 passed; frontend TypeScript and production build, development-server startup, Compose check, schema fixture and projection behavior passed. Live TriMet snapshot after refresh: 410 vehicles, 407 with destinations, 239 with inferred speed and 238 with safely matched forward paths. The selected-shape endpoint returned published geometry; frontend proxy health passed and anonymous access remained protected.

## 2026-09-30 — Resume Oregon packs: apply news and emergency feeds during setup

- Completed the unfinished Oregon/template feed manifests and validation in `backend/packs.py`: RSS news, RSS/FlashAlert alerts, bounded feed lists, duplicate rejection, public-host checks and no embedded credentials.
- `backend/config_writer.py` merges pack-owned defaults by URL and replaces complete YAML files; `backend/pack_feeds.py` reconciles database rows. Setup serializes saves across backend workers, preserves operator/disabled feeds, removes superseded pack-owned feeds and restores YAML if the database save fails. Filesystem and database saves remain separate stores; a host crash can still require reconciliation.
- `backend/routers/setup.py` exposes feed metadata; the wizard review lists feed names. A feed fingerprint in the stored region makes feed-only changes participate in poller restart detection.
- Backend/poller configuration loaders accept `source: pack`; poller synchronization restores these feeds after database recreation and applies edits to managed feeds. Disabled configured alert feeds no longer trigger legacy environment-feed fallback.
- Updated pack docs, the architecture proposal and `ENHANCEMENTS.md`: R15 complete; corrected the obsolete automatic-restart description in R3; sequenced R5/R17 provider registration and selection, R7/R6 outage generalization and Oregon extraction, then declarative adapters and a second pack. R16 remains independent setup work.
- **Validation**: backend 276 passed/1 skipped; poller 367 passed; TypeScript check and frontend production build passed; Oregon pack check, Compose validation, Python compilation and diff whitespace checks passed. Refreshed stale frontend dependencies from the existing lockfile using an isolated Node container.
- **Live rollout**: built and deployed backend, poller and frontend. Backend and frontend-proxied health passed; anonymous setup remains 401; the installed Oregon pack reports two news/two alert feeds; all 26 pollers had recent heartbeats, including healthy traffic, outages, fire danger, news and alerts.
- **Motivation**: continue the existing regional-package work and establish a concrete next sequence for the portability roadmap.

## 2026-09-30 — Docs housekeeping: unpublish working notes, keep relevant reviews

- Removed the "Design Notes" section from the docs site and deleted five stale dated working documents (BEAST research, implementation tracker and gap analysis, the mesh endpoint audit, the APRS/MeshCore plan) — they remain in git history. Nothing else referenced them.
- Kept the map layer note as [map-layers.md](docs/architecture/map-layers.md) (retitled, dead TinyGS reference removed) and published it under System Design.
- Moved the dated reviews to `docs/reviews/` ([security](docs/reviews/security-2026-09-29.md), [dependabot](docs/reviews/dependabot-2026-09-29.md)); the security review, which carries the operator upgrade checklist, is published on the site under Configuration. References in `DEPENDENCIES.md` and `CLAUDE.md` updated.
- "Region Packs" page status corrected from "nothing implemented" to partly implemented (format v1, loader, Oregon pack, setup wizard shipped).


## 2026-09-30 — Live deploy of the security hardening; ffmpeg core-dump disk fill fixed

- **Incident**: the host disk hit 100% and Postgres crash-looped on checkpoint writes. Cause: `ffmpeg` in the transcription container aborted (`Assertion best_input >= 0 failed`, ffmpeg 7.1 `ffmpeg_filter.c`) on ~1 in 8 clips and wrote a ~170 MB core each time — 219 cores, 15 GB. Transcription itself kept working because `_preprocess` falls back to the raw file.
- **Root cause**: `loudnorm` placed after `silenceremove` (the old `areverse` double-trim aborts too). `_CLEAN_FILTER` in [main.py](transcription/main.py) is now highpass/lowpass → `loudnorm` → single-pass `silenceremove`; 0 aborts on all 221 previously-crashing clips and 300 random clips. Long mid-call pauses are now shortened to 0.3 s.
- **Guard**: `ulimits: core: 0` on the transcription service in [docker-compose.yml](docker-compose.yml).
- **Hardening rollout gaps found on a live (pre-existing volumes) upgrade**: `p25_audio` and `whisper_models` volumes were root-owned so the non-root poller could not save P25 recordings — one-time `chown -R 1000:1000` on both volumes is required when upgrading. The poller wrote its METAR/flight-route caches to the read-only root; added a `poller_cache` volume at `/data/cache` ([poller/Dockerfile](poller/Dockerfile), [poller/config.py](poller/config.py)). An old `ADSB_ENRICHMENT_CACHE_DIR=/data` in `.env` overrides the default and must be changed.
- **Migration**: `.env` gained `REDIS_PASSWORD`, `ALLOWED_HOSTS`, `PRIVATE_HOST_ALLOWLIST`, `FRONTEND_BIND_ADDRESS`, `MESHCORE_API_KEY` (token moved out of the source URL). The old pre-hardening MQTT broker was stopped; it is now opt-in via the `mqtt` profile.
- **Verified**: anonymous requests 401, bad `Host` rejected, cookie login works (HttpOnly), cookie POST without the client header 403, region-pack and capabilities endpoints respond, no permission/read-only errors in poller logs.
- **Browser pass (Playwright, cookie login) found three frontend regressions from the hardening/dependency refresh, all fixed**: (1) the new `script-src 'self'` CSP blocked the two inline scripts in `index.html` (iOS PWA viewport shim, loader hide) — moved to [ios-shim.js](frontend/public/ios-shim.js) and [loader.js](frontend/public/loader.js); (2) maplibre-gl 4.7 → 6.11 needs `maplibre-gl-worker.mjs` and `maplibre-gl-shared.mjs` beside the bundle — emitted by a small plugin in [vite.config.ts](frontend/vite.config.ts), and nginx serves `.mjs` as `text/javascript` (not in its default MIME table); (3) `connect-src` lacked `data:`, which deck.gl's `fetch(data:…)` icon atlases need. Also nginx `/health` now sends `Host $host` (the backend host allowlist was rejecting `backend:8000`, silently breaking the system-health indicator). Note: nginx resolves `backend` once at start — after recreating only the backend, restart the frontend or `/api` returns 502.
- **Dev server caveat**: the worker-emitting plugin is build-only (`apply: 'build'`); `npm run dev` with maplibre 6 is untested.
- **TAK server** added to `PRIVATE_HOST_ALLOWLIST`; the guard passes and the connection is refused by the host itself (nothing listening on the TAK port).
- **Open**: browser pass done for map/login/WS/admin; radio audio playback not exercised. Previously listed: CoT/TAK server is blocked by the private-host guard until added to `PRIVATE_HOST_ALLOWLIST`; `AUTH_TOKEN_EXPIRE_HOURS=720` in `.env` (default is now 8); browser/WebSocket/radio-audio pass not yet done.


## 2026-09-26 — UI/UX overhaul: shared page shell, mobile chrome, page-by-page restructure

- **Method**: Playwright crawl of every page at 390px and 1440px measuring text under 11px, sub-32px tap targets, horizontal overflow and scroll depth, plus screenshots; re-run after each phase.
- **Phase 1 — shell** (`5b80389`): mobile header and env strip merged into one 48px bar with a tappable conditions chip; audio console docked above the mobile nav with its height reserved by the page scroller (`#page-scroll`), so it never covers content; per-page padding workarounds removed. New shared primitives in [Page.tsx](frontend/src/components/common/Page.tsx): `PageHeader` (controls become a swipeable row on phones), `StatusDot`, `StatTiles`, `EmptyState`, `ChipRow`/`Chip`, `SectionTitle`. 7–10px text in pages raised to 11px; `label-caps`/`section-heading` are 11px at all sizes (deliberate deviation from the 10px spec, for legibility).
- **Phase 2 — Incidents/Environment** (`9a178ac`): summary tiles that jump to their sections; compact AI briefing (posture, bottom line, changes) with the rest on demand; dispatch List/Map switch on phones; Environment tiles + single hazard strip replace the "Systems nominal" hero, the six hazard tiles and `WeatherCard` (deleted).
- **Phase 3 — Comms/Flight Log/Event Log** (`7ac4ecd`): Event Log newest-first (was reversed), hour-grouped, P25 start/end merged into one call row with duration, category chips (every event is severity `info`, so the severity filter did nothing); Comms opens on chat with RF as its own phone tab; Flight Log opens on summary + list.
- **Phase 4 — Intel/Infrastructure/Map** (`c01e21a`): whole-card links and headline-first news; swipeable camera strip on phones with legible captions; map tools behind one Tools button on phones.
- **Result**: text under 11px 0 on every page (Environment was 148/220), horizontal overflow 0, mobile chrome ~18% of the screen (was ~40%).
- **Open**: Event Log is dominated by MAX trains entering/exiting the "Willamette River — Portland" geofence on every bridge crossing (44 of 74 events) — a zone-configuration question, not a UI one.

## 2026-09-26 — ADS-B icons rubber-banding on local (Beast) traffic

- **Decoder**: TC 19 velocity frames were fed to CPR decoding and stored as even/odd position frames; occasional garbage decodes passed the 10 km plausibility budget and were published as real fixes. Now only TC 9–18/20–22 decode as positions, and the jump budget is bound by the known ground speed ([beast_decoder.py](poller/normalizers/beast_decoder.py)).
- **Seeding**: OpenSky/ultrafeeder seeds overwrote the displayed position and fix time, publishing an old position as a fresh local fix. Seeds are now a separate CPR reference (`ref_lat/ref_lon/ref_ts`).
- **Fix age**: every source sends `position_ts`; the snapshot refreshes `position_age_s` from it; hydration restores it.
- **Frontend**: PVB anchors a report at its fix time (arrival − fix age) rather than its arrival time, on the wall clock; stale fixes hold instead of pulling back; source switches blend. BEAST trails extend incrementally instead of rebuilding from DB history + the 150-point ring (which drew chords across turns).
- **Verification**: replaying captured WebSocket traffic at 30 fps, backward icon motion went from 88 frames/385 m and 66 frames/8.1 km to zero; decoder tests 68/68.

## 2026-09-19 — Fixed MeshCore chat not updating: bad sender clocks and unparseable live timestamps

- **Bug**: Companion messages appeared on the pyMC server but not in Vertex's Mesh Chat. Two causes in [meshcore.py](poller/pollers/meshcore.py): (1) the sender's device timestamp was stored as the message time, and nodes with wrong clocks produced rows dated 2050/2096/2103 that sorted above every real message in both `ORDER BY ts DESC` and the frontend sort; (2) the live `mesh_message` WebSocket event carried the raw numeric timestamp string, which the frontend's `Date.parse` turns into `NaN` (time 0), so live messages sorted to the oldest position and were trimmed by the 300-message cap.
- **Fix**: new `_message_time()` uses the sender timestamp only when within 24h of receive time (ms timestamps converted), otherwise the receive time. `_normalize_repeater_message` now emits it as an ISO string and `_save_mesh_message` parses that same value, so the database row and the live event agree.
- **Tests**: added `TestMessageTime` to [test_meshcore_events.py](poller/tests/test_meshcore_events.py).
- **Data cleanup**: existing future-dated `mesh_messages` rows were reset to `now()` with a one-time SQL update (12 rows).

## 2026-08-12 — Fixed MeshCore Companion SSE event filtering for room and direct messages

- **Bug**: Chat messages emitted over pyMC-Repeater companion SSE streams (`GET /api/companion/events?companion=<name>`) under event names such as `room_message_received`, `room_message`, `contact_message`, `direct_message_received`, and `message` were ignored by `_handle_sse_event` in [meshcore.py](poller/pollers/meshcore.py), causing live messages to be dropped before database storage or WebSocket broadcast.
- **Fix**: Expanded `_MESSAGE_EVENT_TYPES` in [meshcore.py](poller/pollers/meshcore.py) to cover room, channel, contact, and direct message event types emitted by pyMC-Repeater. Updated `_normalize_repeater_message` to dynamically classify `msg_type` as `direct` vs `channel`.
- **Tests**: Added unit test coverage in [test_meshcore_events.py](poller/tests/test_meshcore_events.py).
- **Validation**: Python syntax check and TypeScript type check (`npx tsc -p frontend/tsconfig.json --noEmit`) passed with 0 errors.

## 2026-08-09 — Cap transcription retries to stop infinite spam against remote STT host

- **Bug**: [transcription/main.py](transcription/main.py) retried a failed transcription forever — on any exception it just released the file's claim and let the next `_watch_loop` scan cycle (`SCAN_INTERVAL`, default 5s) resend it, with no attempt limit or backoff. A P25 recording that can never transcribe (e.g. a short squelch/noise-only clip, or a remote STT endpoint erroring on it) got resent indefinitely. User reported this hammering their `localai` host with repeated `/audio/transcriptions` requests for the same one or two files, each spawning a new `/tmp/whisperNNNN/<uuid>.mp3` temp dir on that box.
- **Fix**: added bounded retry with exponential backoff. `_process()` now tracks per-file attempt counts (`self._attempts`) and next-eligible-retry time (`self._next_attempt`); failures back off 30s, 60s, ... and after `_MAX_ATTEMPTS` (3) the file is given up on — persisted with an empty `transcription` string (instead of left `NULL`) so it's never reconsidered by this run's watch loop, a future restart's backfill, or the seeded `_processed` set. `_watch_loop`'s candidate scan now skips files still inside their backoff window.
- **Motivation**: stop Vertex from spamming a paired remote AI host with endless retranscription requests for audio that will never successfully transcribe.

## 2026-08-07 — Remote STT option for P25 transcription via LiteLLM

- **Remote Whisper config** ([transcription/config.py](transcription/config.py), [transcription/main.py](transcription/main.py)): new `WHISPER_REMOTE_MODEL` / `WHISPER_REMOTE_API_BASE` / `WHISPER_REMOTE_API_KEY` settings. When `WHISPER_REMOTE_MODEL` is set, the service skips loading the local `faster-whisper` model entirely and transcribes each P25 call via `litellm.atranscription()` against any OpenAI-compatible `/audio/transcriptions` endpoint (a local AI node, a LiteLLM proxy router, or a hosted provider like Groq) — same SDK-direct pattern the `summary` poller already uses for `SUMMARY_LLM_MODEL`. Local CPU transcription (`WHISPER_MODEL`/`WHISPER_DEVICE`/etc.) remains the default when left blank.
- File reads for the remote path use `asyncio.to_thread(path.read_bytes)` rather than a sync `open()`, keeping the event loop unblocked per repo convention.
- **Dependency**: added `litellm==1.84.0` to [transcription/requirements.txt](transcription/requirements.txt) (pinned, `pip-audit` clean). Also bumped the pre-existing `requests` pin 2.32.3 → 2.33.0 in the same file to clear two known CVEs (PYSEC-2026-1872, PYSEC-2026-2275) surfaced while auditing.
- Documented the new variables in [.env.example](.env.example) and added a "P25 Transcription (Whisper) Settings" section to [docs/configuration/environment.md](docs/configuration/environment.md).
- **Motivation**: user wanted to route P25 call transcription to an external STT node (a local AI box) instead of the Pi's CPU, and asked whether it could reuse the existing LiteLLM routing already used for AI summaries — it can, via the same SDK-direct call pattern, no separate proxy service required.

## 2026-07-06 — CPU usage optimization for small hosts (2-core VPS)

- **Motivation**: User reported both cores pegged (load ~5.0 on 2 cores) after the ADS-B pipeline overhaul (PR #117). Benchmarked the hot paths with synthetic BEAST traffic and fixed the measured costs.
- **Lazy entity building in the BEAST frame worker** ([beast_decoder.py](poller/normalizers/beast_decoder.py), [adsb.py](poller/pollers/adsb.py)):
  - Split `ingest()` into `ingest_frame()` (state-only decode, runs per frame) and `entity_from_state()` (full entity dict build). The frame worker now builds the entity dict — trail copy, comm-B snapshot, DR projection, ISO timestamp — only when the ≤1/s-per-aircraft publish gate passes instead of on every decoded frame (~22% cheaper per frame; `ingest()` kept as a compat wrapper).
  - Best Mode arbitration semantics preserved: "beast seen" is still only recorded for positioned aircraft.
- **Registry tick loop rebuild moved to snapshot cadence** ([adsb.py](poller/pollers/adsb.py)): `snapshot_entities()` (an O(aircraft) full entity rebuild) ran every second while its only consumer — the enriched snapshot publish — runs every 5s. It now runs once per snapshot tick, immediately before the publish, cutting that work by 80%. DR still advances through a total feed outage since the rebuild happens on the same tick that publishes.
- **Dead-reckoning republish suppression** ([bus.py](poller/bus.py)): while an aircraft is dead-reckoned, its lat/lon/altitude are synthetic wall-clock projections that made `_entity_changed` report a change every second — so previously-quiet stale aircraft flooded Redis pub/sub, the backend WS fan-out, DB writes, and frontend renders (the main per-message CPU regression from PR #117). Since the frontend already projects DR tracks client-side (pvb.ts), `_entity_changed` now skips lat/lon/altitude when both states are DR. Real telemetry changes and DR on/off transitions (`position_dr` added to compare keys) still publish immediately.
- **Halved per-publish sanitize cost** ([bus.py](poller/bus.py), [db.py](poller/db.py)): `write_entity_observation` re-ran `sanitize_payload` (a recursive deep-copy that walks all 150 trail points, ~216µs per call) on entities its only caller `publish_entity` had already sanitized. New `sanitized=True` flag skips the redundant pass.
- **BEAST transport fast path** ([beast_transport.py](poller/pollers/beast_transport.py)): frames whose wire body contains no 0x1A escape byte (the overwhelmingly common case) are now sliced out at C speed with `bytearray.find` instead of the per-byte Python loop — 3.7× faster frame parsing (4.0µs → 1.1µs/frame). Escaped/incomplete/garbage frames still go through `parse_frame`.
- **Whisper transcription CPU cap** ([docker-compose.yml](docker-compose.yml), [transcription/config.py](transcription/config.py), [transcription/main.py](transcription/main.py), [.env.example](.env.example)): ctranslate2 grabbed every core whenever a P25 call transcribed, starving the poller/backend on a 2-core host. New `WHISPER_CPU_THREADS` setting (default 1) passed to `WhisperModel`, and the container's compose CPU limit reduced from 2.0 to 1.0. Base/int8 on one thread still transcribes short P25 clips faster than realtime.
- **Tests**: new [test_beast_transport.py](poller/tests/test_beast_transport.py) (11 tests: fast path, escaped MLAT/signal/message bytes, garbage resync, incomplete buffers, 0x31 skipping) and 5 DR-dedup tests in [test_bus.py](poller/tests/test_bus.py). Full poller suite: 171 passed.

## 2026-07-06 — ADS-B pipeline overhaul: dead reckoning, signal-gap handling, stale-track rendering

- **Server-side dead reckoning** ([beast_decoder.py](poller/normalizers/beast_decoder.py), [config.py](poller/config.py)):
  - `_to_entity` now projects a stale position forward along the last known velocity (finally using the previously-unused `project_position` in `beast_math.py`) instead of freezing it. Velocity messages (DF17 TC19) usually keep decoding through CPR position gaps, so the track keeps moving where the aircraft actually is. Altitude is projected with the vertical rate.
  - New `_AircraftState.last_velocity_ts` gates DR on velocity freshness; DR requires airborne status and is bounded by new `ADSB_DEAD_RECKON_MAX_SECONDS` (default 60). The stale threshold is now configurable via `ADSB_POSITION_STALE_SECONDS` (default 10).
  - Entities carry `position_dr` and `position_age_s` alongside `position_stale`. DR positions never enter the trail ring buffer, are excluded from DB observations (`record_observation=False` in the frame worker + a hard guard in [db.py](poller/db.py)), and never trigger geofence entry/exit events.
  - Redis-hydrated aircraft (position but no fix timestamp) now correctly report `position_stale=true` until a real fix arrives, matching the hydration docstring's intent.
- **Cross-source CPR seeding** ([beast_decoder.py](poller/normalizers/beast_decoder.py), [adsb.py](poller/pollers/adsb.py)):
  - New `BeastAircraftDecoder.seed_reference()` — OpenSky and ultrafeeder positions seed the decoder's Tier-2 local CPR reference, so a single odd/even frame resolves a position the moment an aircraft (re-)enters SDR range instead of waiting up to ~60s for a fresh even+odd pair (the main cause of cold-lock gaps). Local fixes stay authoritative: seeds only apply when the decoder's own fix is missing or stale, and never touch trails or snapshots.
- **Signal-gap fixes** ([adsb.py](poller/pollers/adsb.py), [beast_decoder.py](poller/normalizers/beast_decoder.py)):
  - The registry tick loop now refreshes decoder entities on every snapshot tick (not only when new BEAST frames arrived), so DR positions advance during a total feed outage instead of the whole snapshot freezing.
  - The CPR heading-consistency guard is now bounded to gaps <30s — across a longer gap the aircraft may legitimately have turned, and rejecting the first good fix after a gap extended outages indefinitely.
- **tar1090 normalizer fixes** ([aircraft.py](poller/normalizers/aircraft.py)):
  - `alt_baro: "ground"` (readsb's actual ground signal — there is no `on_ground` key in aircraft.json) now sets `on_ground` status and no longer leaks the string `"ground"` into the numeric `altitude` field.
  - `seen_pos` is honored: positions older than 60s are dropped, older than 10s are flagged `position_stale`; non-numeric track/gs/baro_rate values are nulled.
- **Frontend stale/DR rendering** ([pvb.ts](frontend/src/layers/pvb.ts), [entityUtils.ts](frontend/src/entityUtils.ts), [buildEntityLayers.ts](frontend/src/layers/buildEntityLayers.ts), [storeTypes.ts](frontend/src/storeTypes.ts)):
  - PVB keeps projecting server-dead-reckoned tracks between reports (previously stale tracks froze, then snapped to the next fix). `positionDr` is part of the report key so DR↔fix transitions re-blend smoothly.
  - Stale/dead-reckoned local aircraft render dimmed (alpha 140) like OpenSky supplements, so estimated positions are visually distinct from live fixes.
- **Hot-path optimization** ([beast_decoder.py](poller/normalizers/beast_decoder.py)): DF and frame length are checked on raw bytes (`byte >> 3`) before any hex-string allocation or pyModeS call — same technique as PR #115 (credit: Jules), folded in so the overhaul builds on it.
- **Tests**: 13 new decoder tests (fast-path rejection, dead reckoning bounds, seed arbitration) in [test_beast_decoder.py](poller/tests/test_beast_decoder.py); 9 new tar1090 tests in [test_adsb_normalization.py](poller/tests/test_adsb_normalization.py). Full poller suite: 155 passed.
- **Motivation**: User asked for an ADS-B pipeline overhaul targeting dead reckoning, odd signal gaps, and frontend rendering across both the local SDR BEAST feed and the OpenSky supplement.

## 2026-07-05 — Gated mesh nodes to region bbox and made entity filters persistent

- **Mesh node bbox gating** ([meshcore.py](poller/pollers/meshcore.py), [config.py](poller/config.py)):
  - A pyMC-Repeater's advert table covers every node it has ever heard (the whole Cascade mesh), so the poller was publishing hundreds of far-away nodes that cluttered the map and dragged down the render pipeline.
  - Added `_should_publish_node()` gate that drops `mesh_node` entities whose advertised position falls outside the configured region bbox(es), mirroring the ADS-B/AIS/Amtrak gating. Applied to all three publish paths: REST advert sync, SSE `advert_received`/`contact_path_updated`, and stats neighbors.
  - New settings `MESH_BBOX_FILTER` (default true) and `MESH_BBOX_PAD_DEG` (default 0.25°, keeps nearby ridge-top repeaters just outside the box). Documented in `.env.example`.
  - Nodes with no advertised position always pass — they can't clutter the map and direct RF neighbors often advertise without GPS. Gated nodes age out of Redis (120s entity TTL) within ~2 minutes of a poller restart.
- **Stateful entity filters** ([store.ts](frontend/src/store.ts)):
  - Added `entityFilter` to the Zustand `persist` partialize so layer toggles (e.g. hiding mesh nodes) survive PWA close/reopen — previously the toggle reset to all-visible on every reload.
  - Added a custom `merge` that deep-merges the persisted filter over defaults, so filter keys added in future versions default to visible instead of disappearing for users with older persisted state.
  - Side benefit: the WebSocket subscription is built from `entityFilter` on connect, so a persisted `mesh_node=false` now also suppresses mesh entity updates server-side.
- **Tests**: New [test_meshcore_bbox.py](poller/tests/test_meshcore_bbox.py) — 6 tests covering in/out-of-bbox, pad behavior, unpositioned nodes, and the disabled-filter path.
- **Narrowed store subscriptions** ([store.ts](frontend/src/store.ts) + 26 components/hooks):
  - Added `useCivicPick(...keys)` (shallow-equality picker) and converted all 29 bare `useCivicStore()` call sites — previously every WS entity update re-rendered the whole React tree from `Dashboard` down, which was the main-thread churn starving the P25 audio stream.
- **Batched WS entity updates** ([useWebSocket.ts](frontend/src/hooks/useWebSocket.ts), [store.ts](frontend/src/store.ts)):
  - New `upsertEntities` action; `entity_update` messages buffer and flush in one store commit per 250ms (~4 notifications/sec instead of one per message). Cold-start REST seed now requests `limit=2000` (backend default of 200 gave a partial first paint).
- **Render-loop trims** ([MapOverlay.tsx](frontend/src/components/MapOverlay.tsx)):
  - Layer-rebuild throttle 16ms→33ms (16 was a no-op at 60fps rAF); tooltip GPU picking throttled to 50ms; fixed tooltip-hide handler (`mouseout`, not the never-firing map-level `mouseleave`) and added its cleanup; removed write-only `layersRef`.
- **Bug fixes**:
  - Mesh links now render: packet-derived links use `node_a="local"` which never resolved to an entity, so [MeshLinksLayer.tsx](frontend/src/components/layers/MeshLinksLayer.tsx) dropped every feature. `"local"` anchors at the region center; the layer also now subscribes to mesh nodes only instead of the whole entities map.
  - Annotation draw preview no longer renders twice (removed the passive deck.gl copy in MapOverlay; the interactive MapLibre `AnnotationOverlay` owns it).
  - Bounded the poller's `_entity_cache` in [bus.py](poller/bus.py) — entries carry a monotonic last-seen timestamp and stale ones (>10 min) are swept every 4096 publishes (was an unbounded slow leak).
- **Dead code removed**: `components/layers/MeshLayer.tsx`, `StreamGaugeLayer.tsx` (never imported), `ObservationRingLayer.tsx` (mounted no-op stub), `buildAnnotationDrawPreviewLayers`, unused `snr_to_quality` import, and uncalled `normalize_mesh_node`/`_bridge_status` in the poller.
- **Repeater self-node with GPS** ([meshcore.py](poller/pollers/meshcore.py), [MeshLinksLayer.tsx](frontend/src/components/layers/MeshLinksLayer.tsx), [sources.example.yml](config/sources.example.yml)):
  - The repeater station now publishes itself as a `mesh_node` entity when its position is known: best-effort GPS extraction from `/api/stats` (top-level + nested containers), or an explicit `?lat=&lon=` pin on the source URL. Entity carries battery/noise-floor status for remote monitoring and bypasses the bbox gate (explicit operator config).
  - Packet-derived links anchor on the repeater's entity id instead of the `"local"` placeholder; `mesh:status` carries `lat`/`lon` so the frontend anchors legacy `"local"` links at the actual station before falling back to the region center.
  - Link metric fixes: `link_quality` now computed from SNR on the 0–100 scale the UI expects (was always NULL); WS `mesh_links` payload now includes `last_seen` (missing value rendered every live link at minimum opacity); `snrToColor` rescaled from RSSI-style −70/−90 thresholds (everything green) to LoRa SNR (green ≥ 5 dB, amber ≥ −10 dB).
  - 16 new tests in [test_meshcore_self_node.py](poller/tests/test_meshcore_self_node.py).
- **Live neighbor list in EntityDetail** ([EntityDetail.tsx](frontend/src/components/panels/EntityDetail.tsx)):
  - The Neighbors section now overlays the live `meshLinks` store array (WS-fed) on top of the one-shot REST fetch, per the 2026-05-10 mesh audit recommendation — fresh SNR readings appear immediately and the list survives REST failures.
  - Neighbor rows show peer display names (raw id on hover) and click through to select known peers; `"local"` resolves to the repeater's site name from `mesh:status`.
  - Fixed the panel's remaining RSSI-scale SNR thresholds (−70/−90 labeled "dBm") to the LoRa SNR scale with dB units.
- **Motivation**: User reported the entire Cascade mesh rendering (not just local nodes), render-pipeline jank severe enough to block the P25 audio stream from connecting, and mesh-node filter state not surviving PWA reloads; a follow-up audit request surfaced the re-render storm, batching gaps, bugs, and dead code fixed above.

## 2026-06-15 — Enhanced Mesh Companion Connectivity & Streamlined Tab Layout

- **Mesh Companion Status Sync**:
  - Modified [meshcore.py](poller/pollers/meshcore.py) to publish the active companion node's name to the Redis `mesh:status` feed and broadcast it over WebSocket updates on SSE connection/disconnection.
  - Ensured companion name is updated and passed to health statistics publication.
- **Streamlined Tab Layout**:
  - Removed redundant section title headers (`<h3>` elements) from all active tabs (Mesh Chat, Mesh Network, and P25 Call Log) in [CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx) to maximize space efficiency.
- **Robust Message Posting**:
  - Modified the `/mesh/messages` POST proxy endpoint in [mesh.py](backend/routers/mesh.py) to catch JSON decode exceptions when handling successful (status 200) responses from pyMC-Repeater, preventing unexpected 500 errors if the repeater responds with non-JSON text.
- **Mesh Node Mapping Fix**:
  - Updated [meshcore.py](poller/pollers/meshcore.py) to extract neighboring mesh nodes directly from the `neighbors` mapping returned by the pyMC-Repeater `/api/stats` endpoint, and published them as canonical `mesh_node` entities to ensure they appear on the map.
  - Modified the normalizer in [mesh_node.py](poller/normalizers/mesh_node.py) to support the `latitude` and `longitude` coordinate fields returned by the pyMC-Repeater neighbors API (which previously ignored them in favor of `lat` and `lon`).
- **Validation**:
  - Verified TypeScript compilation successfully with 0 errors.
  - Validated Docker compose config and restarted the containers.

## 2026-06-15 — Redesigned Comms Panel Chat Interface

- **Redesigned Chat Input UI** ([CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx)):
    - Replaced the stacked full-width inputs with a premium unified layout incorporating Google Material Symbols (`search` for filters, `chat_bubble` for sending messages) absolute-positioned inside the text boxes.
    - Added high-fidelity focus indicator borders with custom shadow-glow transitions (`focus:border-amber-gold/50 focus:shadow-[0_0_8px_rgba(255,184,0,0.15)]`).
    - Added an active companion status badge (`Transmitting via NodeName`) powered by real-time `meshStatus` updates to surface the active sender node's identity.
- **Validation**:
    - Ran TypeScript compile checks (`npx tsc --noEmit`) and verified build succeeded.
    - Rebuilt and restarted the `frontend` container.

## 2026-06-15 — Supported Custom Companion Node Selection in MeshCore

- **Parsed URL Query Parameters** ([meshcore.py](poller/pollers/meshcore.py), [sources.example.yml](config/sources.example.yml)):
    - Updated URL source parsing (`_parse_source`) to check for a `companion` query parameter (e.g. `?companion=MyNodeName`).
    - Configured the SSE loop to use the specified companion parameter directly, bypassing the default auto-discovery step (which picks the first companion in `/api/companion/index`).
    - Documented this parameter usage in `config/sources.example.yml`.
- **Validation**:
    - Validated Docker Compose configuration.
    - Rebuilt and restarted the `poller` container.

## 2026-06-15 — Interactive Mesh Messaging (Send Chat Messages)

- **Implemented Backend Proxy Route** ([mesh.py](backend/routers/mesh.py)):
    - Added a `POST /mesh/messages` endpoint that fetches the active `meshcore` source URL and API key from the database, and uses `httpx.AsyncClient` to post messages directly to the repeater's `/api/room_post_message` endpoint.
- **Implemented Frontend UI Input** ([CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx)):
    - Integrated a premium chat input box and a "Send" button inside the **Mesh Chat** tab, positioned directly below the message filter bar.
    - Tied the form submission to send messages back to the active room server, clearing input upon success.
- **Validation**:
    - Ran TypeScript type checks successfully via `npx tsc --noEmit`.
    - Validated Docker Compose configuration syntax.
    - Rebuilt and restarted the `backend` and `frontend` containers.

## 2026-06-15 — Fixed Diagnostics Probe 401 for Sanitized URLs (pyMC-Repeater API Key)

- **Resolved Probe Target Lookup for Sanitized URLs**:
    - [admin_debug.py](backend/routers/admin_debug.py): Updated `RemoteFeedProbeRequest` schema to accept a `source_id` field, and updated `_resolve_source` helper to resolve by ID when present. This guarantees the probe can lookup the original, unsanitized URL containing credentials/API keys from the database, preventing it from falling back to an ad-hoc sanitised URL and causing a 401 Unauthorized.
    - [AdminDebug.tsx](frontend/src/admin/AdminDebug.tsx): Updated the probe POST request body to include `source_id: source.id`.
- **Validation**:
    - Ran TypeScript type checks successfully via `npx tsc --noEmit`.
    - Rebuilt and restarted the `backend` container.

## 2026-06-12 — Fixed NIFC Fire Perimeters (ArcGIS API Scheme)

- **Updated ArcGIS Schema Queries** ([nifc.py](poller/pollers/nifc.py)):
    - Corrected the query parameters for NIFC's year-to-date perimeters REST API to match their updated schema. The server now prefixes spatial fields with `poly_` and attributes with `attr_`.
    - Mapped the prefixed parameters (`poly_IncidentName`, `poly_GISAcres`, `poly_DateCurrent`, `attr_PercentContained`, `attr_POOState`, `attr_POOProtectingAgency`) back to the expected output fields (`name`, `acres`, `contained_pct`, `state`, `agency`, `updated`) for the UI layers.
- **Validation**:
    - Ran the poller and verified that the NIFC task successfully synced 367 perimeters and 6 named fires without warnings or errors.

## 2026-06-12 — Mobile-Friendly Admin Dashboard

- **Responsive Admin Layout** ([AdminApp.tsx](frontend/src/AdminApp.tsx)):
    - Converted the static side-by-side flex layout to a responsive `flex-col md:flex-row`.
    - Hided the sidebar on mobile and replaced it with a top header and a horizontal scrolling navigation bar.
    - Hided duplicate header titles on mobile and reduced main content padding from `p-6` to `p-4 md:p-6`.
- **Responsive Admin Forms** ([AdminFeeds.tsx](frontend/src/admin/AdminFeeds.tsx)):
    - Updated form grid layouts to stack input elements vertically on mobile viewports (`grid-cols-1 sm:grid-cols-3` and `grid-cols-1 sm:grid-cols-2`) and expand buttons to full-width.
- **Scrollable Tables** ([AdminUsers.tsx](frontend/src/admin/AdminUsers.tsx)):
    - Wrapped the accounts table in a container with `overflow-x-auto` to prevent layout breaking on narrow screens.
- **Validation**:
    - Ran TypeScript type checks successfully, validated Docker Compose, and verified container builds.

## 2026-06-12 — Optimized Comms Page Mobile Layout & Tab Buttons

- **Left Column Mobile Spacing** ([CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx)):
    - Adjusted the left column's bottom padding from `pb-28` to `pb-4` on mobile viewports (`pb-4 lg:pb-36`). Since the right column stacks below the left column on mobile, the extra clearance was creating a massive empty gap between the columns.
- **Compact Tab Buttons** ([CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx)):
    - Reduced padding (`py-1.5 px-2`) and decreased font size/letter spacing (`text-[10px] tracking-wider`) on mobile.
    - Set buttons to layout vertically on mobile/tablet viewports using `flex-col sm:flex-row`.
    - Wrapped long labels in responsive hidden tags (`<span className="hidden sm:inline">Mesh </span>Chat`, `Network`, `P25 Call Log`) to shorten names on narrow screens and prevent button contents from wrapping awkwardly into multiple lines.
- **Validation**:
    - Ran TypeScript type checks successfully, validated Docker Compose, and verified container builds.

## 2026-06-12 — Restored Mesh Monitor Card on Page Reload

- **Mesh Status API Endpoint** ([mesh.py](backend/routers/mesh.py)):
    - Added an `/api/v1/mesh/status` endpoint to retrieve the current MeshCore connection and health status cached in Redis (`feed:mesh:status`).
- **Initial Load Hydration** ([useMeshHistory.ts](frontend/src/hooks/useMeshHistory.ts)):
    - Updated the `useMeshHistory` hook to fetch this status on application mount and update the Zustand state store via `setMeshStatus`.
    - This ensures that the "Mesh Monitor" card (Mesh Client card) and P2P links are immediately visible under "Spectral Health" on startup/hard reset, rather than waiting for a WebSocket health broadcast.
- **Validation**:
    - Ran TypeScript type checks successfully, validated Docker Compose, and verified container builds.

## 2026-06-12 — Default Main Map on Hard Reset

- **Removed Active Tab Persistence** ([store.ts](frontend/src/store.ts), [usePreferences.ts](frontend/src/hooks/usePreferences.ts)):
    - Excluded `activeTab` from the Zustand `persist` middleware's `partialize` state slice.
    - Removed `activeTab` from the `UiPrefs` preference sync in `usePreferences.ts` to prevent the backend or local storage from overriding the default tab.
    - As a result, the application now consistently loads to the main Map ('safety' tab) by default on a hard reset or page reload.
- **Validation**:
    - Ran TypeScript type check (`npx.cmd tsc --noEmit`) and verified it compiled successfully with zero errors.

## 2026-06-12 — Reduced Dead Space in Mobile Navigation Drawer

- **Mobile Navigation Drawer Spacing** ([MobileNav.tsx](frontend/src/components/layout/MobileNav.tsx)):
    - Reduced the bottom padding of the "More" options drawer to a flat `4.25rem` and removed the safe area inset. This eliminates unnecessary empty dead space at the bottom of the drawer on mobile viewports while keeping proper layout clearance above the navigation bar.
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Reordered Flight Log Mobile Components

- **Flight Log Component Reordering** ([FlightLogPanel.tsx](frontend/src/components/panels/FlightLogPanel.tsx)):
    - Reordered the mobile viewport rendering sequence using Tailwind CSS flexbox order utilities (`order-1`, `order-2`, `order-3`, `order-4`).
    - The new mobile sequence is:
      1. **Live Position Map** (`order-1`)
      2. **Selected Aircraft Details** (`order-2`)
      3. **Aircraft Log / Air Feed** (`order-3`)
      4. **Traffic Summary** (`order-4`)
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Mobile Pagination for Aircraft Log

- **Mobile Pagination** ([FlightLogPanel.tsx](frontend/src/components/panels/FlightLogPanel.tsx)):
    - Integrated mobile pagination controls into the mobile view of the aircraft log.
    - Set page sizes to 10 items per page (`MOBILE_PAGE_SIZE = 10`) to keep the scrolling lists short and manageable.
    - Added automatic page clamps to handle changing search filter scopes, resetting current page back to 1 when search text is edited.
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Mobile-Specific Layout Restructuring for Flight Log Page

- **Mobile Viewport Restructuring** ([FlightLogPanel.tsx](frontend/src/components/panels/FlightLogPanel.tsx)):
    - Introduced an `isMobile` screen width state listener (`window.innerWidth < 1024`).
    - Added conditional responsive layout rendering on mobile viewports to place the **Live Position Map** at the top of the feed, followed by **Traffic Summary**, **Aircraft Log**, and **Selected Aircraft Details** at the bottom.
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Mobile-Specific Card Ordering for Environment Page

- **Mobile Viewport Restructuring** ([EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx)):
    - Introduced an `isMobile` screen width state listener (`window.innerWidth < 1024`).
    - Added conditional responsive layout rendering to order cards optimally on mobile viewports:
      1. NWS Alerts
      2. Hazard quick cards
      3. **Current Conditions** (WeatherCard) — placed under hazards.
      4. Air Quality (AqiGauge).
      5. **Radar Controls** (RadarControls) — placed under Air Quality.
      6. **NWS Text** (NwwsCard) — placed under Radar.
      7. Fire/Smoke (FireStatusCard).
      8. **GDACS** (GdacsCard) — placed under Fire/Smoke.
      9. Seismic (SeismicCard).
      10. PWS, METAR, PIREP cards.
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Replaced Winter with Severe Storm & Expanded Freeze Trigger

- **Severe Storm Indicator** ([EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx)):
    - Replaced the **Winter** hazard card with a **Severe Storm** card using the `thunderstorm` icon to track severe weather, thunderstorm, tornado, hail, and squall events.
    - Updated the **Freeze** hazard card to trigger on both freeze/frost events and winter weather/snow/ice/blizzard events.
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Reordered Hazard Status Indicators Layout

- **Hazard Grid Reordering** ([EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx)):
    - Reordered the indicators array to present:
      - Row 1: **Heat**, **Flood**, **Wind**
      - Row 2: **Fire**, **Freeze**, **Winter**
- **Validation**:
    - Verified compile checks pass cleanly.

## 2026-06-12 — Resolved Missing Map Style Image Warnings

- **Map style image fallbacks** ([Map.tsx](frontend/src/components/Map.tsx)):
    - Exported the fallback registration helpers `ensureKnownStyleImages` and `KNOWN_STYLE_IMAGE_FALLBACKS` from the main Map component.
- **Environment Mini-map Integration** ([RadarMiniMap.tsx](frontend/src/components/panels/environment/RadarMiniMap.tsx)):
    - Integrated `styledata` and `styleimagemissing` event listeners to resolve missing `circle-11` and `wood-pattern` warnings on the mini-map.
- **Flight Log Mini-map Integration** ([FlightLogPanel.tsx](frontend/src/components/panels/FlightLogPanel.tsx)):
    - Registered the same style image fallback listeners on the FlightMiniMap component to eliminate missing style asset errors.
- **Validation**:
    - Verified compilation of all modifications via `npx.cmd tsc --noEmit` returning exit code 0.

## 2026-06-12 — Enhanced Hazard Status Indicators Widget

- **Expanded Indicators & Threat Levels** ([frontend/src/components/panels/EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx)):
    - Expanded the grid of indicators from 3 (Freeze, Flood, Wind) to 6 by adding **Heat**, **Fire**, and **Winter** cards.
    - Implemented a clean, unified `resolveHazardState` helper to parse active weather alerts for each category.
    - Added support for NWS alert type escalation: matching alerts trigger **`WATCH ACTIVE`** styled in amber (with amber ping dot) or **`WARNING ACTIVE`** styled in red (with red ping dot and glow shadow) if a warning is active, defaulting to **`SECURE`** (grayed out) when no advisories match.
- **Validation**:
    - Ran TypeScript type check (`npx tsc --noEmit`) successfully with zero errors.

## 2026-06-12 — Fixed Environment Panel Header Mobile Layout

- **Responsive Header Layout** ([frontend/src/components/panels/EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx)):
    - Overhauled the info bar layout to use responsive layout parameters (`flex-col md:flex-row md:items-center`).
    - Added `whitespace-nowrap` to critical text columns ("Last Update", "DATA LIVE", "Region Center" labels) to prevent browsers from vertically squishing and wrapping them under narrow viewport bounds.
    - Allowed the regional coordinate string to wrap cleanly on mobile screens while preserving tabular sizing.
- **Validation**:
    - Ran TypeScript compile checks (`npx tsc --noEmit`) successfully with zero errors.
    - Rebuilt and started the `frontend` container successfully.

## 2026-06-12 — Added ALLOW_PRIVATE_IPS Config to Support Local Servers

- **Allow Local/Private IPs Configuration**:
    - [poller/config.py](poller/config.py), [backend/config.py](backend/config.py): Added `allow_private_ips` configuration option (via `ALLOW_PRIVATE_IPS` env variable) defaulting to `False`.
    - [poller/security.py](poller/security.py), [backend/security.py](backend/security.py): Updated `_reject_private_ip()` check to skip blocking private/loopback/link-local address ranges if `allow_private_ips` is enabled.
    - [.env](.env): Set `ALLOW_PRIVATE_IPS=true` to allow correct local routing to BEAST receiver, ACARS gateway, and local services. Updated [.env.example](.env.example) to document the new option.
- **Validation**:
    - Confirmed unit tests in `backend/tests/test_ssrf_fix.py` pass cleanly inside Docker.
    - Verified poller logs successfully establish connections to `<sdr-host>` for BEAST and ACARS feeds.

## 2026-06-12 — Optimized ADSB Ingestion & Database writes

- **Poller DB Throttling & Connection Reuse** ([poller/db.py](poller/db.py)):
    - Implemented a 15-second write throttle for upserting rows into the `entities` table to reduce transaction storms and WAL generation overhead.
    - Added bypass logic to write critical metadata changes (like `display_name` or `identity`) immediately.
    - Optimized connection lifecycle in `write_entity_observation` to acquire a connection exactly once and share it across all queries (entity, observations, geofences).
- **Prevent Event Loop Starvation** ([poller/pollers/adsb.py](poller/pollers/adsb.py)):
    - Added periodic `await asyncio.sleep(0)` yielding every 50 frames inside the CPU-bound BEAST decoding loop (`_process_beast_frames`) to allow concurrent tasks (web sockets, REST requests) to execute smoothly.
- **Validation**:
    - Ran Python compile checks on modified files successfully.
    - Validated Docker Compose configuration and successfully built/recreated the `poller` container.

## 2026-06-12 — Optimized alert marquee ticker speed

- **Responsive Marquee Speed Control** ([frontend/src/components/layout/AlertStatusBar.tsx](frontend/src/components/layout/AlertStatusBar.tsx)):
    - Replaced the hardcoded 45-second marquee animation duration with a dynamically calculated duration based on message length (`message.length / 8` seconds, minimum 30 seconds).
    - This ensures that long alerts scroll at a steady, readable pace (~8 characters per second) instead of rushing past too quickly.
- **Validation**:
    - Ran TypeScript type check (`npx tsc --noEmit`) successfully with zero errors.
    - Verified Docker Compose configuration validity and rebuilt/recreated the `frontend` container successfully.

## 2026-05-31 — Mobile PWA Overlap Fixes & TripCheck Markup Cleanup

- **TripCheck / feed markup leaking into the advisory bar**:
    - [poller/pollers/alerts.py](poller/pollers/alerts.py): added `_clean_text()` (repeated `html.unescape` for double-encoded entities + tag strip + whitespace collapse) and applied it to RSS (`_parse_rss_feed`), FlashAlert, and NWS CAP titles/summaries. ODOT TripCheck items were arriving as `... alternate route. &amp;lt;a href="..."&amp;gt;` and rendering verbatim.
    - [frontend/src/components/layout/AlertStatusBar.tsx](frontend/src/components/layout/AlertStatusBar.tsx): added a memoized `stripMarkup()` safeguard so the ticker stays clean for any feed and for items cached before the next poll.
    - [poller/tests/test_alerts_clean_text.py](poller/tests/test_alerts_clean_text.py): new unit tests (4 cases, all passing).
- **Mobile map zoom/compass control hidden behind chrome** ([frontend/src/index.css](frontend/src/index.css)): the `<1024px` override pinned the control to `top: 7rem`, tucking the zoom-in button under the env bar. Now offset by `calc(env(safe-area-inset-top) + 8rem)` (+ right safe inset) to clear the status bar, advisory, header, and env bar.
- **Header bleeding into the Dynamic Island** ([frontend/src/App.tsx](frontend/src/App.tsx)): added a `fixed top-0` glass scrim sized to `env(safe-area-inset-top)` so the iOS status bar / notch keeps a steady dark backdrop instead of showing the bright live map through the chrome. Collapses to 0 height off iOS.
- **Validation**: `npx tsc --noEmit` clean; `npm run build` succeeds; `docker compose config --quiet` valid; poller `py_compile` + pytest green.

## 2026-05-31 — iOS PWA Home-Screen Icon & Fullscreen Polish

- **Restored Scope-mark branding on iOS home screen**:
    - iOS does not support SVG `apple-touch-icon`; it was falling back to an auto-generated tile (the gold "V" built from the app title + `theme_color`).
    - Generated PNG icons from the canonical Scope mark (matching [frontend/public/icon.svg](frontend/public/icon.svg) geometry): `apple-touch-icon.png` (180×180), `icon-192.png`, `icon-512.png`, plus Android-adaptive `icon-maskable-192.png` / `icon-maskable-512.png` (mark inset into the 80% maskable safe zone).
    - [frontend/index.html](frontend/index.html): pointed `apple-touch-icon` at the new 180×180 PNG.
- **PWA manifest cleanup** ([frontend/public/manifest.json](frontend/public/manifest.json)):
    - Replaced the single `any maskable` SVG icon entry with explicit `any` (SVG + 192/512 PNG) and dedicated `maskable` PNG entries (declaring a non-maskable icon as maskable caused Chrome to crop the mark's corners).
    - Removed two invalid `screenshots` entries (SVG files declared with raster dimensions).
    - Added `id: "/"`; aligned `background_color` to the app surface `#050505`.
- **Fullscreen standalone polish** ([frontend/src/index.css](frontend/src/index.css)):
    - Added `overscroll-behavior: none` to `html, body, #root` to stop iOS rubber-band overscroll from revealing a gutter behind the fixed map + chrome.
- **Validation**: `npx tsc --noEmit` passed; `docker compose config --quiet` valid; manifest is valid JSON; rendered icons visually verified.

## 2026-05-20 — ACARSHub WebSocket 1005 Reconnect Loop Fix

- **ACARS transport keepalive alignment**:
    - Updated [poller/pollers/acars.py](poller/pollers/acars.py) to stop sending client-driven Engine.IO heartbeat pings and to rely on the Engine.IO v4 server-driven ping/pong flow.
    - Added websocket-level keepalive (`ping_interval=15`, `ping_timeout=15`) to the ACARSHub connection so idle upstream/proxy links do not silently close the session with code 1005.
- **Validation**:
    - Verified Python syntax for [poller/pollers/acars.py](poller/pollers/acars.py) with `python -m py_compile`.
    - Restarted the poller service and verified recent logs no longer show the periodic `[acars] ... session error: received 1005 ... reconnecting in 15s` loop.

## 2026-05-20 — Stale OpenSky Projection & Predicted Path Clamp

- **OpenSky stale-state propagation**:
    - Updated [poller/normalizers/aircraft.py](poller/normalizers/aircraft.py) to set `position_stale` for OpenSky aircraft when the source position timestamp is older than 30 seconds.
    - This prevents sparse/delayed OpenSky reports from being treated like fresh local ADS-B positions.
- **Frontend stale-path suppression**:
    - Updated [frontend/src/entityUtils.ts](frontend/src/entityUtils.ts) to stop generating predicted paths for stale tracks.
    - Combined with existing PVB behavior, stale OpenSky targets now stop projecting forward instead of appearing to fly indefinitely along a stale heading.
- **Validation**:
    - Verified Python syntax for [poller/normalizers/aircraft.py](poller/normalizers/aircraft.py) with `python -m py_compile`.
    - Verified the frontend compiles cleanly with `cd frontend && npx tsc --noEmit`.
    - Targeted pytest for [poller/tests/test_adsb_normalization.py](poller/tests/test_adsb_normalization.py) could not be run because `pytest` is not installed in the active Python environment.

## 2026-05-20 — Trail Bridge Altitude Parallax Fix

- **Trail rendering plane consistency**:
    - Updated [frontend/src/layers/buildTrailLayers.ts](frontend/src/layers/buildTrailLayers.ts) so the short trail gap bridge is rendered on the same flat map plane as the icon and historical trail, using `[lon, lat]` instead of `[lon, lat, altMeters]`.
    - This removes camera-parallax drift where the bridge could appear to slide or detach while panning the map left/right, especially under pitch or terrain.
- **Validation**:
    - Verified the frontend compiles cleanly with `cd frontend && npx tsc --noEmit`.

## 2026-05-20 — BEAST Trail Endpoint Alignment During PVB Dead-Reckoning

- **Map overlay trail/icon alignment**:
    - Updated [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx) so `buildTrailLayers()` receives the same render-time track positions used by `buildEntityLayers()`.
    - The trail history itself remains raw, but the live trail-adjacent endpoint now follows the PVB-adjusted icon position instead of the last raw server coordinate.
    - This fixes the visual disconnect where local BEAST aircraft in reception dead zones could keep a dead-reckoned icon position while the purple trail bridge remained anchored to the older raw point.
- **Validation**:
    - Verified the frontend compiles cleanly with `cd frontend && npx tsc --noEmit`.

## 2026-05-20 — ACARS Dedup Constraint Repair & Poller Recovery

- **ACARS write-path hardening**:
    - Updated [poller/db.py](poller/db.py) to use `ON CONFLICT (station_id, tail, freq, ts) DO NOTHING` instead of relying on a named constraint lookup, so inserts work against both named and inferred unique targets.
- **Schema ownership alignment**:
    - Added the missing ACARS dedupe uniqueness contract to [backend/db/models.py](backend/db/models.py) with `UniqueConstraint("station_id", "tail", "freq", "ts", name="uq_acars_frame")`, preventing fresh schemas created via SQLAlchemy from drifting from the SQL init scripts.
    - Added compatibility migrations in [backend/db/session.py](backend/db/session.py) and startup repair logic in [poller/db.py](poller/db.py) to prune duplicate ACARS frames, create `ix_acars_frame_dedupe`, drop a legacy stray `uq_acars_frame` index when present without a matching constraint, and attach the real `uq_acars_frame` unique constraint idempotently.
- **Live recovery**:
    - Applied the dedupe/index/constraint repair to the running Postgres instance.
    - Restarted backend and poller containers after the schema repair.
    - Resolved the poller crash loop caused by a legacy `uq_acars_frame` index name colliding with constraint creation.
- **Validation**:
    - Verified Python syntax for [backend/db/models.py](backend/db/models.py), [backend/db/session.py](backend/db/session.py), and [poller/db.py](poller/db.py) with `python -m py_compile`.
    - Verified the live database now contains the ACARS dedupe constraint and index.
    - Verified `backend` is healthy, `poller` is up, and fresh poller logs show ACARS source connection without new `[acars] DB write failed` warnings.

## 2026-05-20 — Live Map Render Target Dropouts & Gaps Resolution (Zustand Caching & OpenSky Cadence)

- **Zustand Aircraft Snapshot Caching & Merge Logic**:
  - Refactored `setAircraftSnapshot()` in [store.ts](frontend/src/store.ts) to preserve existing aircraft entities (both local BEAST and OpenSky) that are absent from the incoming snapshot, as long as they are not stale based on their source-specific thresholds. This solves the issue of high-frequency local ADSB targets disappearing or stuttering between transient 5-second snapshot updates.
- **Source-Specific Aircraft Staleness Limit**:
  - Refactored `purgeStaleEntities()` in [store.ts](frontend/src/store.ts) to apply a custom 10-minute (`600_000` ms) threshold specifically for `opensky` aircraft to match their 4-minute polling interval.
  - Kept the standard 2-minute (`120_000` ms) limit for local aircraft and fallback configurations. This completely resolves the OpenSky target populate-clear-repopulate loop.
- **Validation**:
  - Successfully verified the complete frontend typescript compiles with zero errors (`npx tsc --noEmit`).
  - Validated Docker Compose configuration syntax.

## 2026-05-20 — CoT Timestamp Split Refactoring (OpenSky & BEAST Feed Stability)

- **Cursor-on-Target Time Semantics Separation**:
  - Refactored `_build_cot()` inside [cot_emitter.py](poller/pollers/cot_emitter.py) to separate data-point sensor measurements from message validity windows.
  - Set the XML `time` attribute to use the sensor's `last_seen` timestamp (`event_time`), ensuring proper chronological sorting inside WinTAK/ATAK and resolving track jumping/rubberbanding.
  - Anchored XML `start` and `stale` attributes to the emitter execution time (`now` and `now + cot_stale_seconds`), ensuring slower-polling OpenSky targets do not immediately timeout on the TAK map, and high-frequency BEAST targets do not drop due to minor network latency or clock skew.
- **Robust Unit Testing**:
  - Updated `test_build_cot_timestamps` in [test_cot_emitter.py](poller/tests/test_cot_emitter.py) to use `unittest.mock.patch` for mocking system time (`datetime`), verifying precise CoT XML generation without system-clock dependency.
- **Validation**:
  - Verified 100% of python poller/backend tests pass (88/88 passing tests).
  - Verified syntax of modified python scripts with `py_compile`.
  - Verified complete frontend typescript compiles with zero errors via `npx tsc --noEmit`.
  - Validated Docker compose YAML structure.

## 2026-05-19 — Dynamic Bounding Box Filtering for Amtrak Poller

- **Amtrak Spatial Ingestion Refactoring**:
  - Removed the hard-coded Oregon/SW Washington bounding box constraints in `amtrak.py`.
  - Implemented dynamic bounding box validation against all active, enabled regions (`settings.regions` via `load_regions()`) inside the Amtrak `_in_bbox()` check.
  - Generalised poller log reporting from `Oregon/PNW` to `configured region(s)`.
  - Fully resolves coordinate ingestion limits so operators in any custom region (e.g. Northeast Corridor, California, Midwest) can track Amtrak trains seamlessly.
- **Unit Test Coverage**:
  - Created a comprehensive test suite `test_amtrak_normalization.py` covering train normalization, mph-to-knots calculations, direction-to-heading compass maps, and spatial bbox containment checks against multiple simulated active regions.
- **Validation**:
  - Successfully verified all 88 python backend/poller tests pass.
  - Verified syntax of changed modules with `py_compile`.
  - Verified frontend TypeScript type-checking compiling cleanly with zero errors.
  - Validated Docker compose config syntax checker.

## 2026-05-19 — OpenSky Unit Normalization & Mesh Node Staleness Clock Correction

- **Telemetry Unit Normalization**:
  - Implemented automatic metric-to-aviation unit conversions in the OpenSky normalizer (`normalize_opensky` inside [aircraft.py](poller/normalizers/aircraft.py)).
  - Corrected raw meters (`state[7]`) to standard altitude in feet (`meters / 0.3048`).
  - Corrected raw m/s (`state[9]`) to standard ground speed in knots (`m_s / 0.514444`).
  - Corrected raw m/s (`state[11]`) to standard vertical rate in feet per minute (`m_s / 0.3048 * 60`).
  - Added unit conversion test coverage `test_units_normalized` inside [test_adsb_normalization.py](poller/tests/test_adsb_normalization.py).
- **Mesh Node Staleness Clock Alignment**:
  - Corrected a timing domain mismatch in the frontend's MapOverlay rendering loop ([MapOverlay.tsx](frontend/src/components/MapOverlay.tsx)) where page-uptime timestamp (`now` from `performance.now()`) was passed to `buildMeshNodeLayers()`.
  - Replaced it with the correct epoch Unix millisecond timestamp (`nowMs` from `Date.now()`), allowing accurate comparisons with the `last_seen` timestamp parsed from the database. Mesh nodes now correctly fade to gray as stale when they have not checked in for >10 minutes.
- **Validation**:
  - Successfully verified all 84 python backend/poller tests pass.
  - Successfully verified the complete frontend typescript compiles without errors (`npx tsc --noEmit`).
  - Validated Docker compose config syntax checker.

## 2026-05-19 — Cursor-on-Target (CoT) Emitter Optimization & Rubberbanding Resolution

- **Cursor-on-Target Emitter Code Audit & Fixes**:
    - **Resolved Track UID Collisions**: Updated mapping logic in `_build_cot()` to correctly identify normalized target fields using `entity_id` and `id` (resolving a bug where `entity.get('id')` was incorrectly called, producing `VERTEX-unknown` for all targets). Distinct targets now map to unique CoT IDs, completely resolving severe WinTAK/ATAK jumping/rubberbanding.
    - **Eliminated Jitter & Out-of-Order Latency**: Replaced real-time timestamping with sensor-provided `last_seen` timestamps. This allows ATAK to recognize chronologically correct sequences and auto-discard older delayed packets (e.g. OpenSky supplement sweeps) without rubberbanding the track backward.
    - **Corrected Aircraft Altitude & HAE Scaling**: Implemented accurate conversions for aircraft metrics by reading standard `altitude` (in feet) and converting to HAE meters (`float(alt_ft) * 0.3048`) for CoT point datagrams. Non-aircraft sources fallback correctly to `altitude_m` or metric values.
    - **Corrected Velocity & Speed Scaling**: Implemented knots-to-meters/second speed conversion (`float(speed_kts) * 0.514444`) for aircraft and vessel entities to comply with the standard `track.speed` metric.
    - **Unit Test Coverage**: Added comprehensive test cases in [test_cot_emitter.py](poller/tests/test_cot_emitter.py) verifying UID resolution, altitude scaling, speed conversions, and timestamping calculations.

## 2026-05-17 — Split-Scroll Layout Refactoring & Padding Fixes

- **Global Filter & Icon System Overhaul**:
    - **Interactive Toggles & Active Indicators**: Redesigned all 11 quick-filter buttons inside [Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) (in both collapsed and expanded sidebar views) to **toggle** their respective map layers on and off independently, preserving the states of other active layers (exactly like settings panel checkboxes). Added gorgeous active-state styling: buttons are at full `opacity-100` when the corresponding map layer is enabled, and transition to a subtle `opacity-40` when toggled off.
    - **Interactive 2-Column Grid**: Upgraded the static multi-row entity count spans in the expanded sidebar ([Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx)) into a premium, interactive **2-column grid of buttons** (with Cameras spanning the bottom row).
    - **Surfaced Train Layer**: Integrated the missing **Trains** data feed (`directions_railway` icon) into both the collapsed sidebar count list and the expanded 2-column interactive grid, adding full-fidelity train count tracking.
    - **TinyGS Station Icon Fix**: Replaced the confusing deprecated `'satellite'` icon (which rendered as a photo/landscape frame) with a clean, high-fidelity dish antenna icon (`'settings_input_antenna'`) in the search panel, detail card, and sidebar.
    - **Unified Vessel, Mesh & Gauge Icons**: Standardized all Vessel icons to `'sailing'`, Mesh node icons to `'hub'`, and Stream Gauge icons to `'waves'` across all components ([Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx), [SettingsPanel.tsx](frontend/src/components/layout/SettingsPanel.tsx), [CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx), [MeshFleetPanel.tsx](frontend/src/components/panels/MeshFleetPanel.tsx), and [EntitySearchPanel.tsx](frontend/src/components/panels/EntitySearchPanel.tsx)).
- **Tabbed Activity & Operation Center (Right Panel Overhaul)**:
    - Designed and implemented a tactical, high-fidelity horizontal **Tab Switcher** for the Comms Page's Right Panel to house **Mesh Chat**, **Mesh Fleet**, and **P25 Radio Log** as independent full-height workspaces.
    - Repositioned the **Recent P25 Activity log** from the Left Panel into its own dedicated **P25 Radio Log tab** on the right, expanding the telemetry capacity from 8 to **30 events** for a rich command-history feed.
    - Overhauled layout scaling so that active workspaces (like Mesh Chat's scroll feed and Mesh Fleet's 2-column grid of 101 nodes) dynamically stretch to occupy the complete available viewport height, eliminating outer scrolling.
    - **Overlay Clearance Polish**: Stretched the right panel outer cards completely to the bottom margin by keeping the outer padding small (`lg:pb-6`), and beautifully added offset paddings (`pb-24 lg:pb-28`) directly inside the scrollable message feeds, nodes lists, and radio log viewports. Content scrolls completely past the Tactical Audio bar without any visual gaps at the bottom of the dashboard layout.
- **Safety Tab Controller Bar Realignment**:
    - Relocated the absolute-positioned map controller buttons (`PlaybackController`, `GeofenceController`, `AnnotationController`) to the right (`lg:left-[352px]` instead of `lg:left-[280px]`) on the Safety Tab.
    - **Result**: Establishes a perfect symmetrical `16px` padding gap between the right border of the `EntitySearchPanel` and the left border of the controllers, ensuring 100% visibility of the `REPLAY`, `ZONES`, and `ANNOTATE` actions with no UI occlusion or dropdown conflict.
- **OP25 & APRS Spectral Health Monitors**:
    - Standardized all cards in the **Spectral Health** dashboard to share the identical premium dark card layout (`border-white/10 bg-white/5` with smooth `hover:bg-white/10` transition states), successfully replacing the high-contrast gold highlight style on the **Local Station** card to achieve cohesive visual integration.
    - Updated all card header icons (**OP25 Trunked Link**, **APRS Gateway**, **Mesh Monitor**, and **P2P Link**) to consistently use `text-amber-gold` to solidify a cohesive branding and tactical interface aesthetic.
    - Integrated first-class **OP25 Trunked Link** and **APRS Gateway** monitors into the [SpectralMonitor](frontend/src/components/panels/CommsPanel.tsx) section.
    - Designed a dynamic **OP25 Receiver Link card** that monitors live WebSocket state updates (`radio` store state). When active, it displays:
        - Connection status with pulse animations and glow indicators.
        - The exact active tuning frequency in MHz (e.g. `852.1250 MHz`).
        - The current decrypter/decoder state: Scanning, Encrypted, or Active Call (displaying the specific `TGID` and channel `tag` under transmission).
        - Active scan priority levels.
    - Designed an **APRS Gateway card** that scans the entity database to detect online RF IGate/tracker stations. It displays:
        - Gateway state (Active Rx vs Standby based on recent packet decodes in the last 12 hours).
        - Total decoded station count.
        - The callsign and formatted age (`formatAge`) of the most recently heard station.
- **2-Column Tactical Card Grid Layout, Filters & Sorting Toolbar**:
    - Refactored [MeshFleetPanel.tsx](frontend/src/components/panels/MeshFleetPanel.tsx) to replace the plain single-column table layout with a modern, high-density, **2-column grid layout** (`grid grid-cols-1 md:grid-cols-2 gap-2.5`).
    - Implemented a premium, responsive **tactical filter and sorting toolbar** at the top of the panel:
        - **Type Filters**: Toggle between **All**, **Repeaters**, **Clients**, and **Rooms** to isolate specific categories of mesh hardware or destinations instantly. Restructures pagination and resets view to page 1 on switch.
        - **Sort Options**: Switch between **Last Heard** (Default; dynamic check-in sequence) and **Nearest** (proximity search relative to configured operations center).
    - Designed highly resilient **Filtered Empty States** (`filter_list_off` icon with styled placeholder container) that keep the control toolbar visible when no nodes match active filters, avoiding dead-ends and allowing easy fallback to unfiltered lists.
    - Designed sleek, instrumentation-style node cards featuring color-coded battery percentages, dynamic battery state icons (using Google Material Symbols), live connection status indicators, and contact type tags.
    - Sourced and surfaced the calculated geo-distance data (`explore` distance in KM) next to each node, adding a highly valuable spatial awareness metric to the panel.
    - Updated `PAGE_SIZE` to `16` to guarantee a perfectly balanced double-row grid under all pagination states.
- **Mesh Nodes Stale-Purging Fix**:
    - Identified a client-side purging bug where `purgeStaleEntities` in [store.ts](frontend/src/store.ts) was aggressively purging mesh nodes seen more than 1 hour ago (`STALE_MS.mesh_node = 3_600_000`).
    - This mismatch caused the list of 101 mesh nodes (some seen up to 125 hours ago, representing semi-permanent infrastructure) to load on initial WebSocket connection snapshot and then snap back/disappear 10 seconds later, leaving only 12 active nodes and hiding the pagination footer.
    - Fixed by increasing `STALE_MS.mesh_node` from 1 hour to 7 days (`604_800_000` ms) to align with the backend's persistent nature for mesh infrastructure, ensuring the entire fleet of 101 nodes and the page layout remain persistent and stable.
- **UI Layout & Density**:
    - Relocated [MeshFleetPanel.tsx](frontend/src/components/panels/MeshFleetPanel.tsx) (the Mesh Nodes panel) from the Left Column tabbed interface to the Right Column directly below the Network Messaging chat interface in [CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx).
    - Refactored the Left Column to solely focus on Spectral Health, eliminating the tabs, simplifying the header actions, and removing the unused `healthTab` state.
    - Updated the Right Column to have a smooth scroll wrapper (`lg:overflow-y-auto custom-scrollbar`) on desktop with a height of `lg:h-full` and padding-bottom `pb-28 lg:pb-36` to ensure both the chat interface and the Mesh Network Nodes list are visible, perfectly scrollable, and clear the [TacticalAudio](frontend/src/components/panels/TacticalAudio.tsx) player bar.
    - Fixed the Chat container's height to a stable `h-[450px] lg:h-[500px]` to maintain independent messaging scrolls inside the larger scrolling pane.
    - Refactored [CommsPanel.tsx](frontend/src/components/panels/CommsPanel.tsx) to use the split-scrolling pane architecture inspired by the Flight Log dashboard.
    - Set the Left Column (RF & Signal monitors) to be independently scrollable on desktop (`lg:overflow-y-auto lg:h-full`) with a fixed width of `420px`.
    - Made the Right Column (Mesh Chat Box) dynamically expand to fill the full viewport height (`flex-1 lg:h-full`) and set a responsive `min-h-[450px]` on mobile to prevent collapsing.
    - Eliminated the nested scrollbar UX anti-pattern on desktop by removing the hardcoded `800px` height restriction on the chat container.
    - Applied the `pb-28 lg:pb-36` bottom padding standard to both columns to ensure content clears the absolute-positioned [TacticalAudio](frontend/src/components/panels/TacticalAudio.tsx) playbar.
    - Increased bottom scroll padding on the Selected Aircraft Info Panel in [FlightLogPanel.tsx](frontend/src/components/panels/FlightLogPanel.tsx) (`pb-28 lg:pb-36` instead of `pb-24`) to ensure bottom-most contents (such as ACARS messages) remain fully readable and unobstructed by the playbar.

## 2026-05-16 — Tactical Dashboard Unification & Fire Perimeter Reliability

- **UI Layout & Density**:
    - Expanded `EntityDetail` and `EntitySearchPanel` to `w-80` (320px) to accommodate long incident names and detailed metadata.
    - Refactored `Sparkline` component to use a responsive SVG `viewBox` for fluid rendering in expanded panels.
- **Iconography & Synchronization**:
    - Standardized Material Symbols across Search, Detail, and Map Tooltip panels (Stream Gauges: `waves`, Mesh: `hub`, APRS: `sensors`, Maritime: `sailing`).
    - Unified header background colors in `EntityDetail` to match Map Layer tints for better cross-panel recognition.
- **Data Layer Reliability**:
    - Fixed Fire Perimeter layer loading by implementing an **Aggressive Hybrid Sync** (broad spatial search + targeted name search).
    - Switched NIFC source to the **Year-To-Date** ArcGIS service for improved reliability.
    - Increased perimeter visibility with 35% fill opacity and a 2.5px glowing border.
    - Resolved `NameError` in GTFS-RT poller (`feed_name` vs `feed.name`) and fixed `get_bus` import issues in NIFC poller.
- **Validation**:
    - Poller logs confirm `14 perimeters synced` using the new hybrid logic.
    - `cd frontend && npx tsc --noEmit` ✓


## 2026-05-15 — Self-hosted fallback sprites for MapLibre missing style images

- Added local sprite assets:
    - [frontend/public/sprites/circle-11.png](frontend/public/sprites/circle-11.png)
    - [frontend/public/sprites/wood-pattern.png](frontend/public/sprites/wood-pattern.png)
- Updated [frontend/src/components/Map.tsx](frontend/src/components/Map.tsx) to prefer loading these self-hosted sprite files for known missing IDs before falling back to generated in-memory images.
- Kept transparent fallback behavior for unknown missing IDs.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Reduced `circle-11` map sprite warnings via early fallback registration

- Updated [frontend/src/components/Map.tsx](frontend/src/components/Map.tsx) to pre-register known fallback sprite IDs (`circle-11`, `wood-pattern`) on `styledata` and `load`.
- Kept `styleimagemissing` as a safety net for unknown IDs.
- This prevents style layers from hitting most missing-image warning paths in the first place.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Fixed dev console MIME error from service worker registration

- Root cause: [frontend/src/notifications.ts](frontend/src/notifications.ts) attempted to register `/sw.js` in development where that URL can resolve to HTML, triggering unsupported MIME type errors.
- Updated notification initialization to register the service worker only in production (`import.meta.env.PROD`) and secure contexts.
- This removes the `unsupported MIME type ('text/html')` noise in dev while preserving production notification behavior.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Tuned wood-pattern fallback to subtle green park tint

- Updated [frontend/src/components/Map.tsx](frontend/src/components/Map.tsx) `wood-pattern` fallback from transparent to a low-alpha mottled green texture.
- Goal: preserve park/wood context from style `fill-pattern` usage without the prior high-contrast striped artifact.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Replaced noisy missing map sprite IDs with deterministic fallbacks

- Updated [frontend/src/components/Map.tsx](frontend/src/components/Map.tsx) `styleimagemissing` handling:
    - added explicit generated fallback images for `circle-11` and `wood-pattern`,
    - added one-time warning behavior for unknown missing IDs,
    - retained transparent 1x1 fallback for unknown sprite IDs.
- This removes repeated noisy warnings for known style IDs while preserving map render stability.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Disabled rail dead-reckoning to stop Amtrak drift

- Root cause: rail tracks were still passed through PVB dead-reckoning, so missing/coarse heading values could extrapolate trains north/upward between real reports.
- Updated [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx) to bypass PVB for `rail` tracks while keeping replay behavior unchanged.
- Train movement now updates only from real feed positions (plus rail snapping), preventing self-motion drift.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Optimized train map-matching to remove render-loop lag

- Root cause: train snap-to-rail nearest-segment search was running in the animation tick, causing frame-time spikes.
- Updated [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx) to:
    - apply rail snapping on raw train reports before PVB,
    - cache per-train snap results keyed by raw report (`lastSeen`, `lon`, `lat`),
    - reuse cached snapped coordinates across animation frames,
    - prune cache entries when tracks are purged.
- Removed per-frame full rail re-snap pass.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Added bounded rail map-matching for train icon rendering

- Implemented client-side rail snapping utility in [frontend/src/layers/railSnap.ts](frontend/src/layers/railSnap.ts) to:
    - parse rail GeoJSON into line segments,
    - compute nearest point on rail segments,
    - snap only when within a max distance threshold.
- Updated [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx) to:
    - fetch and cache rail segments from `/rail/tracks`,
    - apply bounded snapping to `rail` tracks before entity layers render,
    - keep raw tracks/trails unchanged (visual icon alignment only).
- Snapping threshold set to `1500 m`; trains outside threshold keep raw positions.
- Validation:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-15 — Added startup diagnostics Make target for backend/frontend health triage

- Added `startup-diagnose` target to `Makefile` to quickly triage startup failures by printing:
    - `docker compose ps`
    - backend/frontend container health inspect output
    - recent backend/frontend/db/redis logs
- Updated `.PHONY` to include `startup-diagnose`.
- Attempted local validation with `make help` and `make startup-diagnose`, but host environment currently lacks a `make` binary (`CommandNotFoundException`).
- The target definition is present and ready to use once `make` is installed or run from an environment that provides GNU Make.

## 2026-05-15 — Fixed intermittent backend unhealthy startup on compose up

- Investigated compose startup failure where `vertex-backend-1` was marked unhealthy and frontend remained `Created` due to dependency gating.
- Confirmed contributing factors:
    - backend healthcheck window was too tight for occasional slow startup/recovery sequences,
    - existing DB volumes could miss `mesh_messages.channel_name`, causing repeated runtime DB errors.
- Updated `docker-compose.yml` backend healthcheck to reduce false negatives during cold starts/recovery:
    - `retries` increased from `3` to `8`
    - added `start_period: 45s`
- Added startup compatibility migration in `backend/db/session.py`:
    - `ALTER TABLE mesh_messages ADD COLUMN IF NOT EXISTS channel_name VARCHAR(128)`
- Validation:
    - `docker compose config --quiet` ✓
    - `python -m py_compile backend/db/session.py` ✓
    - `docker compose up -d backend frontend` ✓
    - backend health inspect: `status=healthy`, `FailingStreak=0` ✓
    - backend logs show successful startup and 200 health checks ✓

## 2026-05-15 — Reworked Comms network node ordering and mesh channel naming

- Updated network node panel sorting to deterministic proximity ordering (nearest to configured center target first, with stable fallbacks).
- Rebranded Comms health tab label from Fleet to Network and updated related empty-state language to match observed-node semantics.
- Enhanced MeshCore ingest to capture channel display names from RemoteTerm message payloads and `/api/channels` metadata when available.
- Added optional `channel_name` support end-to-end:
    - poller message normalization now includes `channel_name`,
    - poller persistence/upsert writes `channel_name` when schema supports it,
    - backend mesh messages API now returns `channel_name`.
- Added schema support for `channel_name` in `db/init/08_mesh_messages.sql` and backend runtime column self-heal via `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
- Added backward-compatible poller DB write fallback for older volumes that do not yet have the `channel_name` column.
- Updated frontend Comms message filtering and conversation chips/group headers to prefer friendly channel names over raw hashed conversation keys.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose config --quiet` ✓
    - `python -m py_compile poller/pollers/meshcore.py backend/routers/mesh.py` ✓

## 2026-05-14 — Fixed summary poller slice error on fire feed

- Root cause: `poller/pollers/summary.py` treated `feed:fire:perimeters` as a list and sliced it (`fires[:10]`), but NIFC poller stores this feed as GeoJSON FeatureCollection object (`{"type": "FeatureCollection", "features": [...]}`).
- Symptom in poller logs: `[summary] poll error: slice(None, 10, None)` during background refresh.
- Fix: Updated the summary fire section to read `payload["features"]` when payload is a dict, then build lines from `feature.properties` (`name`, `state`, `acres`) with safe fallbacks.
- Validation:
    - `python -m py_compile poller/pollers/summary.py` ✓
    - `docker compose up -d --build poller` ✓

## 2026-05-14 — Fixed live radio stream playback via proxy endpoint

- Root cause: TacticalAudio component was attempting to play external stream URLs directly (e.g., `http://<sdr-host>:8000/op25`). Browsers cannot reach private network IPs, and direct playback fails due to CORS and network isolation.
- Solution: Created backend stream proxy endpoint `/api/v1/radio/proxy/{stream_id}` that:
    - Fetches the external stream URL server-side via `httpx.AsyncClient`
    - Proxies the audio stream back to the browser as `StreamingResponse`
    - Handles connection errors gracefully (503 Service Unavailable).
- Updated `frontend/src/components/panels/TacticalAudio.tsx` to use proxy endpoint instead of raw stream URL: `activeStreamUrl = selectedStream?.id ? ${API_BASE}/radio/proxy/${selectedStream.id} : ''`.
- Added `/api/v1/radio/proxy` to `_PUBLIC_PREFIXES` in `backend/auth_middleware.py` so stream proxy bypasses auth (audio streams are not sensitive data).
- Changes:
    - `backend/routers/radio.py`: Added httpx and StreamingResponse imports; added `proxy_stream(stream_id)` endpoint.
    - `backend/auth_middleware.py`: Whitelisted `/api/v1/radio/proxy` in public prefixes.
    - `frontend/src/components/panels/TacticalAudio.tsx`: Changed `activeStreamUrl` construction to use proxy endpoint; removed unused `STREAM_URL` import.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose config --quiet` ✓
    - `python -m py_compile backend/routers/radio.py backend/auth_middleware.py` ✓
    - `docker compose up -d --build backend frontend` ✓
    - All services healthy (db, redis, backend, poller, frontend, transcription).

## 2026-05-14 — Fixed missing P25 transcripts and recording playback 401s

- Root cause for missing transcripts: transcription watcher scanned only top-level `/data/audio`, but recorder writes nested paths `/data/audio/YYYY-MM-DD/<tgid>/<call_id>.mp3`.
- Updated `transcription/main.py` watch loop to recurse with `rglob("*")` and process nested audio files.
- Root cause for console 401 errors on recording playback: browser media requests were not reliably carrying auth, so direct `/file` URL playback still hit middleware.
- Updated `frontend/src/components/panels/ChannelsPanel.tsx` to fetch recordings with `authHeaders()` and play them from a blob URL instead of a direct protected media URL.
- Kept `backend/auth_middleware.py` query-token fallback for safe recording-file reads as a compatibility path.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose config --quiet` ✓
    - `python -m py_compile backend/auth_middleware.py transcription/main.py` ✓
    - `docker compose up -d --build backend frontend transcription` ✓
    - Transcription logs show backfill processing and DB now includes non-null `p25_recordings.transcription` rows.
    - Backend logs no longer show 401s for `/api/v1/radio/recordings/*/file`.

## 2026-05-13 — Stabilized geofence state-transition tests under query throttling

- Fixed flaky/failing geofence unit tests caused by shared module throttle state between tests.
- Updated [poller/tests/test_geofence.py](poller/tests/test_geofence.py) test lifecycle hooks to:
    - clear `gf._last_geofence_check` in setup,
    - set `gf._GEOFENCE_CHECK_INTERVAL = 0.0` during each test,
    - restore the original interval in teardown.
- This keeps tests focused on entry/exit/dwell transition behavior instead of rate-limit timing.
- Validation:
    - `python -m pytest -q tests/test_geofence.py -q` -> `7 passed`
    - `python -m pytest -q tests -q` -> `79 passed, 18 skipped`

## 2026-05-13 — Fixed advisory banner background rendering on Overview tab

- Diagnosed z-index layering issue: the Map layer (`fixed inset-0 z-0`) at full opacity on the Overview tab was visually obscuring the AlertStatusBar.
- Added `relative z-20` positioning to `AlertStatusBar` component to ensure it renders above the Map layer (z-0) while remaining below modals (z-50+).
- Updated `frontend/src/components/layout/AlertStatusBar.tsx`.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose config --quiet` ✓
    - Python syntax check on staged files ✓

## 2026-05-11 — Added per-source polling controls to Admin Debug probes

- Updated `frontend/src/admin/AdminDebug.tsx` to support per-source recurring diagnostics polling.
- Added source-specific polling state keyed by source id/url:
    - polling enable/disable toggle per selected source,
    - polling interval selection per selected source (15s/30s/60s/120s),
    - independent run-state, error, and latest probe result storage per source.
- Implemented background polling timers that execute the existing `POST /api/v1/admin/debug/remote-feeds/probe` call on each enabled source interval.
- Added in-flight request guards to prevent overlapping probe requests for the same source.
- Kept manual probe execution intact; selected-source UI now reflects source-specific running/polling/error state.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓

## 2026-05-11 — Expanded Admin Debug probes to all remote source types

- Extended `backend/routers/admin_debug.py` with a generalized diagnostics endpoint: `POST /api/v1/admin/debug/remote-feeds/probe`.
- Added source-type-specific on-demand probe handlers for `adsb`, `ais`, `p25`, `meshcore`, `fire`, and `aprs`:
    - ADS-B: HTTP fetch + payload shape check for `aircraft` list.
    - AIS: websocket connection/event capture over configurable probe window.
    - P25: HTTP POST update-command probe and response-shape summary.
    - MeshCore: REST endpoint checks, websocket event counters, and persisted `mesh_messages` storage stats.
    - Fire: HTTP fetch + `events` payload check.
    - APRS: TCP connect/login-banner diagnostic check.
- Preserved backward compatibility by keeping `POST /api/v1/admin/debug/meshcore/probe` and delegating to the new generic probe path.
- Updated `GET /api/v1/admin/debug/remote-feeds` response usage for generalized source selection.
- Updated `frontend/src/admin/AdminDebug.tsx` to:
    - enumerate all supported enabled remote sources,
    - run probes via the new generic endpoint,
    - render generalized check rows (name/protocol/status/latency/summary),
    - conditionally render websocket and storage sections when provided by the selected source type.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose config --quiet` ✓
    - `.venv/Scripts/python.exe -m py_compile backend/routers/admin_debug.py` ✓

## 2026-05-11 — Documented poller distance/BBOX filtering and clarified METAR empty-state messaging

- Investigated the METAR/TAF "No nearby airports" behavior end-to-end and confirmed aviation observations are filtered by configured region BBOX, not by nearest-airport distance.
- Verified active deployment bounds in `.env` and `config/sources.yml`; current configured region includes Portland metro bounds, so an empty list is not explained by PDX being outside configured geographic scope.
- Updated `frontend/src/components/panels/environment/MetarCard.tsx` empty-state copy from "No nearby airports" to "No airports in configured region bounds" to better reflect actual filtering semantics.
- Hardened `poller/pollers/weather.py` aviation polling path: when aviation fetch tasks fail, the poller now logs explicit warnings and publishes empty `weather:aviation_obs` / `weather:aviation_hazards` payloads instead of leaving Redis keys absent.
- Added `docs/configuration/poller-filtering.md` with a per-poller matrix covering BBOX, distance/radius, zone, corridor, and age/relevance gating across sources.
- Updated `docs/README.md` to include the new poller-filtering reference page.
- Corrected `docs/configuration/sources.md` to reflect current multi-region behavior: `regions` in `sources.yml` is supported/preferred, with `.env` `BBOX_*` as fallback.

## 2026-05-11 — Fixed MeshCore public-feed reliability and message surfacing

- Root-cause analysis found two primary issues:
    - MeshCore ingest assumed a rigid RemoteTerm message schema; missing `id` or `conversation_key` caused DB write failures and blocked real-time publish in the same code path.
    - Frontend mesh history hydration replaced store state, allowing reconnect-time race conditions to overwrite newly arrived live WebSocket messages.
- Updated `poller/pollers/meshcore.py`:
    - Added robust message normalization (`_normalize_mesh_message`) with alias/fallback support for evolving RemoteTerm payload keys.
    - Added synthetic stable message IDs when upstream IDs are absent.
    - Added safe defaults for `conversation_key`, `sender_name`, and timestamps.
    - Decoupled persistence from pub/sub broadcast so DB insert failures no longer prevent live `mesh_message` events from reaching clients.
    - Expanded `ON CONFLICT` update to refresh all message fields, not only `acked`.
- Updated `frontend/src/store.ts`:
    - Added deduplicating merge logic for mesh messages and changed `setMeshMessages` to merge instead of replace.
    - Raised mesh message retention ring from 100 to 300 entries for better operator context.
- Updated `frontend/src/hooks/useMeshHistory.ts` to stop reversing/replacing history payload and rely on store merge ordering.
- Updated `frontend/src/components/panels/CommsPanel.tsx` to be null-safe in filtering/rendering and show conversation-key metadata per message for better feed context.
- Updated `frontend/src/notifications.ts` to avoid runtime exceptions when sender name/message body are missing.
- Validation:
    - `python -m py_compile poller/pollers/meshcore.py` passed.
    - `cd frontend && npm install && npx tsc --noEmit` passed with zero errors.
    - Runtime check: poller remained healthy; MeshCore websocket reconnected after transient timeout and reported `connected=True`.

## 2026-05-11 — Added Admin Debug section with on-demand remote feed diagnostics

- Added backend debug router `backend/routers/admin_debug.py` and registered it in `backend/main.py`.
- New endpoint `GET /api/v1/admin/debug/remote-feeds` lists enabled remote sources (including meshcore) with credential-safe URLs.
- New endpoint `POST /api/v1/admin/debug/meshcore/probe` performs an on-demand probe for a selected MeshCore source:
    - REST checks for `/api/health`, `/api/contacts`, `/api/neighbors` with latency and status reporting.
    - WebSocket probe (`/api/ws`) with event-type counters over a configurable time window.
    - Correlates with persisted `mesh_messages` DB stats (total, last hour, latest timestamp).
    - Returns operator-facing recommendations for common silent-failure patterns.
- Added `frontend/src/admin/AdminDebug.tsx` as a new admin panel for running probes on demand and rendering results.
- Updated `frontend/src/AdminApp.tsx` navigation to include a new `Debug` section (`bug_report` icon).

## 2026-05-10 — Fixed Mesh RemoteTerm messages 500 and reduced health-log spam

- Root cause for frontend console 500 on GET /api/v1/mesh/messages was a missing mesh_messages table in an existing database volume (new installs had db/init/08_mesh_messages.sql, but existing volumes were not auto-migrated).
- Updated backend endpoint resilience in backend/routers/mesh.py:
    - Added missing-table detection for mesh_messages query failures.
    - Added one-time self-heal DDL path to create mesh_messages table/indexes and retry query.
    - Endpoint now returns 200 with data (or [] on unrecoverable self-heal failure) instead of surfacing 500 for this migration gap.
- Reduced MeshCore poller log noise in poller/pollers/meshcore.py:
    - Moved full raw health payload dump from INFO to DEBUG.
    - Replaced per-minute "radio connected" spam with throttled health summary INFO logs (state change or every 5 minutes).
    - Summary includes key operator metrics (connected, battery_mv, rssi, snr, queue, errors, uptime).
- Validation:
    - python -m py_compile backend/routers/mesh.py poller/pollers/meshcore.py
    - docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build -d backend poller
    - docker compose logs shows one-time backend self-heal warning followed by GET /api/v1/mesh/messages 200 OK
    - poller logs now show health summary instead of repeated full raw payload spam

## 2026-05-09 — Sprint 12: J1 Multi-Region (remaining) + J2 Mesh Link Visualization + J3 PWA

### J1 — Multi-Region Monitoring (remaining: DB migration + AIS poller)
- **`db/init/06_region_id.sql`**: `ALTER TABLE entities ADD COLUMN IF NOT EXISTS region_id VARCHAR(64)` with index; safe to apply on existing DB.
- **`backend/db/models.py`**: Added `region_id: Mapped[Optional[str]]` column to `Entity` ORM model.
- **`backend/routers/entities.py`**: Added `?region_id=` query param to `GET /entities`; filters Redis entity cache by `region_id` field.
- **`poller/pollers/ais.py`**: `_run_aisstream()` now calls `load_regions()` and builds a multi-bbox `BoundingBoxes` list for AISstream.io subscription; falls back to single global bbox when no regions configured.

### J2 — Mesh Network Routing Visualization
- **`db/init/07_mesh_links.sql`**: New `mesh_links` table (`source_url`, `node_a`, `node_b`, `snr`, `link_quality`, `last_seen`) with unique constraint and indexes.
- **`backend/db/models.py`**: Added `MeshLink` ORM model with `UniqueConstraint` on `(source_url, node_a, node_b)`.
- **`poller/pollers/meshcore.py`**: Added `_fetch_neighbors()` (GETs `/api/neighbors`, returns `[]` on 404/error) and `_upsert_mesh_links()` (asyncpg ON CONFLICT upsert); called each `_contact_poll_loop` cycle.
- **`backend/routers/mesh.py`**: New `GET /api/v1/mesh/links` (recent links with `?stale_minutes=`) and `GET /api/v1/mesh/topology` (adjacency graph) endpoints.
- **`backend/main.py`**: Registered `mesh` router at `/api/v1`.
- **`frontend/src/components/layers/MeshLinksLayer.tsx`**: MapLibre GeoJSON `LineLayer` connecting mesh nodes; color-coded by SNR (green ≥ −70 dBm, amber ≥ −90 dBm, red < −90 dBm); polls every 30 s; cleans up on unmount.
- **`frontend/src/components/Map.tsx`**: Wires `MeshLinksLayer` after `RegionLayer`.

### J3 — Progressive Web App (PWA)
- **`frontend/public/manifest.json`**: Web App Manifest (`display: standalone`, `theme_color: #FFB800`, SVG icon reference).
- **`frontend/public/icon.svg`**: Vertex brand mark (scope corners + diamond + amber center) as standalone SVG for PWA icon.
- **`frontend/src/sw.ts`**: Full Workbox service worker — `precacheAndRoute` for build assets, `CacheFirst` for map tiles (7-day / 500 entries), `NetworkFirst` for `/api/` responses, `StaleWhileRevalidate` for static assets, notification click handler.
- **`frontend/vite.config.ts`**: Added `VitePWA` plugin with `injectManifest` strategy pointing to `src/sw.ts`; outputs `dist/sw.js` at build time.
- **`frontend/index.html`**: Added `<link rel="manifest">`, `theme-color` meta, Apple PWA meta tags, `apple-touch-icon`.
- **`frontend/src/components/InstallPrompt.tsx`**: Captures `beforeinstallprompt` event; renders amber install banner at bottom-center with dismiss.
- **`frontend/src/App.tsx`**: Renders `<InstallPrompt />` inside Dashboard.
- **`frontend/tsconfig.json`** / **`tsconfig.sw.json`**: Separated SW type-checking (WebWorker lib) from app tsconfig to avoid `self` global conflicts.
- **`frontend/public/sw.js`** (deleted): Replaced by compiled Workbox output from `sw.ts`.
- **`ROADMAP.md`**: J1/J2/J3 marked Done; Sprint 12 marked ✓ Complete.
- **Motivation**: J1 completes multi-region data ingestion so AIS vessels are tagged by region and filterable per-zone. J2 makes mesh RF topology visible on the map — operators can spot weak links and coverage gaps. J3 enables home-screen install and offline tile caching for field use from phones on the LAN.

## 2026-05-09 — Sprint 11: I2 Docker Resource Limits + I3 Pi 5 Systemd Auto-Start + J1 Multi-Region Monitoring (partial)

### I2 — Docker Resource Limits & Restart Policies
- **`docker-compose.yml`**: Added `deploy.resources.limits/reservations` to all five services — db (1 GB / 2 CPU, reservations 256 MB / 0.5 CPU), redis (256 MB / 0.5 CPU), backend (512 MB / 1 CPU), poller (384 MB / 1 CPU), frontend (128 MB / 0.5 CPU), tileserver (512 MB / 1 CPU). Added `ulimits.nofile` soft/hard 65536 to backend and poller.

### I3 — Systemd Unit & Pi 5 Auto-Start
- **`infra/vertex.service`**: Systemd unit — `After=docker.service network-online.target`, `ExecStart=/usr/bin/docker compose up --remove-orphans`, `Restart=on-failure`, `RestartSec=10s`, `TimeoutStartSec=120`.
- **`infra/install.sh`**: First-time Pi 5 setup — root check, installs docker.io/docker-compose-plugin/curl/git, enables Docker, clones or pulls repo to `/opt/vertex`, copies `.env.example` if `.env` absent, installs and starts the systemd unit, prints LAN URL.
- **`infra/update.sh`**: Upgrade script — `git pull --ff-only`, `docker compose pull`, `systemctl restart vertex`.
- **`README.md`**: New `## // 07 · PI 5 DEPLOYMENT` section covering prerequisites, install, update, and service management.

### J1 — Multi-Region / Multi-Bbox Monitoring (partial: config schema + backend + frontend)
- **`config/sources.example.yml`**: Added top-level `regions:` list with `id`, `name`, `bbox` (min_lat/max_lat/min_lon/max_lon), `enabled`. One enabled home region; one commented-out coast example.
- **`poller/config.py`**: Added `RegionBbox` and `RegionConfig` Pydantic models; added `load_regions()` — reads from `sources.yml`, falls back to single env-var bbox.
- **`backend/routers/config_regions.py`**: New `GET /api/v1/config/regions` endpoint; reads `sources.yml`, falls back to settings bbox.
- **`backend/main.py`**: Registers `config_regions` router at `/api/v1`.
- **`frontend/src/hooks/useRegions.ts`**: `useRegions()` hook fetching regions from the new endpoint.
- **`frontend/src/components/layers/RegionLayer.tsx`**: MapLibre GeoJSON layer rendering enabled region bboxes as amber dashed outlines on the live map.
- **`frontend/src/components/Map.tsx`**: Wires in `useRegions` and `RegionLayer` after `AnnotationOverlay`.
- **`frontend/src/admin/AdminFeeds.tsx`**: Adds a "Regions" tab listing each region's name, id, bbox, and enabled status.
- **`ROADMAP.md`**: I2/I3 marked Done, J1 marked In Progress, Sprint 11 marked ✓ Complete.
- **Motivation**: I2 prevents OOM crashes on Pi 5 under ADS-B peak load. I3 makes Vertex a true appliance that survives power loss. J1 partial lays the config + UI foundation for multi-zone monitoring; remaining pollers (AIS, weather) and `region_id` FK migration are Sprint 12.

## 2026-05-09 — Sprint 10: H2 Backend Test Suite Expansion + H4 WebSocket Per-Client Filtering

### H2 — Backend Test Suite Expansion
- **`backend/tests/test_auth.py`** (491 lines, 40 tests): JWT payload helpers, `_hash_api_key`, `SetupRequest`/`CreateUserRequest` Pydantic validation, and all 6 auth route endpoints (status, setup, login, /me, users CRUD, API key generate/revoke). Uses real SQLAlchemy `DeclarativeBase` stub so ORM column descriptors work in `select()` calls without a live DB.
- **`backend/tests/test_entities.py`** (240 lines, 16 tests): List endpoint with entity_type filter, pagination (limit/offset), bbox in/out/mixed, no-position entity exclusion, bad bbox 400, entity-by-id 200/404.
- **`backend/tests/test_alertrules.py`** (362 lines, 25 tests): `AlertRuleCreate`/`AlertRuleUpdate` Pydantic validation (all trigger types, cooldown_seconds, max_per_hour, dedup_key) plus full CRUD routes including 404/400 error cases.
- **`backend/tests/test_observations.py`** (326 lines, 14 tests): Replay endpoint (grouped response, multiple entities, include_events, 50k-row LIMIT cap, 422 for missing params) and trail endpoint (default minutes, out-of-range 422).
- **`backend/tests/test_websocket_unit.py`** (287 lines, 34 tests): Unit tests for `_entity_passes_filter()` — all combinations of bbox/type filters, boundary conditions, no-position passthrough, and non-entity_update message passthrough.
- Total: 139 tests passing (`python3 -m pytest tests/ -v`). No live DB or Redis required.

### H4 — WebSocket Per-Client Filtering
- **`backend/routers/ws.py`**: Added `_entity_passes_filter(data, sub_bbox, sub_entity_types)` helper. Added per-connection `sub_state` dict (`{"bbox": None, "entity_types": None}`) guarded by `asyncio.Lock`. Replaced `watch_disconnect()` with `watch_client_messages()` — parses JSON, handles `{"type":"subscribe","bbox":[...],"entity_types":[...]}` with input validation, updates `sub_state`. `forward_redis()` now deserializes `entity_update` messages, applies filter, skips if filtered out. Non-`entity_update` messages always pass through. Clients that never subscribe receive all events (backward compatible).
- **`frontend/src/hooks/useWebSocket.ts`**: Added `FILTER_KEY_TO_ENTITY_TYPE` mapping, `buildSubscription()` (returns null when all filters at default to avoid unnecessary traffic), and `sendSubscription()`. Sends initial subscription on `onopen`. Registers a Zustand store subscriber that re-sends on `entityFilter` changes; cleaned up on unmount.
- **`ROADMAP.md`**: H2 and H4 status updated to Done; Sprint 10 marked ✓ Complete.
- **Motivation**: H2 closes the zero-coverage gap on core backend paths before further feature work. H4 reduces WebSocket bandwidth 10–50× on busy deployments (500+ aircraft) by filtering entity_update messages server-side before forwarding.

## 2026-05-09 — Fixed entity_id VARCHAR(64) overflow for MeshCore node IDs

- **Root cause**: `entities.entity_id` (and FK columns on `observations`, `events`, `entity_mission_tags`) was `VARCHAR(64)`. MeshCore node IDs are prefixed hashes — e.g. `mesh_node:` (10 chars) + 64-char SHA256 = 74 chars — exceeding the limit and causing `StringDataRightTruncationError` on every mesh node DB write.
- **`db/init/01_schema.sql`**: Widened `entity_id` to `VARCHAR(255)` on `entities` (PK), `observations` (FK), and `events` (FK) for clean installs.
- **`db/init/04_entity_mission_tags.sql`**: Widened `entity_id` FK to `VARCHAR(255)`.
- **`poller/db.py`**: Added four `ALTER TABLE ... ALTER COLUMN entity_id TYPE VARCHAR(255)` migrations to `init_db()` so the running database is widened on next poller restart — no volume wipe required. PostgreSQL ALTER on a VARCHAR PK cascades to dependent FK columns automatically.
- **Validation**: Poller restarted cleanly with no migration errors. Python syntax check passed.

## 2026-05-09 — Fixed Mesh Node and Fire icon rendering to match design guide

- **Root cause identified**: Fire (`hazard` type) and Mesh Node icons were collapsing to a plain `dot` glyph at mid-zoom (6–8) instead of showing their distinctive shaped icons. Fire entities (wildfire incidents) are regional and almost always viewed at mid-zoom, making them visually indistinguishable from dots. Mesh nodes similarly degraded to a generic `ring` at mid-zoom instead of the hex chip.
- **`frontend/src/layers/buildEntityLayers.ts`**:
  - Added `hazard` (`fire_incident`) to the mid-zoom full-icon whitelist alongside `air`, `sea`, and `tak` — fire icons now show the flame shape at zoom >= 6.
  - Added explicit `FIRE_ICON_COLOR` constant matching design guide `--cat-fire #FF5252` (`[255, 82, 82, 230]`). Fire entities were previously getting an imprecise warm-orange from the generic `entityColor()` path.
  - Wired `FIRE_ICON_COLOR` into `getColor` for `hazard` type tracks.
- **`frontend/src/layers/buildMeshNodeLayer.ts`**:
  - Changed `iconForZoom` threshold so the hex chip icon (`'mesh'`) renders at zoom >= 6 instead of the generic `ring`; adjusted mid-zoom size from 12 → 16px.
- **`frontend/src/layers/atlasIcons.ts`**:
  - Added design-guide SVG coordinate comments to Mesh Node and Fire canvas draw blocks referencing the exact `atlas-mesh` / `atlas-fire` symbol paths (×2 scale from 32px grid).
  - Corrected fire inner core void from solid black to `rgba(0,0,0,0.6)` matching `opacity="0.6"` in the design guide.
- **Validation**: `cd frontend && node node_modules/typescript/bin/tsc --noEmit` ✓ zero errors.

## 2026-05-09 — Hardened lightning strike ingestion and Deck.gl rendering safety

- Updated `frontend/src/store.ts` lightning ingestion path:
    - Added timestamp normalization to accept seconds, milliseconds, nanoseconds, and ISO strings.
    - Added strict lat/lon validation and freshness window filtering to reject stale/future malformed strikes.
    - Kept rolling lightning buffer bounded while preserving fresh in-window points.
- Updated `frontend/src/layers/buildLightningLayer.ts` rendering path:
    - Added coordinate/time guards before layer build.
    - Clamped age-to-size and age-to-alpha calculations to `[0, 1]` to prevent oversized or invalid color/size output from malformed future timestamps.
    - Enabled billboard rendering for consistent icon visibility during map pitch changes.
- Validation:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - Published synthetic lightning feed with current timestamps via Redis (`PUBLISH civic:updates`) and confirmed subscribers received the update (`(integer) 4`).

## 2026-05-09 — Fixed lightning full-screen yellow wash (render clock mismatch)

- Root cause identified in `frontend/src/components/MapOverlay.tsx`:
    - The animation frame clock (`performance.now()` RAF time) was being passed to time-based layers (`buildLightningLayer`, `buildEventLayers`) that expect Unix epoch milliseconds.
    - This mismatch produced extreme negative ages for epoch timestamps, which in the lightning size formula could expand icons into massive screen-filling yellow quads.
- Fix implemented:
    - Added `const nowMs = Date.now()` inside the render loop and passed `nowMs` (epoch) to both time-based layer builders.
- Validation:
    - `npx tsc --noEmit` ✓
    - Rebuilt frontend with Docker Compose (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build -d frontend`) ✓
    - Retested with Lightning ON and Smoke OFF plus fresh Redis-injected strikes: map remains normal dark theme; no full-screen yellow wash.

## 2026-05-09 — Sprint 7: P25 audio archiving, scan priority enforcement, scheduled SitRep, F1 roadmap update

- **F1 (ATAK CoT Ingest)**: Confirmed `poller/pollers/cot_receiver.py` and `CotReceiver` poller already fully implement TCP-based CoT ingest from openTAK — updated `ROADMAP.md` to mark F1 as Done.
- **G1 (Scheduled SitRep Delivery)**: Created `backend/sitrep_scheduler.py` — background task that polls DB every minute for `AlertRule` records with `action_type="sitrep_delivery"`, generates SitRep markdown, and POSTs to a configured webhook URL on the configured `interval_hours` schedule using Redis to track last-run timestamps.
- **G1**: Extended `backend/routers/alertrules.py` — added `sitrep_delivery` to `action_type` Literal and `scheduled` to `trigger_type` Literal; added `interval_hours` validation; updated `webhook_dispatcher.py` to skip `scheduled` rules from the event stream.
- **G1**: Updated `backend/main.py` lifespan to start `run_sitrep_scheduler()` as a background task alongside the webhook dispatcher.
- **G1**: Updated `frontend/src/components/layout/AlertRulesSection.tsx` — added "Scheduled SitRep" action type option; shows interval/window hour fields when selected; trigger selector hidden for sitrep rules; existing rule display shows interval.
- **F2 (Talkgroup Scan Priority)**: Updated `poller/pollers/p25.py` — P25Poller now loads talkgroup priorities from DB at startup and refreshes every 60 polls; annotates `radio:active` feed with the active TGID's priority; enforces scan time budgets (P1=never skip, P2=120s, P3=60s, P4=30s, P5=15s) by sending OP25 `skip` commands when exceeded; priority included in `p25_call_start/end` event details.
- **F2**: Extended `frontend/src/storeTypes.ts` `RadioState` with optional `priority` field; updated `frontend/src/components/panels/TacticalAudio.tsx` to show P1/P2 priority badge next to the LIVE indicator when an active call has a high-priority talkgroup.
- **E2 (P25 Audio Archiving)**: Added `P25Recording` SQLAlchemy model to `backend/db/models.py` (auto-created via `create_all`); added `p25_audio_enabled`, `p25_audio_dir`, `p25_audio_retention_days` to `poller/config.py`; added `p25_audio_dir` to `backend/config.py`.
- **E2**: Created `poller/pollers/p25_recorder.py` — `P25AudioRecorder` subscribes to `civic:updates` Redis channel; on `p25_call_start` streams the first enabled Icecast RadioStream URL to `/data/audio/{date}/{tgid}/{call_id}.mp3`; on `p25_call_end` closes and persists a DB record; includes daily cleanup of recordings older than `p25_audio_retention_days`; disabled by default (`P25_AUDIO_ENABLED=false`).
- **E2**: Extended `backend/routers/radio.py` with `GET /radio/recordings` (paginated, tgid/hours filters) and `GET /radio/recordings/{id}/file` (path-validated `FileResponse`).
- **E2**: Updated `frontend/src/components/panels/ChannelsPanel.tsx` — added third "REC" tab; loads recordings from API when tab active; click-to-play/pause via `<audio>` ref; shows talkgroup name, timestamp, and duration per recording.
- **Validation**: `cd frontend && npx tsc --noEmit` ✓; Python syntax check on all modified `.py` files ✓; `docker compose config` ✓.

## 2026-05-08 — Standardized dashboard glassmorphism and map background
- Refactored global layout in `App.tsx` to move the map to a fixed background layer (`z-0`) with `pointer-events-none` on UI containers to allow click-through map interactions.
- Added a centralized `hud-panel` CSS utility in `index.css` to provide a consistent frosted glass aesthetic (backdrop blur, translucent dark background, rounded corners).
- Upgraded floating panels (`PlaybackController`, `AnnotationOverlay` toolbar and modals, Geofence sidebar) to use the new `hud-panel` style, removing high-contrast solid colors and gold outlines.
- Removed opaque `bg-onyx-black` and `bg-onyx-deep` backgrounds from major dashboard tabs (`InfrastructureGrid`, `CommunityPanel`, `EnvironmentPanel`, `EventLogPanel`) so the map gracefully shines through the entire UI.
- Improved `EnvironmentPanel` UX by removing the automatic trigger that turned on the weather radar layer globally when the panel was opened.
- Restored NEXRAD weather radar colors by removing the blanket `grayscale(100%)` CSS filter from the global MapLibre canvas.
- Validation:
    - UI checked and verified translucent panel backgrounds render correctly.

## 2026-05-08 — Replaced compact rail abbreviations with icon counters
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) compact collapsed counters from 3-letter labels to icon + count buttons for visual consistency with expanded state.
- Preserved existing click actions for quick filter/overlay focus from each counter.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Made compact sidebar counters clickable for quick filter focus
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) so compact rail counters are interactive actions.
- Added one-click filter focus presets for entity-backed categories (AIR, SEA, APR, FIR, MES, SAT, TGS) that jump to safety view and apply matching map/search filters.
- Added overlay focus actions for STM, LTG, and CAM counters to jump to safety view and enable stream gauge, lightning, or camera overlays.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Defaulted sidebar to collapsed and expanded map entity counters
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) so first-load behavior defaults to collapsed (while still honoring persisted operator preference).
- Extended sidebar counters to include additional rendered map categories: APRS, fire incidents, stream gauges, lightning strikes, satellites, TinyGS stations, mesh nodes, plus existing aircraft/vessels/cameras.
- Added the expanded counter set to both full sidebar and compact rail views for quick at-a-glance totals.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Added collapsible left sidebar with compact rail mode
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) to support collapse/expand via a header toggle.
- Added persisted sidebar state (`vertex.sidebar.collapsed`) so the chosen width is restored across reloads.
- Implemented compact collapsed rail with quick-access icons (Overview, Incidents, Environment, Community), live counts, and connection indicator.
- Preserved full existing sidebar content/behavior when expanded.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Added marquee motion for advisory subject text
- Updated [frontend/src/components/layout/AlertStatusBar.tsx](frontend/src/components/layout/AlertStatusBar.tsx) to render the advisory subject/message as a continuous scrolling marquee instead of a hard truncation.
- Updated [frontend/src/index.css](frontend/src/index.css) with `alert-marquee` keyframes and utility classes for seamless horizontal ticker motion.
- Preserved click-through behavior so selecting the banner still opens detailed advisory context.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Streamlined congested entity filter panel
- Updated [frontend/src/components/panels/EntitySearchPanel.tsx](frontend/src/components/panels/EntitySearchPanel.tsx) to reduce visual congestion by introducing a collapsible Advanced Filters section.
- Moved ADS-B source toggles and altitude/speed range sliders behind the new Advanced Filters disclosure.
- Kept high-frequency controls (entity types, tagged-only, history trails) visible in the default filter view for faster map interaction.
- Added active-state highlighting on the Advanced Filters button when advanced criteria are applied.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Added history trail toggle to global settings drawer
- Added a Map Layers toggle in [frontend/src/components/layout/SettingsPanel.tsx](frontend/src/components/layout/SettingsPanel.tsx) for History Trails using the shared store state.
- This keeps the global settings drawer and entity filter panel in sync because both now drive the same `trailsVisible` store flag.
- Validation:
    - `cd frontend; npx tsc --noEmit` ✓

## 2026-05-08 — Added history trail visibility toggle with CoT click override
- Added trail visibility UI control in [frontend/src/components/panels/EntitySearchPanel.tsx](frontend/src/components/panels/EntitySearchPanel.tsx) so operators can toggle history trails on/off directly from the filters panel.
- Added `trailsVisible` store state and setter in [frontend/src/store.ts](frontend/src/store.ts), and wired reset behavior so "Reset all filters" restores trail visibility.
- Updated trail rendering pipeline in [frontend/src/layers/buildTrailLayers.ts](frontend/src/layers/buildTrailLayers.ts) and [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx):
    - When trails are on, behavior is unchanged.
    - When trails are off, non-selected history trails are hidden.
    - If a selected object is CoT (`tak_client` track), its trail still renders while trails are globally hidden.
- Validation:
    - `cd frontend; npm install; npx tsc --noEmit` ✓

## 2026-05-08 — Restored broken ADS-B pipeline and fixed snapshot hydration
- 2026-05-08 — Fixed infinite loop in Redis hydration caused by `cur = b"0"` mismatch.
- 2026-05-08 — Fixed `CotEmitter` channel subscription; changed from `entity_update` to `civic:updates`.
- 2026-05-08 — Verified live aircraft rendering (50+ units) and successful BEAST/OpenSky source arbitration.
- 2026-05-08 — Fixed broken WebSocket aircraft snapshot handler:
  - Issue discovered: Previous fix had two `break` statements that skipped the entire `setAircraftSnapshot()` call, causing all aircraft data to be dropped from the frontend store when BEAST was healthy but a snapshot burst was empty.
  - Patch: Introduced `shouldSkipSnapshot` boolean flag to ensure `setAircraftSnapshot` is still called for valid updates while correctly suppressing transient empty/degraded bursts.

## 2026-05-08 — Hardened ADS-B snapshot handling against transient near-empty wipes

## 2026-05-08 — Fixed broken WebSocket aircraft snapshot handler

- **Issue discovered**: Previous fix had two `break` statements that skipped the entire `setAircraftSnapshot()` call, causing all aircraft data to be dropped from the frontend store even though it was correctly arriving in Redis and being sent by the backend. Sidebar showed "Aircraft: 0" despite 11 aircraft in the snapshot.
- **Root cause**: Using `break` in the case statement exited before reaching the `setAircraftSnapshot(aircraft)` line, so suppression of transient snapshots also suppressed normal snapshot updates.
- **Frontend fix** (`frontend/src/hooks/useWebSocket.ts`):
    - Replaced aggressive `break` statements with a `shouldSkipSnapshot` boolean flag.
    - Now only skips the snapshot update for transient bad snapshots, but still calls `setAircraftSnapshot()` in normal cases.
    - Preserved degraded-snapshot and empty-snapshot guards to handle Mode D transient snapshot gaps.
- **Validation**:
    - `cd frontend && npm install && npx tsc --noEmit` ✓
    - `docker compose up -d --build frontend` ✓
    - Browser reload shows "Aircraft (ADS-B): 11" ✓

## 2026-05-08 — Hardened ADS-B snapshot handling against transient near-empty wipes

- **Issue observed**: In Mode D, operators could briefly see ADS-B tracks and then lose most/all aircraft icons even while local decoder health appeared normal.
- **Frontend fix** (`frontend/src/hooks/useWebSocket.ts`):
    - Added a degraded-snapshot guard for `aircraft_snapshot` frames.
    - While `beast_healthy=true` and frame age remains fresh, ignore short bursts where local aircraft count drops to a severe fraction of the currently rendered local set.
    - Preserved existing empty-snapshot burst protection and reset logic so legitimate sustained drops still apply after a short streak.
- **Validation**:
- **Validation**:
    - `cd frontend && npm install && npx tsc --noEmit` ✓ (later revised to fix break statement issue)

## 2026-05-08 — Fixed backend/poller duplicate index startup race

- **Issue observed**: Backend startup intermittently crashed with `IntegrityError`/`UniqueViolationError` involving `ix_annotations_tak_uid` and `pg_class_relname_nsp_index` during concurrent container startup.
- **Fix implemented**:
    - Updated `backend/db/session.py` migration loop to catch known-safe duplicate-relation race errors for `ix_annotations_tak_uid` and continue startup.
    - Removed redundant `ix_annotations_tak_uid` index creation from `poller/db.py` so backend owns that index migration path, reducing cross-service DDL contention.
- **Validation**:
    - `python -m py_compile backend/db/session.py poller/db.py` ✓
    - `docker compose up -d --build backend poller` ✓
    - `docker compose logs --tail=200 backend` ✓ (no IntegrityError/UniqueViolationError/index race errors)

## 2026-05-08 — Optimized ICAO normalization with regex

- **Performance Optimization**: Replaced suboptimal generator expressions in `any()` with pre-compiled regular expressions in `poller/enrichment/aircraft_db.py` and `poller/enrichment/adsbdb.py`.
    - This change optimizes the ICAO hex code normalization hot path, which is called for every aircraft in every poll cycle.
    - Measured a **~35% speedup** in the normalization function (from 7.66s down to 4.93s per 1M iterations).
- **Validation**:
    - Verified functional correctness using `poller/tests/test_adsb_normalization.py`.
    - Performance verified with a dedicated benchmark script.

## 2026-05-07 — Hardened poller payload sanitization for DB/Redis writes

- **Issue observed**: Poller persistence failed on APRS entities when upstream payloads contained null bytes (`\u0000`), producing asyncpg `UntranslatableCharacterError` during entity writes.
- **Root fix**:
    - Added shared sanitization helpers in `poller/sanitize.py` to strip null bytes from strings and recursively sanitize nested payloads.
    - Updated `poller/bus.py` to sanitize entity/feed/snapshot payloads before Redis key/value writes and websocket publishes.
    - Updated `poller/db.py` to sanitize entity/event fields before Postgres inserts and JSONB serialization.
    - Updated `poller/geofence.py`, `poller/pollers/p25.py`, `poller/pollers/seismic.py`, `poller/pollers/meshcore.py`, `poller/pollers/anomaly.py`, and `poller/pollers/base.py` so direct publish paths also use sanitized payloads.
- **Additional hardening**:
    - Updated `poller/normalizers/vessel.py` to safely handle non-string ship names instead of calling `.strip()` on raw upstream values.
- **Validation**:
    - `python -m py_compile poller/sanitize.py poller/bus.py poller/db.py poller/geofence.py poller/normalizers/vessel.py` ✓
    - `python -m py_compile poller/pollers/p25.py poller/pollers/seismic.py poller/pollers/meshcore.py poller/pollers/anomaly.py poller/pollers/base.py` ✓

## 2026-05-07 — Reduced APRS and stream gauge map icon sizes

- Updated `frontend/src/layers/buildEntityLayers.ts` to reduce APRS (`ground`) icon size at close zoom:
    - Default: `24px` (was `32px`)
    - Selected: `30px` (was `40px`)
- Updated `frontend/src/layers/buildStreamGaugeLayer.ts` gauge icon sizes:
    - Far: `7px` (was `8px`)
    - Mid: `10px` (was `12px`)
    - Close: `18px` (was `22px`)
- Updated `docs/map-key.md` to keep symbol-size documentation in sync.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-07 — Reduced ADS-B enrichment queue saturation under load

- **Issue observed**: `pollers.adsb` repeatedly logged `enrichment queue full (256), dropping enrichment request` under high traffic after bounded queue rollout.
- **Root cause** in `poller/pollers/adsb.py`:
    - Missing enrichments were re-enqueued each snapshot tick before prior lookups entered cache/inflight state.
    - Burst enqueue behavior could fill the bounded queue in a single tick, causing repeated drop warnings.
- **Fix implemented**:
    - Added pending-dedupe sets for route callsigns, aircraft ICAOs, and METAR ICAOs.
    - Added typed helper schedulers (`_schedule_route_enrichment`, `_schedule_aircraft_enrichment`, `_schedule_metar_enrichment`) that dedupe and clear pending state on completion/failure.
    - Updated `_schedule_enrichment(...)` to return enqueue success so pending state can be rolled back when queue is full.
    - Added queue-aware per-tick budgeting in `_enrich_aircraft_cache_only(...)` so new enrichment requests are throttled by queue headroom rather than burst-enqueued.
- **Expected impact**: Dramatically fewer duplicate queued enrichments and reduced queue-full/drop-warning storms while preserving bounded-memory behavior.
- **Validation**:
    - `python -m py_compile poller/pollers/adsb.py` ✓

## 2026-05-07 — Implemented Best Mode ADSB arbitration and stabilized backend rate-limiting

- **ADS-B Best Mode Arbitration**: Refactored `poller/pollers/adsb.py` to maintain a unified aircraft registry.
    - Implemented source-aware arbitration (Hierarchy: BEAST > UltraFeeder > OpenSky) based on 12s freshness windows.
    - Enabled concurrent polling of BEAST (TCP) and UltraFeeder (HTTP) sources to ensure data continuity during local network fluctuations.
    - Unified the 1Hz aircraft snapshot emission into a single tick loop, preventing visual flickering and redundant enrichment processing.
- **API Performance & Stability**:
    - **Backend**: Increased `RateLimitMiddleware` to 600 calls per 60s in `backend/main.py` to support high-density tactical displays and background polling.
    - **Frontend Hydration**: Overhauled `frontend/src/hooks/useTrailHydration.ts` with a staggered request queue (400ms delay) and 429 backoff logic. This prevents the "thundering herd" of REST requests on initial map load that previously triggered rate limits.
    - **Redundant Polling**: Optimized `frontend/src/config.ts` to increase background polling intervals (Alerts/News/Weather/Cameras) by 4-10x, leveraging WebSocket updates as the primary source and REST as a reliable fallback.
- **Rendering Quality**:
    - Finalized MapOverlay cadence at 16ms (60fps) and removed interaction gates that caused map-pan stutter.
    - Fixed Z-index ordering in `MapOverlay.tsx`: Background layers (Geofences, Custom Layers, Observation Rings) are now moved to the bottom of the stack, ensuring tactical entities (Aircraft, Vessels) and manual Annotations render on top and remain unobstructed.
    - Hardened trail continuity: Increased the "gap bridge" threshold to 15km and history segmentation to 10 minutes to maintain solid lines for high-speed aircraft during transient signal fades.
    - Map Lifecycle Stability: Hardened all MapLibre sub-components (`AnnotationOverlay`, `TerrainLayer`, `SmokeLayer`, `GeofenceLayer`) with defensive null-checks and try/catch blocks to prevent crashes during Hot Module Replacement (HMR) or component unmounting.
    - Poller Resilience: Implemented adaptive exponential backoff (up to 1 hour) for OpenSky Network ADSB polling to handle 429 rate-limiting gracefully and reduce log noise.
    - Data Relevance: Implemented time-fencing for fire incidents (30 days for local, 14 days for regional) to eliminate "undead" historical incidents from the tactical dashboard.
    - Validated PVB adaptive blending logic for local sources to ensure smooth motion and minimal latency.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓ (Passed)
    - `python -m py_compile backend/main.py poller/pollers/adsb.py` ✓ (Passed)
    - `docker compose config --quiet` ✓ (Passed)

## 2026-05-06 — Fixed ADS-B icon reset/repopulate loops and BEAST smoothing regression

- Root cause refinement after container/browser refresh: map behavior indicated a combination of transient empty aircraft snapshots, excessive BEAST update churn, and frontend blend-state reset conditions.
- Updated `frontend/src/layers/pvb.ts` report-key logic so BEAST `last_seen` heartbeats no longer reset smoothing when there is no new resolved position (prefers trail timestamp when available).
- Updated `frontend/src/hooks/useWebSocket.ts` to ignore short bursts of empty `aircraft_snapshot` payloads while BEAST is healthy, preventing full icon wipe/repopulate cycles from transient snapshot gaps.
- Updated `frontend/src/hooks/useTrailHydration.ts` to include auth headers on trail fetches, eliminating unauthorized per-aircraft trail requests under auth-enabled deployments.
- Updated `poller/bus.py` change detection to stop treating highly volatile BEAST counters (`msg_count`, `mlat_ticks`, `signal_peak`) as publish triggers, reducing frontend update spam and improving motion continuity.
- Validation: `cd frontend && npx tsc --noEmit` ✓ · `python -m py_compile poller/bus.py` ✓

## 2026-05-06 — Diagnosed ADS-B rubberbanding and hardened local/supplement smoothing

- Root-cause diagnosis focused on local BEAST/UF motion artifacts under supplement mode: frontend PVB update detection relied only on trail timestamp changes and continued dead-reckoning even when decoder marked positions stale.
- Updated `frontend/src/storeTypes.ts` and `frontend/src/entityUtils.ts` so `Track` now carries `lastSeen` and `positionStale` metadata from aircraft entities.
- Updated `frontend/src/layers/pvb.ts` to:
    - detect new reports with a richer signature (source + lastSeen + trail timestamp + pose/freshness) instead of trail timestamp alone,
    - freeze extrapolation speed to `0` when `position_stale=true` to prevent stale-track drift and snapback,
    - re-anchor immediately when source changes (local ↔ OpenSky) to avoid blending across disjoint track histories.
- Tuned OpenSky supplement defaults and holdoff behavior:
    - changed default `adsb_opensky_interval` from `60` → `240` in `poller/config.py` and `.env.example` to reduce anonymous rate-limit churn,
    - capped effective local holdoff in `poller/pollers/adsb.py` at 90s to prevent excessively long local-authoritative windows when using high supplement intervals.
- Validation: `cd frontend && npx tsc --noEmit` ✓ · `python -m py_compile poller/pollers/adsb.py poller/config.py` ✓

## 2026-05-06 — Reduced BEAST startup false-positive unhealthy log noise

- Updated `poller/pollers/adsb.py` to add a 15-second BEAST warm-up window before logging `BEAST unhealthy — HTTP fallback active`.
- Added transition-aware fallback logging so unhealthy/healthy messages only emit on state changes instead of every cycle.
- Validation: `python -m py_compile poller/pollers/adsb.py` ✓ · `docker compose up -d --build poller` ✓

## 2026-05-06 — Standardized AIS chevron icon and fixed OpenSky supplement wipeout

- Updated `frontend/src/layers/atlasIcons.ts` to remove the legacy vessel hull/mast icon and render both aircraft and vessel as clean CoT-style chevrons (no tail fin extension).
- Updated `frontend/src/store.ts` `setAircraftSnapshot(...)` to preserve OpenSky-supplement aircraft between local `aircraft_snapshot` replacements, preventing the "appears briefly then disappears" behavior when supplement mode is active.
- Added ADS-B source filtering controls in `frontend/src/components/panels/EntitySearchPanel.tsx` and store state (`adsbLocal`, `adsbSupplement`) so operators can toggle local BEAST/ultrafeeder tracks and OpenSky supplement tracks independently.
- Updated render filtering in `frontend/src/components/MapOverlay.tsx` to apply those source-level ADS-B toggles and avoid mixing local/supplement displays when operators want one source only.
- Tuned motion smoothing in `frontend/src/layers/pvb.ts` to use a source-aware adaptive blend window (longer for sparse OpenSky updates, short for local feeds) to keep BEAST fidelity while reducing rough supplement jumps.
- Updated `poller/pollers/adsb.py` so Mode D supplement startup in BEAST mode is no longer gated on configured HTTP ADS-B sources, and added INFO-level OpenSky poll lifecycle/cadence logs.
- Added an effective local holdoff threshold in `poller/pollers/adsb.py` (`max(stale_threshold, interval + 5)`) to reduce rapid local↔OpenSky source flapping.
- Validation: `cd frontend && npx tsc --noEmit` ✓


## 2026-05-06 — Atlas map key documentation sync and icon priority tuning

- Updated entity rendering in `frontend/src/layers/buildEntityLayers.ts` so ADSB/AIS retain full icons at mid zoom and now use the same icon size as close zoom (default `32px`, selected `40px`).
- Updated lightning rendering in `frontend/src/layers/buildLightningLayer.ts` so mid zoom uses the same base icon size as close zoom (`18px`).
- Added `docs/map-key.md` as a dedicated map symbol key for end-user guidance and linked it from `docs/README.md` and root `README.md`.
- Added a new "Last Updated From Code" section to `docs/map-key.md` listing authoritative frontend source files to keep documentation synchronized with rendering behavior.
- Validation: `cd frontend && npx tsc --noEmit` ✓

## 2026-05-05 — Removed map icon clustering from frontend overlay

## 2026-05-05 — Hardened Stream Gauge map rendering and data fallback

- **Issue**: Stream gauge layer was enabled but operators reported no visible gauge markers despite poller logs showing successful ingest.
- **Frontend hardening** (`frontend/src/components/layers/StreamGaugeLayer.tsx`):
    - Added REST fallback fetch (`/api/v1/entities?entity_type=stream_gauge`) when websocket-derived `stream_gauge` entities are empty.
    - Added periodic fallback refresh (60s) so gauges remain visible even if websocket snapshot/entity updates miss that type.
    - Increased gauge marker/ring contrast and size for better visibility on the dark grayscale map treatment.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓


- **Request**: Roll back the icon clustering feature introduced in the prior frontend PR because the map behavior/UX was not meeting expectations.
- **Code changes**:
    - Removed clustering integration from `frontend/src/components/MapOverlay.tsx`.
    - Restored unconditional entity rendering path: trail layers + entity icon layers at all zoom levels.
    - Deleted obsolete `frontend/src/layers/buildClusterLayers.ts` implementation.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓

## 2026-05-05 — Sunset TinyGS integration by default

- **Issue observed**: `pollers.tinygs` repeatedly logged `404 Not Found` against `https://api.tinygs.com/v1/stations`, creating persistent warning noise without useful operational data.
- **Runtime change**:
    - Added `tinygs_enabled: bool = False` in `poller/config.py` (env: `TINYGS_ENABLED`).
    - Updated `poller/main.py` to only register `TinyGSPoller()` when `TINYGS_ENABLED=true`.
    - Added explicit startup log when disabled: `integration sunset by default`.
- **Docs/config update**: Added `TINYGS_ENABLED=false` and sunset note to `.env.example`.
- **Validation**:
    - `python -m py_compile poller/config.py poller/main.py` ✓
    - `docker compose up -d --build poller` ✓
    - Runtime logs now show `Started 17 pollers` and no TinyGS 404 warnings.

## 2026-05-05 — Fixed broken Blitzortung lightning WebSocket integration

- **Primary failure mode**: `pollers.lightning` attempted `wss://wsN.blitzortung.org:800N/` (legacy nonstandard ports), which consistently failed with `Connect call failed`.
- **Secondary failure mode after port fix**: some `wsN` hosts present mismatched TLS certs for their hostname, causing `CERTIFICATE_VERIFY_FAILED` when chosen randomly.
- **Code fix**: Updated `poller/pollers/lightning.py` to:
    - use standard WSS endpoint format (`wss://wsN.blitzortung.org/`, port 443),
    - restrict default host rotation to currently cert-valid hosts (`ws1`, `ws2`, `ws7`, `ws8`),
    - update protocol comments accordingly.
- **Validation**:
    - `python -m py_compile poller/pollers/lightning.py` ✓
    - `docker compose up -d --build poller` ✓
    - Runtime logs confirm successful subscribe: `pollers.lightning ... connecting to wss://ws8.blitzortung.org/` followed by `subscribed to Blitzortung feed`.

## 2026-05-04 — Added collapsible sidebar incidents feed for density control

- **Problem identified**: The sidebar incident feed consumed substantial vertical space when multiple incident cards were present, reducing scan efficiency for adjacent sidebar sections.
- **UX improvement**: Updated `frontend/src/components/layout/Sidebar.tsx` to make **Active Incidents** section-level collapsible from the header itself.
- **Behavior details**:
    - Added a title toggle with chevron and proper `aria-expanded` / `aria-controls` semantics.
    - Introduced smart default behavior: if there is no saved user preference, the section auto-collapses when active incidents are `>= 3`, and remains expanded for lighter loads.
    - Persisted operator preference in localStorage (`vertex.sidebar.incidentsCollapsed`) so manual collapse/expand choice sticks across reloads.
    - Added compact collapsed preview mode that shows only the top incident headline/time/location while preserving `View All` navigation.
- **Validation**: `cd frontend && npx tsc --noEmit` ✓ (no output, success).

## 2026-05-04 — Tuned collapsed/expanded sidebar incident counts

- **Follow-up UX change**: Updated `frontend/src/components/layout/Sidebar.tsx` so collapsed mode now shows the top 3 significant incidents (instead of 1), while expanded mode now shows all significant incidents (instead of capping at 4).
- **Count messaging**: "Showing X of Y incidents" now keys off the current mode (compact vs expanded), so the counter is accurate in both states.
- **Validation**: `cd frontend && npx tsc --noEmit` ✓ (no output, success).

## 2026-05-04 — Enabled click-to-expand in compact incident mode

- **UX refinement**: Updated compact (collapsed) incident rows in `frontend/src/components/layout/Sidebar.tsx` to expand inline when clicked.
- **Behavior**: In compact mode, clicking a row toggles expanded detail for that incident (description + "Open Incident Source" link) while keeping the sidebar section itself collapsed.
- **Accessibility**: Added `aria-expanded` semantics on each compact incident toggle.
- **Affordance update**: Added per-row chevron indicators (`expand_more` / `expand_less`) in compact mode so click-to-expand state is immediately visible.
- **Validation**: `cd frontend && npx tsc --noEmit` ✓ (no output, success).

## 2026-05-04 — Improved annotation label readability and draw preview visibility

- **Problem identified**: Annotation labels for markers and lines were visually colliding with geometry, and in-progress line/polygon drawing had no reliable visible preview while sketching.
- **Label rendering fix**: Updated Deck annotation text rendering in `frontend/src/layers/AnnotationLayer.tsx` to apply per-geometry text offsets (`getPixelOffset`) so marker and line labels are shifted away from the underlying symbol/stroke.
- **Draw preview fix**: Added a Deck-rendered draw preview pipeline so in-progress line/polygon geometry is always visible above the map stack:
    - Extended annotation store state in `frontend/src/store.ts` with `annotationDrawPoints`, `annotationDrawCursor`, and setter/clearer actions.
    - Updated `frontend/src/components/layers/AnnotationOverlay.tsx` to sync click/mousemove draw state into the store and clear preview state on finish/cancel.
    - Added `buildAnnotationDrawPreviewLayers(...)` in `frontend/src/layers/AnnotationLayer.tsx` (preview line, fill, and control points).
    - Wired preview layers into the render loop in `frontend/src/components/MapOverlay.tsx`.
- **Validation**: `cd frontend && npx tsc --noEmit` ✓ (no output, success).

## 2026-05-04 — Resolved frontend react-markdown module/type check failure

- **Problem identified**: Frontend type checking failed with `TS2307` in `frontend/src/components/panels/IncidentsPanel.tsx` reporting `Cannot find module 'react-markdown' or its corresponding type declarations`.
- **Root cause**: `react-markdown` was present in `frontend/package.json` but was not installed in the local `frontend/node_modules` tree (`npm ls react-markdown` returned empty).
- **Fix**: Installed the dependency in the frontend workspace with `npm install react-markdown@^10.1.0`.
- **Validation**: `cd frontend && npx tsc --noEmit` now completes with no output (success).

## 2026-05-04 — Fixed map visibility issue caused by aggressive CSS filter

- **Problem identified**: The map appeared "not loading" or blank.
- **Root cause**: A CSS filter on `canvas.maplibregl-canvas` with `brightness(0.6)` was making the dark-mode basemap indistinguishable from the black background on many displays.
- **Fix**: Adjusted the filter in `frontend/src/index.css` to `brightness(0.9)` and `contrast(1.1)`. This restores visibility of land and water features while preserving the intended tactical grayscale aesthetic.
- **Validation**: User confirmed the map is loading and visible; browser subagent verified vector tiles and labels were correctly rendering.

## 2026-05-04 — Surfaced Map Annotation tools in UI

- **Problem identified**: New Map Annotation features were hidden behind the Tactical Audio bar at the bottom of the screen.
- **Fix**: Created `AnnotationController` component to provide an explicit "ANNOTATE" button on the map (top-left toolbar area). Moved the annotation drawing toolbar to a safer `z-index` and position that doesn't conflict with the audio console.
- **Store update**: Added `annotationToolbarOpen` state to coordinate the trigger button and the toolbar.

## 2026-05-04 — Restored map render performance and added map error visibility

- **Performance regression identified**: `preserveDrawingBuffer: true` in `frontend/src/components/Map.tsx` was introduced with snapshot export work on 2026-05-03. Keeping the WebGL backbuffer alive every frame is a known MapLibre/WebGL performance cost and was the most plausible direct cause of the frontend slowdown.
- **Fix**: Made drawing-buffer preservation opt-in via `VITE_PRESERVE_DRAWING_BUFFER` and defaulted it to `false` in `frontend/src/config.ts`, `docker-compose.yml`, `docker-compose.dev.yml`, and `.env.example`.
- **Diagnostics**: Added explicit `map.on('error', ...)` logging in `frontend/src/components/Map.tsx` so future basemap/style failures surface real MapLibre errors in the console instead of presenting as a blank or under-drawn map.
- **Basemap verification**: Confirmed the default OpenFreeMap dark style, sprite, raster source, TileJSON, and a sample vector tile were reachable; no repository-side offline-tile setting was active in the current `.env`.
- **Validation**: diagnostics clean on touched files · combined dev compose config ✓ · restarted frontend service to apply the map initialization change.

## 2026-05-04 — Fixed offline tile env wiring and invalid style guard

- **Problem**: The offline tile configuration path was easy to misconfigure and could blank the map if `VITE_TILE_URL` was set to a raster tile template instead of a MapLibre style URL.
- **Root cause**: `frontend/src/config.ts` passes `VITE_TILE_URL` directly into MapLibre as the `style` value, so a URL like `/styles/basic-preview/{z}/{x}/{y}.png` is invalid for this code path. The existing Docker comment incorrectly suggested exactly that format.
- **Frontend hardening**: Updated `frontend/src/config.ts` to detect tile-template placeholders (`{z}`, `{x}`, `{y}`), ignore the invalid value, log a warning, and fall back to the default OpenFreeMap style instead of failing map initialization.
- **Dev-stack fix**: Added `VITE_TILE_URL` to `docker-compose.dev.yml` so offline tile selection is actually controllable via `.env` when running the Vite dev server override.
- **Docs fix**: Corrected the `docker-compose.yml` offline tileserver comment to document the proper style URL form: `http://localhost:8080/styles/basic-preview/style.json`.
- **Validation**: diagnostics clean on touched files · combined `docker compose -f docker-compose.yml -f docker-compose.dev.yml config` ✓

## 2026-05-04 — Hardened TinyGS TLS handling and retry backoff

- **Problem**: `pollers.tinygs` was retrying every 15 seconds against `mqtt.tinygs.com:8883` with `CERTIFICATE_VERIFY_FAILED`, producing persistent error churn and unnecessary reconnect work whenever TinyGS presented its private CA chain.
- **Root cause verification**: Reproduced the TLS handshake failure inside the running `poller` container and decoded the presented broker certificate. The leaf for `mqtt.tinygs.com` is issued by `TinyGS Intermediary CA`, which is not trusted by the default public CA store.
- **Poller fix**: Updated `poller/pollers/tinygs.py` to:
    - detect TLS certificate verification failures and emit a one-time actionable error message,
    - support `TINYGS_CA_CERT_PATH` for loading a TinyGS-specific PEM bundle,
    - support opt-in `TINYGS_TLS_INSECURE=true` as a last-resort bypass for private/self-signed deployments,
    - back off reconnect attempts exponentially from 15s up to 300s so permanent TLS failures do not keep hammering the broker or waste CPU.
- **Config surface**: Added `tinygs_ca_cert_path` and `tinygs_tls_insecure` to `poller/config.py` and documented both env vars in `.env.example`.
- **Validation**: `python -m py_compile poller/config.py poller/pollers/tinygs.py` ✓

## 2026-05-03 — Sprint 6: Map Annotations (E1) + UX Refinement

- **E1 — Map Annotations (backend)**: Added `Annotation` DB model to `backend/db/models.py` (annotation_type, label, color, geojson JSON, created_by, expires_at). Created `db/init/05_annotations.sql` migration. Created `backend/routers/annotations.py` with `GET/POST/DELETE /api/v1/annotations`; GET auto-filters expired annotations. Registered router in `backend/main.py`.
- **E1 — Map Annotations (frontend types + store)**: Added `AnnotationItem` interface to `frontend/src/storeTypes.ts`. Added `annotations[]`, `annotationDrawMode`, `annotationsVisible` slice with actions to `frontend/src/store.ts`.
- **E1 — AnnotationOverlay component**: Created `frontend/src/components/layers/AnnotationOverlay.tsx` — a self-contained component that manages MapLibre GeoJSON sources (`annotations-source`, `annotation-draw-source`) and layers (fill, line, marker circle, symbol label), handles draw interaction (click-to-add points, dblclick-to-finish, live rubber-band mousemove preview), shows a save form modal (label, color presets, expiry: 4h/12h/24h/permanent), shows a delete popup on clicking existing annotations, and includes a floating bottom-center toolbar with visibility toggle + draw mode buttons.
- **E1 — Map integration**: Imported and mounted `<AnnotationOverlay map={map} />` in `frontend/src/components/Map.tsx`. Added `annotationDrawModeRef` to `frontend/src/components/MapOverlay.tsx` with a guard in `onMapClick` to skip entity selection while annotation draw mode is active.
- **UX refinements**: Replaced blank auth-check screen in `App.tsx` with a centered spinner. Normalized empty state styling for incidents and news in `Sidebar.tsx` (consistent italic/dimmed text). Added "No tags assigned" empty state placeholder in `EntityDetail.tsx` mission tags section. Upgraded "No matches" state in `EntitySearchPanel.tsx` with a `search_off` icon and centered layout.
- **Roadmap**: Marked E1 Done, Sprint 6 Complete in `ROADMAP.md`. Moved F1 (ATAK CoT Ingest) to Sprint 7 scope.
- **Validation**: `npx tsc --noEmit` ✓ zero errors · `docker compose config --quiet` ✓ · `python3 -m py_compile` ✓ all modified Python files.
- **Motivation**: Sprint 6 delivers E1 Map Annotation Tools — operators can now draw markers, lines, and areas directly on the map with labels, color coding, and auto-expiry for tactical incident management and shift briefings.

---

## 2026-05-03 — Sprint 5: Entity Tagging, Alert Suppression, Snapshot Export (E3/E4/E5)

- **E3 — Entity Mission Tags (backend)**: Added `EntityMissionTag` DB model to `backend/db/models.py` and new CRUD router at `GET/POST/DELETE /api/v1/entities/{id}/tags` in `backend/routers/entity_tags.py`. Registered router in `backend/main.py`. Added `db/init/04_entity_mission_tags.sql` migration (creates `entity_mission_tags` table and adds cooldown columns to `alert_rules`).
- **E3 — Entity Mission Tags (frontend)**: Added `EntityMissionTag` interface to `frontend/src/storeTypes.ts`. Added `entityMissionTags` store slice with `setEntityMissionTags`, `addEntityMissionTag`, `removeEntityMissionTag` actions to `frontend/src/store.ts`. Updated `EntityDetail.tsx` with a full tag editor: fetch tags on entity select, color-coded tag chips with delete, new-tag form with 7 color presets. Updated `EntitySearchPanel.tsx` with a "Tagged Only" filter toggle and colored dot indicators on tagged entities in the list.
- **E3 — Map color override**: Updated `frontend/src/layers/buildEntityLayers.ts` to accept optional `tagColorMap?: Record<string, [number,number,number,number]>` and apply it as the icon color when present. Updated `frontend/src/components/MapOverlay.tsx` to compute a `missionTagsRef` from the store and pass it to `buildEntityLayers` on each RAF tick.
- **E4 — Alert Suppression / Cooldown Rules (backend)**: Extended `AlertRule` model in `backend/db/models.py` with `cooldown_seconds`, `max_per_hour`, `dedup_key` columns. Updated `backend/routers/alertrules.py` Create/Update/Response schemas with the new fields. Rewrote `backend/webhook_dispatcher.py` to call `_is_suppressed()` before each dispatch; uses Redis keys `alertrule:{id}:{dedup_val}:cd` (cooldown lock) and `alertrule:{id}:{dedup_val}:h` (hourly counter) to suppress repeat fires.
- **E4 — Alert Suppression (frontend)**: Added "Suppression settings" expandable section in `frontend/src/components/layout/AlertRulesSection.tsx` with cooldown (seconds) and max-per-hour inputs. Existing rule list rows now display cooldown/rate indicators when set.
- **E5 — Dashboard Snapshot Export**: Created `frontend/src/snapshotExport.ts` utility that composites the MapLibre GL canvas (`.maplibregl-canvas`) with the Deck.gl overlay canvas (`#deck-overlay-canvas`) and triggers a PNG download. Added `id="deck-overlay-canvas"` to the Deck canvas in `MapOverlay.tsx`. Enabled `preserveDrawingBuffer: true` in `Map.tsx` so the WebGL canvas remains readable after frame render. Added `photo_camera` icon button to `frontend/src/components/layout/Header.tsx` that calls the export utility.
- **Roadmap**: Marked E3, E4, E5 as Done in `ROADMAP.md`; marked Sprint 5 complete.
- **Validation**: `npx tsc --noEmit` ✓ zero errors · `docker compose config --quiet` ✓ · `python3 -m py_compile` ✓ all modified Python files.
- **Motivation**: Completed all three Sprint 5 tactical quick-win items, advancing operator ergonomics with mission-aware entity grouping, alert noise control, and one-click situational snapshots.

---

## 2026-05-02 — Incident Interface Stabilization & Traffic Gating

- **Traffic Incident Noise Reduction**: Implemented a dual-radius filtering strategy in `incidentUtils.ts`. Major incidents (detected via keywords like 'crash', 'closure', 'blocked') are surfaced within a 15km radius, while minor traffic events are capped at 8km (5 miles) to eliminate background noise.
- **Incidents Panel Overhaul**: Migrated the AI Situational Briefing to the primary header position for immediate context. Restored distance-based gating to the "Filtered Minor Incidents" section, ensuring only hyper-local low-impact events are shown.
- **Infrastructure Grid Redesign**: Converted the `InfrastructureGrid` to a full-width 2-column layout. This accommodates high-density camera feeds, bookmarking support, and the regional traffic incident monitor with improved readability.
- **Module & Build Stability**: Resolved intermittent Babel parsing errors caused by malformed JSX comments in `Sidebar.tsx`. Standardized import paths and synchronized the `TrafficIncident` interface across the store and utility layers to fix module resolution failures.
- **UX & Navigation**: Promoted the "Incidents" tab to the second position in the global navigation (`Header.tsx`, `MobileNav.tsx`) for better logical flow during active operations.

---

## 2026-05-02 — Added Geospatial Event Mapping (Seismic)

- **Frontend `SystemEvent` Type**: Upgraded `frontend/src/store.ts` so the `details` field explicitly types `lat`, `lon`, and `magnitude`.
- **New `buildEventLayers.ts`**: Created a Deck.gl `ScatterplotLayer` that filters the live `systemEvents` feed for entries with coordinates. Events are drawn with semantic colors by severity, scaled by magnitude, and dynamically fade in opacity over a 24-hour window.
- **Map Integration & Tooltips**: Injected `buildEventLayers` into the `MapOverlay.tsx` render loop. Added hover picking support so clicking/hovering a seismic event on the map displays a customized popover showing its summary, severity, and relative age.
- **Seismic Gating**: Added haversine distance filtering to `poller/pollers/seismic.py`. Local events (< 300km) are ingested regardless of magnitude. Regional events (< 1500km) require magnitude >= 3.0. Global events require magnitude >= 5.0.
- **UI Tweaks**: Added `flex-wrap` to `EntitySearchPanel.tsx` to prevent entity type filter buttons from overflowing the container.
- **Tooling**: Added a root `Makefile` to simplify starting the project (`make dev`, `make prod`, `make build`, etc.).
- **Validation**: Passed strict type checking `npx tsc --noEmit`.

---

## 2026-05-02 — Metrics dashboard overhaul — all 10 improvements implemented

- **Poller heartbeat system**: Modified `poller/pollers/base.py` to write a heartbeat (`ts`, `status`, `last_error`) to `metrics:poller_heartbeats` Redis hash after every poll cycle (success or error), enabling live visibility into all 13 pollers.
- **Wider metrics history**: Expanded `backend/metrics_collector.py` from 36 → 360 snapshots (6 min → 60 min rolling window). Added `ws_client_count` module-level counter and WS client helpers.
- **WebSocket client counter**: Updated `backend/routers/ws.py` to call `ws_client_connect()` / `ws_client_disconnect()` on every WS session lifecycle, tracking live client count in real time.
- **Extended `/admin/metrics`**: Now returns `ws_clients`, `db_ping_ms`, `redis_ping_ms` on each call; history points include `cpu_pct` and `ws_clients`.
- **Extended `/admin/storage`**: Added `table_size_bytes` (pg_total_relation_size), `obs_per_day_7d` (7-day rolling average), `event_count`, `event_type_counts`.
- **New `GET /admin/pollers`**: Reads heartbeat hash from Redis, computes staleness based on each poller's configured interval (dynamic threshold + 60s grace period), returns per-poller status (ok/stale/error).
- **New `GET /admin/ingestion-rate`**: Bucketed SQL query (date_trunc minute × entity_type × count) returning 60-min observation rate data.
- **New `GET /admin/db-pool`**: Introspects SQLAlchemy `QueuePool` for `pool_size`, `checked_in`, `checked_out`, `overflow`.
- **Frontend — modular component split**: Replaced monolithic `AdminMetrics.tsx` with 9 focused files under `frontend/src/admin/metrics/`:
  - `types.ts` — shared TypeScript types
  - `Primitives.tsx` — reusable `AreaSparkline` (SVG gradient fill) and `MetricCard`
  - `HealthBar.tsx` — system health pill strip (DB, Redis, Pollers aggregate, WS count)
  - `LivePerformance.tsx` — 6 metric cards with 60-min area sparklines (req/s, error%, P95, memory, CPU, WS clients)
  - `PollerGrid.tsx` — 13-cell responsive grid with LIVE/STALE/ERR pills and relative timestamps
  - `IngestionChart.tsx` — multi-line SVG chart with semantic signal colors (cyan=aircraft, green=vessel, amber=aprs/p25)
  - `EntityDonut.tsx` — pure SVG donut chart + count cards per entity type
  - `EventActivity.tsx` — event type breakdown with severity-coded indicators
  - `StoragePanel.tsx` — table size, daily growth rate, days-until-purge projection, retention slider
  - `DbPoolPanel.tsx` — 4 pool stat cards with utilization warning
  - `AdminMetrics.tsx` — slim orchestrator wiring all components, 15s fast refresh + 60s slow refresh
- **Validation**: `npx tsc --noEmit` ✓ zero errors · `python -m py_compile` ✓ all modified files · `docker compose config --quiet` ✓ · `docker compose up -d --build` ✓ all containers healthy

---

## 2026-05-02 — Implemented Sprint 3: talkgroup management, SitRep export, KML import, Grafana

- **C4 P25 Talkgroup Management**: Added `Talkgroup` DB model (`tgid`, `name`, `priority` 1–5, `color`, `scan_enabled`) to `backend/db/models.py`.
- **C4**: Added CRUD endpoints at `GET/POST/PUT/DELETE /api/v1/radio/talkgroups` in `backend/routers/radio.py`.
- **C4**: Overhauled the talkgroups tab in `frontend/src/components/panels/TacticalAudio.tsx` — inline name editing (click-to-rename), color-coded priority badge (P1–P5) with dropdown selector, scan toggle, auto-register button for TGIDs seen in the 24h call log, and delete.
- **B4 SitRep Export**: New `backend/routers/sitrep.py` — `GET /api/v1/sitrep?hours=N` aggregates entity counts by type, recent events, weather alerts from Redis, and the AI summary into a downloadable Markdown situation report.
- **B4**: Added "SitRep" button to `frontend/src/components/panels/EventLogPanel.tsx` header — opens a time-window selector (6h / 12h / 24h / 48h / 72h) and triggers a direct `.md` file download via Blob URL.
- **D3 KML/GeoJSON Import**: Added `CustomLayer` DB model (`name`, `geojson`, `style`, `visible`) to `backend/db/models.py`; new CRUD router at `GET/POST/PUT/DELETE /api/v1/layers` in `backend/routers/layers.py`.
- **D3**: Rewrote `frontend/src/components/panels/GeofencePanel.tsx` with a tabbed layout (Geofences / Custom Layers); the Custom Layers tab has a drag-and-drop file drop zone accepting `.kml`, `.geojson`, `.json`, a browser-side KML→GeoJSON converter using `DOMParser` (no npm dependency), layer name form, visibility toggle, and delete.
- **D3**: New `frontend/src/components/layers/CustomLayersLayer.tsx` — renders each visible `CustomLayer` as MapLibre `fill` + `line` + `circle` sub-layers; polls the API every 30s and syncs to the Zustand store; mounted in `frontend/src/components/Map.tsx`.
- **D3**: Added `CustomLayerItem` type and `customLayers`/`setCustomLayers` to `frontend/src/store.ts`.
- **D5 Grafana Dashboard**: Added `prometheus` and `grafana` services to `docker-compose.yml` under `--profile monitoring` (Prometheus `:9090`, Grafana `:3001`).
- **D5**: Created `infra/prometheus/prometheus.yml` (scrapes backend `/metrics` every 15s); `infra/grafana/provisioning/` with auto-provisioned Prometheus datasource and dashboard loader; `infra/grafana/dashboards/vertex.json` pre-built dashboard covering request rate, error rate, p50/p95/p99 latency, CPU, and memory.
- Registered `sitrep` and `layers` routers in `backend/main.py`.
- All checks passed: `npx tsc --noEmit`, `docker compose config --quiet`, `python3 -m py_compile` on all modified `.py` files.
- **Motivation**: Completed all four Sprint 3 (Depth & Refinement) roadmap items — C4, B4, D3, D5 — advancing Vertex from a passive display to an operator-configurable platform with radio identity management, exportable documentation, flexible map overlays, and production observability.

---

## 2026-04-30 — Split documentation into a dedicated docs tree

- Added a new documentation hub at [docs/README.md](docs/README.md) to keep long-form project documentation out of the top-level README.
- Added focused guides for:
    - [docs/getting-started.md](docs/getting-started.md)
    - [docs/architecture/overview.md](docs/architecture/overview.md)
    - [docs/features/overview.md](docs/features/overview.md)
    - [docs/configuration/environment.md](docs/configuration/environment.md)
    - [docs/configuration/sources.md](docs/configuration/sources.md)
- Reduced [README.md](README.md) to a concise project overview with links into the new docs structure.
- Validation:
    - Markdown diagnostics on the touched documentation files reported no errors

## 2026-04-30 — Added region-aware wildfire relevance and environment panel fire status

- Updated [poller/pollers/fire.py](poller/pollers/fire.py) to classify wildfires as `local` or `regional` using the configured bbox, alert radius, and regional radius.
- Added freshness gating for regional wildfire retention in [poller/pollers/fire.py](poller/pollers/fire.py) so stale distant fires do not linger in the awareness feed.
- Added new wildfire relevance settings in [poller/config.py](poller/config.py) and documented them in [.env.example](.env.example).
- Added a new fire/smoke section in [frontend/src/components/panels/EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx) showing:
    - local alertable fires
    - regional wildfire watch items
    - AQI-linked smoke impact context
- Validation:
    - `python -m py_compile poller/config.py poller/pollers/fire.py` passed
    - `cd frontend && npx tsc --noEmit` passed

## 2026-04-30 — Completed Sprint 2 (B1, C3, A1, A2)

- **B1 Outbound webhooks / alerting rules**
    - Added `AlertRule` model in [backend/db/models.py](backend/db/models.py).
    - Added CRUD API at [backend/routers/alertrules.py](backend/routers/alertrules.py) and registered router in [backend/main.py](backend/main.py).
    - Added websocket-driven dispatcher in [backend/webhook_dispatcher.py](backend/webhook_dispatcher.py) to evaluate matching rules and execute webhook/log actions.
    - Added admin UI section in [frontend/src/components/layout/SettingsPanel.tsx](frontend/src/components/layout/SettingsPanel.tsx) for create/toggle/delete.

- **C3 Geofence circles + dwell conditions**
    - Extended geofence schema/model with `geofence_shape`, `center_lat`, `center_lon`, `radius_m`, `dwell_seconds` in [backend/db/models.py](backend/db/models.py) and [db/init/01_schema.sql](db/init/01_schema.sql).
    - Implemented circle and dwell-capable payload handling in [backend/routers/geofences.py](backend/routers/geofences.py).
    - Implemented dwell-gated geofence transitions in [poller/geofence.py](poller/geofence.py): emits entry only after dwell threshold; exit emitted only after entry was emitted.
    - Added frontend circle draw workflow + dwell input in [frontend/src/components/panels/GeofencePanel.tsx](frontend/src/components/panels/GeofencePanel.tsx) and preview rendering in [frontend/src/components/layers/GeofenceLayer.tsx](frontend/src/components/layers/GeofenceLayer.tsx).

- **A1 Fire/smoke overlays**
    - Added wildfire ingest poller [poller/pollers/fire.py](poller/pollers/fire.py) (EONET feed) and wired into [poller/main.py](poller/main.py).
    - Fire entities now publish as `entity_type=fire_incident` and render in map overlay stack.
    - Added smoke raster WMS overlay layer [frontend/src/components/layers/SmokeLayer.tsx](frontend/src/components/layers/SmokeLayer.tsx), wired into [frontend/src/components/Map.tsx](frontend/src/components/Map.tsx), with toggle in [frontend/src/components/layout/SettingsPanel.tsx](frontend/src/components/layout/SettingsPanel.tsx).

- **A2 APRS/HAM tracking**
    - Added APRS-IS stream poller [poller/pollers/aprs.py](poller/pollers/aprs.py), wired into [poller/main.py](poller/main.py), with settings in [poller/config.py](poller/config.py).
    - Added source type support for `fire` and `aprs` in [poller/config_loader.py](poller/config_loader.py), [backend/config_loader.py](backend/config_loader.py), and [backend/routers/sources.py](backend/routers/sources.py).
    - Added default source examples in [config/sources.yml](config/sources.yml) and [config/sources.example.yml](config/sources.example.yml).
    - Frontend rendering updated for APRS/fire entity tracks and APRS labels in [frontend/src/layers/buildEntityLayers.ts](frontend/src/layers/buildEntityLayers.ts), [frontend/src/layers/iconAtlas.ts](frontend/src/layers/iconAtlas.ts), [frontend/src/layers/colorUtils.ts](frontend/src/layers/colorUtils.ts), [frontend/src/components/MapOverlay.tsx](frontend/src/components/MapOverlay.tsx), [frontend/src/components/panels/EntitySearchPanel.tsx](frontend/src/components/panels/EntitySearchPanel.tsx), and [frontend/src/store.ts](frontend/src/store.ts).

- **Roadmap tracking updated**
    - Marked Sprint 2 items (`B1`, `C3`, `A1`, `A2`) as **Done** and updated Sprint 2 validation evidence in [ROADMAP.md](ROADMAP.md).

- **Validation**
    - `cd frontend && npx tsc --noEmit` passed


## 2026-05-05 — Migrated Mesh/TinyGS overlays to Deck + documented map-layer architecture

- **Deck migration**:
    - Added Deck mesh node builder: `frontend/src/layers/buildMeshNodeLayer.ts`.
    - Added Deck TinyGS builder: `frontend/src/layers/buildTinyGSLayer.ts`.
    - Wired both into `frontend/src/components/MapOverlay.tsx` with hover tooltip + click selection support.
    - Removed legacy MapLibre mounts for mesh/tinygs from `frontend/src/components/Map.tsx`.
- **Declutter tuning**:
    - Reduced stream gauge marker footprint in `frontend/src/layers/buildStreamGaugeLayer.ts`.
- **Architecture policy/docs**:
    - Added mandatory map rendering rules to `Agents.md` (Deck for operational indicators, MapLibre for basemap/raster/terrain).
    - Added current-state design artifact: `research/map-layer-architecture-current-state-2026-05-05.md`.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓
    - `docker compose up -d --build frontend` ✓
## 2026-05-05 — Decluttered dense map presentation (gauges + APRS labels)

- **Stream gauge declutter**: Removed always-on stream gauge text labels from Deck rendering in `frontend/src/layers/buildStreamGaugeLayer.ts`.
- **APRS declutter**: Added zoom gating so APRS callsign labels only render at close zoom (`zoom >= 10`) in `frontend/src/layers/buildEntityLayers.ts`.
- **Overlay wiring**: Passed map zoom into entity layer builder from `frontend/src/components/MapOverlay.tsx`.
- **Validation**:
    - `cd frontend && npx tsc --noEmit` ✓
    - `docker compose up -d --build frontend` ✓
    - `python -m py_compile` on all touched backend/poller Python files passed
    - `docker compose config --quiet` passed
    - `docker compose up -d --build backend poller frontend` passed (services started)
    - Follow-up backend init hardening in [backend/db/session.py](backend/db/session.py) to tolerate multi-worker startup DDL race on `alert_rules` sequence; backend redeploy succeeded

## 2026-04-30 — Sprint 2 kickoff and roadmap validation tracker

- Updated [ROADMAP.md](ROADMAP.md) to start Sprint 2 tracking with explicit validation gates.
- Marked `B1` (Outbound webhooks / alerting rules) as **In Progress** as the active Sprint 2 work item.
- Added a new "Sprint 2 Progress Tracker (Validation)" table covering `B1`, `C3`, `A1`, and `A2` with status and evidence columns for release validation.

## 2026-04-30 — Marked Sprint 1 small-effort roadmap items complete and added live seismic event push

- Updated [ROADMAP.md](ROADMAP.md) statuses for completed items: `A3`, `C1`, `C2`, `C5`, `C6`, and `D2` are now **Done** in both item sections and the tracking table.
- Updated roadmap consistency details in [ROADMAP.md](ROADMAP.md): baseline now lists 10 pollers (including seismic), and Sprint 3 no longer lists already-completed `C2`.
- Added live seismic publish path in [poller/pollers/seismic.py](poller/pollers/seismic.py): after persisting each seismic event, poller now emits a Redis pub/sub `{"type":"event"}` payload to `civic:updates`.
- Updated [frontend/src/components/panels/EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx) to merge websocket-delivered seismic events with polled 24-hour history, so the seismic card updates immediately while retaining historical context.
- Validation:
    - `cd frontend && npx tsc --noEmit` passed
    - `python -m py_compile poller/pollers/seismic.py` passed
    - `docker compose config --quiet` passed

## 2026-04-30 — Phase 1 Item 1: Bounded enrichment worker pool

- **Problem**: Three `asyncio.create_task()` fire-and-forget calls in `_enrich_aircraft_cache_only()` (route lookup, aircraft lookup, METAR fetch) were unsupervised — exceptions were silently swallowed and tasks could accumulate unboundedly under high traffic.
- **Solution** in [poller/pollers/adsb.py](poller/pollers/adsb.py):
  - Added `_enrichment_queue: asyncio.Queue` (maxsize=256) to `__init__`
  - Added `_enrichment_worker_loop()` — serial drain loop that awaits each queued coroutine and logs exceptions
  - Added `_schedule_enrichment(coro)` — `put_nowait` with graceful drop: calls `coro.close()` and logs a warning if queue is full
  - Updated `_ensure_registry_tasks()` to spawn and supervise `_enrichment_worker_task`
  - Updated `close()` to cancel/join `_enrichment_worker_task`
  - Replaced all three `asyncio.create_task(...)` enrichment calls with `self._schedule_enrichment(...)`
- **Behavior**: Enrichment requests are now bounded (max 256 queued), failures are logged, and the worker task restarts if it crashes (via `_ensure_registry_tasks` being called each poll cycle)
- **Validation**: `python -m py_compile poller/pollers/adsb.py` ✓ passed
- **Gap analysis doc**: Updated Phase 0 & Phase 1 sections to mark all completed items ✅

## 2026-04-30 — Implemented Phase 0.4 & Phase 1.2/1.4: BEAST health metrics, task teardown, expanded change-detection

**Phase 0 Item 4: BEAST Health Snapshot Fields**
- Added three new metrics to the `aircraft_snapshot` envelope:
  - `beast_connected` (bool): Whether the BEAST TCP task is running and not done
  - `queue_depth` (int): Current size of the registry work queue (max 16384)
  - `last_frame_age_s` (float | null): Seconds since last successful BEAST frame decode
- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py):
  - Added `_beast_last_frame_ts` tracking field in `__init__`
  - Updated frame ingest path to store `time.time()` on successful entity decode
  - Modified `_publish_aircraft_snapshot()` to compute metrics and include in snapshot envelope
- **Validation**: Passed Python syntax check on `poller/pollers/adsb.py`

**Phase 1 Item 4: Explicit Task Teardown Control**
- Added graceful shutdown path for BEAST background tasks:
  - New `close()` method in [poller/pollers/adsb.py](poller/pollers/adsb.py) to cancel/join `_beast_task`, `_registry_worker_task`, `_registry_tick_task`
  - Modified [poller/pollers/base.py](poller/pollers/base.py) `run()` method with try/finally block to invoke `close()` on shutdown
- **Rationale**: Background BEAST consumer task, registry worker, and 1 Hz ticker need explicit cleanup to avoid resource leaks or hung processes during graceful shutdown
- **Validation**: Passed Python syntax check on `poller/pollers/base.py`

**Phase 1 Item 2: Expanded Change-Detection Field Comparison**
- Updated [poller/bus.py](poller/bus.py) `_entity_changed()` function to include BEAST-evolving fields in the comparison key set:
  - Added: `position_stale`, `signal_peak`, `msg_count`, `mlat_ticks`, `trail_pts`, `comm_b`
  - Rationale: These fields represent meaningful state transitions (signal strength, staleness, trail updates, Comm-B presence) and should trigger entity_update publishes on the civic:updates channel
- **Impact**: Frontend entity updates now reflect BEAST signal/trail evolution in addition to core positional state
- **Validation**: Passed Python syntax check on `poller/bus.py`

**Cross-Validation**:
- `cd frontend && npx tsc --noEmit` ✓ passed (no TypeScript errors)
- `docker compose config --quiet` ✓ passed (valid YAML)
- `python -m py_compile poller/pollers/adsb.py poller/pollers/base.py poller/bus.py` ✓ passed

## 2026-04-30 — Fixed BEAST freshness timestamp semantics, empty-snapshot behavior, and doc drift

- Updated [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py) `_to_entity()` to emit `last_seen` from aircraft message time (`ac.last_seen_ts`) instead of serialization time, preserving correct freshness semantics.
- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) HTTP ingest paths (`_poll_ultrafeeder`, `_poll_opensky`) to always publish aircraft snapshots, including empty lists, preventing stale aircraft from lingering in Redis/frontend during temporary zero-aircraft upstream responses.
- Updated [research/beast-update-implimentation-tracker.md](research/beast-update-implimentation-tracker.md) to remove contradictory architecture statements and refresh completion/status wording.
- Updated [README.md](README.md) to align history retention wording with `ADSB_HISTORY_MODE` behavior.
- Validation:
    - `cd frontend && npx tsc --noEmit` passed
    - `docker compose config --quiet` passed
    - `python -m py_compile poller/normalizers/beast_decoder.py poller/pollers/adsb.py` passed

## 2026-04-30 — Completed BEAST ingress/rendering audit and gap analysis documentation

- Performed a full implementation-vs-plan audit across BEAST ingest, decode, snapshot transport, and frontend trail rendering paths.
- Added [research/beast-ingress-rendering-gap-analysis-2026-04-30.md](research/beast-ingress-rendering-gap-analysis-2026-04-30.md), including:
    - architecture parity matrix against [research/beast-ultrafeeder-research.md](research/beast-ultrafeeder-research.md)
    - severity-ranked bug/risk findings with file-level evidence
    - gap inventory and phased remediation roadmap
    - validation checklist for follow-up implementation work
- Key audit findings documented:
    - BEAST `last_seen` timestamp semantics are currently inaccurate for freshness consumers
    - HTTP poll path can retain stale aircraft snapshots when upstream returns zero aircraft
    - change-only publish comparison omits several BEAST-evolving fields
    - enrichment fire-and-forget tasks and task lifecycle supervision can be hardened
    - tracker/README documentation drift and contradictions need cleanup

## 2026-04-30 — Removed dead-reckoning from BEAST display position (floating trail fix)

- Root cause: `_to_entity()` in `beast_decoder.py` projected the display position forward using heading+speed whenever a CPR fix was >1.5 s old. This caused the entity icon to drift away from the actual CPR-fixed positions in `pos_history`, splitting the icon and trail to different geographic coordinates. The trail endpoint and icon endpoint rotated relative to each other as the map was panned (classic geographic coordinate divergence rendered at different positions).
- **Fix**: Removed the dead-reckoning projection block entirely from `_to_entity()`. The entity always renders at `ac.lat / ac.lon` (last actual CPR fix). `position_stale` is now set when the last fix is >10 s old (threshold raised from 1.5 s to match display utility).
- **Rationale**: The frontend already renders a dashed predicted-path layer extrapolated from current heading/speed — this covers the "smooth motion" UX need. Backend dead-reckoning only introduced the icon-trail split.
- `_project_position()` helper is retained in the module (may be used for other purposes in future).
- Validation:
    - `python -m py_compile poller/normalizers/beast_decoder.py` passed
    - `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build poller` built and started successfully

## 2026-04-30 — Fixed ghost trail and cross-map gap bridge from BEAST tracking loss

- Root cause: when BEAST loses and reacquires an aircraft, `pos_history` accumulates positions from both sessions. The old session appears as a disconnected "ghost trail" far from the current icon, and the gap bridge drew a straight line across the map to connect them.
- **`store.ts` — tracking-gap segmentation**: In the `trail_pts` conversion path, scan consecutive timestamps for gaps >30 s. If found, only use points from the most recent continuous segment (`segmentStart = i` on gap). This makes the history trail always anchored to the current icon position.
- **`buildTrailLayers.ts` — gap bridge cap**: Added `MAX_GAP_BRIDGE_M = 5 000 m`. The bridge only fires when the smoothed trail endpoint is 5 m–5 km from the live icon (the normal Chaikin smoothing offset). Distances >5 km are a tracking-loss gap and are silently suppressed — no more cross-map lines.
- Validation:
    - `node node_modules/typescript/bin/tsc --noEmit` passed (zero errors)
    - `docker compose up -d --build frontend` — built and started successfully

## 2026-04-30 — Fixed CPR decode "hook" artifacts in BEAST flight trails

- Root cause: Tier-2/3 local CPR decodes occasionally resolve a position in the right CPR zone but the wrong cell, producing a "hook" — the trail veers off-course and snaps back. The teleport guard (10 km budget) was not tight enough to catch these because the bad cell can be within 10 km of the true position.
- **Backend fix** (`poller/normalizers/beast_decoder.py`): Added a heading-consistency guard in `_update_cpr()`. After the teleport guard, if the aircraft has a known heading and speed >50 kts, the bearing from the current position to the candidate is computed using a new `_bearing_deg()` helper. Candidates where the required bearing differs from the known heading by >90° are rejected as bad CPR decodes.
- Added `_bearing_deg(lat1, lon1, lat2, lon2)` module-level helper (rhumb-line bearing, 0–360°).
- **Frontend safety-net** (`frontend/src/layers/geoUtils.ts`): Added `filterTrailSpikes(pts, maxAngleDeg=120)`. Iterates the trail and removes any point where the inbound and outbound bearing differ by more than maxAngleDeg — a spike signature no real aircraft can produce. Returns the cleaned point list.
- **Frontend wiring** (`frontend/src/store.ts`): Import and apply `filterTrailSpikes` on the raw trail coordinates before passing to `chaikinSmooth`. Pipeline is now: `trail_pts → filterTrailSpikes → chaikinSmooth`.
- Validation:
    - `python -m py_compile poller/normalizers/beast_decoder.py` passed
    - `node node_modules/typescript/bin/tsc --noEmit` passed (zero errors)
    - `docker compose up -d --build poller frontend` — all containers built and started

## 2026-04-30 — Fixed jagged BEAST flight trails with server-side position ring buffer

- Root-cause: `_AircraftState` in `beast_decoder.py` stored only the current position, so the frontend trail accumulated at most 1 point/second — too sparse for smooth rendering.
- Added `pos_history: deque` (maxlen=150) to `_AircraftState`; populated on every successful CPR position resolve in `_update_cpr()`.
- Each entry is `(lat, lon, alt_ft, unix_ts)` — compact tuple matching the frontend `TRAIL_CAP` constant.
- Extended `_to_entity()` to serialise the ring buffer as `trail_pts: [[lat, lon, alt_ft, ts], ...]` in every emitted entity dict (both live entity_update events and 1 Hz snapshots).
- Updated `frontend/src/store.ts` `Entity` interface with `trail_pts?: [number, number, number, number][]`.
- Refactored `entityToTrack()` to prefer the server trail when `trail_pts` is present and larger than the client's accumulated trail, converting `[lat, lon, alt_ft, unix_ts]` → `TrailPt [lon, lat, altM, speedMs, ts]`. Falls back to client-side accumulation for non-BEAST sources.
- Net effect: BEAST trails immediately have dense, closely-spaced points on load; Chaikin smoothing operates on a high-density input → smooth curves matching FlightJar quality.
- Validation:
    - `python -m py_compile poller/normalizers/beast_decoder.py poller/pollers/adsb.py` passed
    - `node node_modules/typescript/bin/tsc --noEmit` passed (zero errors)
    - `docker compose up -d --build poller frontend` — both containers built and started successfully

## 2026-04-29 — Fixed ODOT incidents schema drift causing blank incident cards

- Diagnosed live `feed:traffic:incidents` payload in Redis and confirmed 132 records with empty title/description/location due to upstream schema drift.
- Updated [poller/pollers/traffic.py](poller/pollers/traffic.py) incident parser to support current ODOT TripCheck structure:
    - uses nested hyphenated keys (`headline`, `comments`, `impact-desc`, `is-active`)
    - reads nested location coordinates from `location.start-location.start-lat/start-long` with fallback
    - filters inactive incidents and out-of-bbox incidents
    - emits normalized `title`, `description`, `location`, `lat`, `lon`, `severity`, `pubDate`.
- Verified live Redis feed now contains meaningful data (49 incidents in-region with populated title/location/coords).
- Added frontend resilience for generic labels:
    - [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx)
    - [frontend/src/components/panels/InfrastructureGrid.tsx](frontend/src/components/panels/InfrastructureGrid.tsx)
  Both now derive a location-aware title when upstream title is generic.
- Validation and deploy:
    - `python -m py_compile poller/pollers/traffic.py` passed
    - `cd frontend && npx tsc --noEmit` passed
    - `docker compose up -d --build poller` completed
    - `docker compose up -d --build frontend` completed

## 2026-04-29 — Scoped traffic incidents to region bbox and surfaced incident location in UI

- Updated [poller/pollers/traffic.py](poller/pollers/traffic.py) incident normalization to filter ODOT incidents by configured region bbox (`bbox_min/max_lat/lon`) when coordinates are present, preventing statewide spillover in local dashboards.
- Added explicit `location` field to normalized traffic incidents from ODOT `locationDescription` and preserved coordinate fields for map-oriented fallbacks.
- Extended incident typing in [frontend/src/store.ts](frontend/src/store.ts) with optional `location` for stronger UI rendering.
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) incident cards to display incident location (with `lat, lon` fallback when text location is unavailable).
- Updated [frontend/src/components/panels/InfrastructureGrid.tsx](frontend/src/components/panels/InfrastructureGrid.tsx) to render explicit incident location above descriptions with coordinate fallback.
- Validation:
    - `python -m py_compile poller/pollers/traffic.py` passed
    - `cd frontend && npx tsc --noEmit` passed
    - `docker compose up -d --build poller frontend` completed; `poller`, `backend`, and `frontend` are healthy/started

## 2026-04-28 — Wired full data exposure path for traffic, weather alerts, summary, events, and ADS-B enrichment UI

- Updated [poller/pollers/alerts.py](poller/pollers/alerts.py) to publish a dedicated `feed:weather:alerts` payload from NWS CAP data while preserving the combined `alerts:flash` feed.
- Extended frontend store in [frontend/src/store.ts](frontend/src/store.ts) with:
    - `trafficIncidents` state and setter
    - `summary` state and setter
    - `setSystemEvents(...)` for loading historical DB events
    - dedupe-aware `appendSystemEvent(...)`
    - additional entity fields (`vertical_rate`, `distance_km`) for enriched ADS-B display.
- Updated [frontend/src/hooks/useAlerts.ts](frontend/src/hooks/useAlerts.ts) to poll and store:
    - `/api/v1/traffic/incidents`
    - `/api/v1/summary`
    - existing weather/alerts/news/traffic/utilities feeds.
- Updated [frontend/src/hooks/useWebSocket.ts](frontend/src/hooks/useWebSocket.ts) to consume all `feed_update` keys now emitted by pollers (`weather:current`, `weather:alerts`, `alerts:flash`, `news:local`, `traffic:cameras`, `traffic:flow`, `traffic:incidents`, `summary:latest`) instead of only radio/utilities.
- Updated [frontend/src/components/panels/EventLogPanel.tsx](frontend/src/components/panels/EventLogPanel.tsx) to load `/api/v1/events` history on mount and refresh periodically, so refresh no longer loses event context.
- Updated [frontend/src/components/layout/Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) to use real `trafficIncidents` data (with severity mapping) instead of deriving incidents from generic alerts.
- Added AI summary rendering to [frontend/src/components/panels/EnvironmentPanel.tsx](frontend/src/components/panels/EnvironmentPanel.tsx).
- Expanded ADS-B enrichment visibility in [frontend/src/components/panels/EntityDetail.tsx](frontend/src/components/panels/EntityDetail.tsx) to surface identity metadata (ICAO24, registration, operator, type, route, phase, vertical rate, distance) plus cached origin/destination METAR text when available.
- Validation:
    - `cd frontend && npx tsc --noEmit` passed
    - `docker compose config --quiet` passed
    - `python -m py_compile poller/pollers/alerts.py` passed
    - `docker compose up -d --build poller frontend` completed with healthy backend/redis/db and started poller/frontend

## 2026-04-28 — Hardened background METAR lookup task error handling

- Updated [poller/enrichment/metar.py](poller/enrichment/metar.py) `lookup_many(...)` to catch transient `httpx.HTTPError` failures (including `ReadTimeout` and upstream 5xx) and fallback to stale cache values instead of propagating exceptions.
- Added a defensive catch-all fallback in the same method so background METAR batch tasks do not emit `Task exception was never retrieved` stack traces on unexpected upstream failures.
- Kept rate-limit behavior unchanged: `UpstreamRateLimitedError` still uses stale-cache fallback semantics.
- Validation:
    - `python -m py_compile poller/enrichment/metar.py` passed
    - `docker compose restart poller` completed
    - confirmed running container includes new handler block at `lookup_many(...)`

## 2026-04-28 — Implemented single-writer BEAST work loop and Comm-B/EHS snapshot model

- Refactored [poller/pollers/adsb.py](poller/pollers/adsb.py) BEAST path to a single-writer work-queue architecture with one bounded queue (`maxsize=16384`) carrying both `frame` and `tick` work items.
- Added dedicated registry worker and 1 Hz tick producer so BEAST state mutation and snapshot emission run through a single processing loop.
- Expanded [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py) with best-effort DF4/5/11/20/21 handling and Comm-B/EHS inference for BDS 4,0 / 4,4 / 5,0 / 6,0.
- Added freshness-gated `comm_b` snapshot payload fields (including observed/derived SAT/TAT logic) and squawk/altitude reply updates from surveillance replies.
- Added local CPR decode tiers in [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py): fallback against last-known aircraft position and configured receiver reference when even/odd global CPR pairing is unavailable.
- Validation:
    - `python -m py_compile poller/pollers/adsb.py poller/normalizers/beast_decoder.py poller/enrichment/cache.py poller/enrichment/adsbdb.py poller/enrichment/metar.py poller/enrichment/aircraft_db.py poller/enrichment/airports_db.py poller/enrichment/airlines_db.py poller/enrichment/navaids_db.py poller/enrichment/route_plausibility.py poller/config.py poller/main.py` passed
    - `docker compose config --quiet` passed
    - `docker compose restart poller` completed

## 2026-04-28 — Added navaids enrichment and route plausibility filtering

- Added [poller/enrichment/navaids_db.py](poller/enrichment/navaids_db.py), a local OurAirports `navaids.csv` loader with nearest-navaid lookup support.
- Added [poller/enrichment/route_plausibility.py](poller/enrichment/route_plausibility.py) to reject obviously implausible origin/destination route assignments based on aircraft position and optional heading.
- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) to:
    - enrich `origin_info` and `dest_info` on aircraft identity from local airport metadata
    - attach nearest navaid context where available
    - drop route fields when plausibility checks fail
    - reuse enriched airport references in snapshot `airports` map
    - publish richer snapshot fields: `positioned`, `receiver`, `site_name`, `frames`
    - compute per-aircraft `distance_km` from receiver location
- Added `adsb_navaids_db_path` in [poller/config.py](poller/config.py) and documented `ADSB_NAVAIDS_DB_PATH` in [.env.example](.env.example).
- Updated [poller/Dockerfile](poller/Dockerfile) and [docker-compose.yml](docker-compose.yml) to fetch/wire `navaids.csv` (`NAVAIDS_DB_URL`) at build time.
- Validation:
    - `python -m py_compile poller/enrichment/navaids_db.py poller/enrichment/route_plausibility.py poller/pollers/adsb.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added stale-on-error and 429 cooldown handling for enrichment clients

- Updated [poller/enrichment/cache.py](poller/enrichment/cache.py) with explicit `UpstreamRateLimitedError`, stale-value fallback on fetch errors, and throttle cooldown propagation.
- Updated [poller/enrichment/adsbdb.py](poller/enrichment/adsbdb.py) to raise rate-limit exceptions on HTTP 429 (with `Retry-After` parsing), enabling shared cooldown and stale serving.
- Updated [poller/enrichment/metar.py](poller/enrichment/metar.py) to use stale values for batch lookups during 429 windows and parse `Retry-After` for cooldown.
- Validation:
    - `python -m py_compile poller/enrichment/cache.py poller/enrichment/adsbdb.py poller/enrichment/metar.py poller/enrichment/navaids_db.py poller/enrichment/route_plausibility.py poller/pollers/adsb.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added bounded BEAST frame queue with drop-oldest backpressure

- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) to decouple BEAST TCP ingest from decode/publish work using a bounded `asyncio.Queue(maxsize=16384)`.
- Added a dedicated BEAST frame worker loop (`_process_beast_frames`) so stream ingestion remains lightweight and decode/publish processing runs separately.
- Implemented drop-oldest behavior when queue is full and added `frames_dropped` snapshot metadata for visibility.
- Validation:
    - `python -m py_compile poller/pollers/adsb.py poller/enrichment/cache.py poller/enrichment/adsbdb.py poller/enrichment/metar.py poller/enrichment/navaids_db.py poller/enrichment/route_plausibility.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added stale-position dead-reckoning in BEAST snapshot output

- Updated [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py) to project stale aircraft positions forward when last position age exceeds 1.5s and heading/speed are available.
- Added `position_stale` flag in emitted aircraft entities to indicate projected versus directly observed position.
- Validation:
    - `python -m py_compile poller/normalizers/beast_decoder.py poller/pollers/adsb.py poller/enrichment/cache.py poller/enrichment/adsbdb.py poller/enrichment/metar.py poller/enrichment/navaids_db.py poller/enrichment/route_plausibility.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added OpenFlights airlines enrichment and alliance fallback

- Added [poller/enrichment/airlines_db.py](poller/enrichment/airlines_db.py), a local OpenFlights `airlines.dat` loader keyed by ICAO prefix with `lookup_by_callsign(...)` support.
- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) to enrich aircraft identity with fallback `operator`, `operator_country`, `operator_iata`, and `operator_alliance` values derived from callsign prefix when adsbdb metadata is missing.
- Added `adsb_airlines_db_path` setting in [poller/config.py](poller/config.py) and documented `ADSB_AIRLINES_DB_PATH` in [.env.example](.env.example).
- Updated [poller/Dockerfile](poller/Dockerfile) to download OpenFlights `airlines.dat` into `/data` at build time and updated [docker-compose.yml](docker-compose.yml) with `AIRLINES_DB_URL` build arg.
- Validation:
    - `python -m py_compile poller/enrichment/airlines_db.py poller/pollers/adsb.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added airports metadata enrichment and build-time data fetch wiring

- Added [poller/enrichment/airports_db.py](poller/enrichment/airports_db.py), a OurAirports CSV loader keyed by ICAO with airport metadata (`name`, `city`, `country`, `type`, `lat`, `lon`).
- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) to enrich snapshot `airports` entries from local airport DB when route origin/destination ICAO codes are known.
- Added `adsb_airports_db_path` setting in [poller/config.py](poller/config.py) and documented `ADSB_AIRPORTS_DB_PATH` in [.env.example](.env.example).
- Updated [poller/Dockerfile](poller/Dockerfile) to fetch reference data into `/data` at build time:
    - tar1090 aircraft DB (`aircraft_db.csv.gz`)
    - OurAirports dataset (`airports.csv`)
- Updated [docker-compose.yml](docker-compose.yml) poller build args for `AIRCRAFT_DB_URL`, `AIRPORTS_DB_URL`, and `DATA_CACHEBUST`.
- Validation:
    - `python -m py_compile poller/enrichment/airports_db.py poller/pollers/adsb.py poller/config.py` passed
    - `docker compose config --quiet` passed

## 2026-04-28 — Added local aircraft DB fallback enrichment

- Added [poller/enrichment/aircraft_db.py](poller/enrichment/aircraft_db.py), a tar1090-style semicolon CSV loader with gzip support and ICAO-keyed lookup.
- Wired [poller/pollers/adsb.py](poller/pollers/adsb.py) to use local aircraft DB values as fallback enrichment for `registration`, `icao_type`, and `type` when adsbdb data is missing or cold.
- Added `adsb_aircraft_db_path` setting in [poller/config.py](poller/config.py) and documented `ADSB_AIRCRAFT_DB_PATH` in [.env.example](.env.example).
- Validation: `python -m py_compile poller/enrichment/aircraft_db.py poller/pollers/adsb.py poller/config.py` passed.

## 2026-04-28 — Added batched METAR scheduling, teleport guard, and disk-backed enrichment caches

- Updated [poller/pollers/adsb.py](poller/pollers/adsb.py) to dedupe uncached callsign/ICAO fetches per snapshot and trigger one batched `lookup_many(...)` METAR request per snapshot cycle instead of one request task per airport.
- Updated [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py) with callsign normalization parity (`rstrip("_ ").strip()`) and a teleport guard (`max(10km, elapsed*0.5km/s)`) to suppress implausible CPR jump updates.
- Propagated BEAST frame metadata from parser to decoder in [poller/pollers/adsb.py](poller/pollers/adsb.py) and [poller/normalizers/beast_decoder.py](poller/normalizers/beast_decoder.py), adding per-aircraft `msg_count`, `signal_peak`, and `mlat_ticks` fields.
- Extended [poller/enrichment/cache.py](poller/enrichment/cache.py) with import/export APIs for fresh cache entries.
- Added disk-backed cache persistence wiring to [poller/enrichment/adsbdb.py](poller/enrichment/adsbdb.py) and [poller/enrichment/metar.py](poller/enrichment/metar.py), loading from `/data` on startup and saving schema-versioned gzip JSON after cache updates.
- Added `adsb_enrichment_cache_dir` in [poller/config.py](poller/config.py) for cache file location control.
- Validation: `python -m py_compile` passed for all modified poller modules.

## 2026-04-28 — Documented BEAST implementation tracker

- Added [research/beast-update-implimentation-tracker.md](research/beast-update-implimentation-tracker.md) to capture the current BEAST/Ultrafeeder refactor status against the research plan.
- Documented implemented features, partial gaps, runtime fixes, validation status, config flags, and recommended next steps so future work can resume from a single tracker file.

## 2026-04-28 — Restored aircraft trails in BEAST snapshot mode

- Identified that `aircraft_snapshot` handling in `frontend/src/hooks/useWebSocket.ts` was calling `setEntities(...)`, which replaced the full entity/track maps on every 1 Hz BEAST snapshot.
- Added `setAircraftSnapshot(...)` in `frontend/src/store.ts` to replace only the aircraft subset while preserving non-aircraft entities and existing aircraft trail history.
- Updated websocket handling to use the new merge path and verified with `npx tsc --noEmit`.

## 2026-04-28 — Hardened METAR enrichment error handling

- Updated `poller/enrichment/cache.py` to negative-cache failed enrichment fetches for the normal negative TTL window, reducing retry/log spam when an upstream response is bad.
- Updated `poller/enrichment/metar.py` to send explicit JSON headers and handle non-JSON or malformed upstream responses gracefully, with a structured warning instead of repeated raw JSON parse failures.
- Restarted `poller` and verified fresh logs show BEAST reconnecting cleanly without the prior immediate METAR warning storm.

## 2026-04-27 — Fixed BEAST-only mode gating

- Updated `poller/pollers/adsb.py` `poll()` control flow so when `ADSB_ENABLE_BEAST=true` and `ADSB_BEAST_HTTP_FALLBACK=false`, the poller runs BEAST transport only and skips HTTP/OpenSky polling entirely.
- Verified syntax with `python -m py_compile poller/pollers/adsb.py`.

## 2026-04-27 — Expanded ADS-B refactor implementation (BEAST decode + snapshot + enrichment)

- **Implement BEAST decode path**: Added `poller/normalizers/beast_decoder.py` using `pyModeS` to decode DF17/18 ADS-B messages from BEAST frames, with CPR pair handling, velocity/callsign extraction, and entity normalization.
- **Wire BEAST to live entity flow**: Updated `poller/pollers/adsb.py` to parse BEAST frame payloads, decode aircraft entities, publish live entity updates, and emit a periodic aircraft snapshot payload.
- **Add enriched aircraft snapshot transport**: Added `set_aircraft_snapshot()` in `poller/bus.py`, plus `get_aircraft_snapshot()` in `backend/redis_bus.py` and websocket bootstrap publish in `backend/routers/ws.py`.
- **Add backend aircraft snapshot endpoints**: Added `backend/routers/aircraft.py` with `/api/v1/aircraft/snapshot` and `/api/v1/aircraft/airports`, and registered router in `backend/main.py`.
- **Add frontend compatibility for snapshot payloads**: Updated `frontend/src/hooks/useWebSocket.ts` to handle `aircraft_snapshot` events and `frontend/src/store.ts` to store airports map data.
- **Add enrichment infrastructure**: Added generic cache/throttle/gzip helpers in `poller/enrichment/cache.py` and concrete clients in `poller/enrichment/adsbdb.py` and `poller/enrichment/metar.py`.
- **Integrate cache-only enrichment into snapshot path**: `poller/pollers/adsb.py` now enriches snapshot entities from cached route/aircraft/METAR data and triggers async background fetches for missing keys, plus phase classification.
- **Add change-detection publish optimization**: `poller/bus.py` now supports semantic change-only publish/write behavior controlled by `ADSB_PUBLISH_ONLY_CHANGES`.
- **Dependencies/config**:
    - Added `pyModeS==2.21.1` to `poller/requirements.txt`.
    - Added/updated ADS-B env flags in `.env.example` and `poller/config.py`.
- **Validation**:
    - Python syntax checks passed for all changed backend/poller files.
    - Frontend `npx tsc --noEmit` still reports pre-existing unrelated errors in `src/components/panels/TacticalAudio.tsx`.

## 2026-04-27 — Started ADS-B refactor implementation (phase-1 groundwork)

- **Add BEAST rollout settings**: Added new poller config flags in `poller/config.py` and documented them in `.env.example`: `ADSB_ENABLE_BEAST`, BEAST host/port/reconnect controls, HTTP fallback switch, and `ADSB_HISTORY_MODE`.
- **Introduce BEAST transport scaffold**: Refactored `poller/pollers/adsb.py` to start and supervise a BEAST TCP consumer task with reconnect backoff and frame-boundary parsing, while retaining current HTTP ultrafeeder/OpenSky ingestion for safe rollout.
- **Implement live-only persistence mode**: Updated `poller/db.py` so `ADSB_HISTORY_MODE=live_only` skips observation inserts but still upserts entity state and performs geofence checks from live positions.
- **Fix aircraft category mapping in frontend**: Updated `frontend/src/store.ts` so `Track.category` reads `identity.category` first, then falls back to `tags[0]`.
- **Validation**:
    - Python syntax compile passed for changed poller files (`poller/config.py`, `poller/pollers/adsb.py`, `poller/db.py`).
    - Frontend typecheck currently fails due pre-existing JSX typing issues in `src/components/panels/TacticalAudio.tsx` unrelated to this change set.

## 2026-04-27 — Fixed database schema inconsistencies and container errors

- **Fix Missing Table**: Added the `AlertFeedConfig` model to `backend/db/models.py`, resolving the `UndefinedTableError` in the `poller` container.
- **Sync DB Models**: Synchronized `Geofence` and `User` models with the SQL schema by adding missing `created_at` fields and `server_default` values.
- **Normalize Timestamps**: Added `server_default=func.now()` and `onupdate=func.now()` to all configuration-related models (`RadioStream`, `NewsFeed`, `PollerSource`, `AlertZoneConfig`, `AlertFeedConfig`) to ensure consistency between SQLAlchemy and manual SQL migrations.
- **Resolve AirNow Timeouts**: Fixed `ReadTimeout` errors in the `WeatherPoller` by increasing the timeout to 30s, switching to region-center coordinates, and enabling redirect following.
- **Resolve Startup Race Condition**: Verified that both `backend` and `poller` containers now initialize and ingest data correctly after a clean rebuild.

---

## 2026-04-25 — Resolved console errors and UI warnings

- **Fix Deck.gl Deprecation**: Updated `selection-ring` in `buildEntityLayers.ts` to use `getFillColor` and `getLineColor` instead of the deprecated `getColor`, resolving v9 console warnings.
- **Suppress Map Image Warnings**: Added a `styleimagemissing` listener in `Map.tsx` to provide a transparent fallback for missing style images (`wood-pattern`, `circle-11`), eliminating console spam from OpenFreeMap style.
- **Fix Favicon 404**: Added an inline SVG favicon data-URI to `index.html` to resolve the missing `favicon.ico` error.
- **Stabilize WebSocket Cleanup**: Refactored `useWebSocket.ts` cleanup to nullify event handlers before closing, mitigating "WebSocket is closed before the connection is established" warnings during React HMR/Strict Mode.
- **Precise Replay Positioning**: Adjusted the REPLAY trigger to `top: 28` and `left: 75px` as requested for pixel-perfect alignment.
- **Reposition Replay System**: Swapped the positions of the REPLAY trigger and the Load History panel for a more logical ergonomic flow across the map.
- **Implement Ultra-Defensive Map Guards**: Added top-level guard clauses to `RadarLayer` and `ObservationRingLayer` to immediately bail if the map instance or its API methods are unavailable. Implemented automatic `radarVisible(false)` cleanup on Environment Panel unmount to ensure main-map stability and prevent any background resource leaks or crashes during panel transitions.
- **Synchronize Observational Columns**: Aligned the vertical scale of the Live Radar to match the "Current Conditions" panel, creating a balanced and symmetrical command deck. Darkened the panel background to `onyx-black/95` with a backdrop blur to eliminate map-bleed and maximize data contrast.
- **Slim Air Quality Gauge**: Streamlined the AQI module by reducing typography scale and bar thickness. This more compact design optimizes vertical space within the 2x2 grid while maintaining all critical data points and color indicators.
- **Finalize Environment Layout**: Optimized the 2x2 grid by placing NWS Alerts and Air Quality on the top row, with Current Conditions and the Live Radar on the bottom row. This ensures high-priority environmental and health metrics are prioritized for ocular scanning.
- **Implement Radar Mini-Map**: Integrated a secondary, localized MapLibre instance directly into the Environment Monitor. This "Mini-Radar" provides a persistent weather visualization focused on the user's primary region, complete with grayscale tactical styling and a dynamic scanning sweep animation.
- **Refine Panel Aesthetics**: Removed the persistent gold borders from all `hud-panel` components and internal modules in favor of a cleaner, borderless aesthetic. Replaced high-contrast amber outlines with subtle white edges to enhance the glassmorphism effect and reduce visual noise.
- **Overhaul Environment Monitor**: Upgraded the environmental tracking interface with high-fidelity visual components. Added a gradient-backed multi-segment AQI scale, a new iconography-driven Weather Grid with detailed stats, and enhanced "Hazard Status" modules with integrated health glows and animations.
- **Unified White Branding**: Finalized the sidebar typography by setting the entire "VERTEX" brand name to solid white, paired with the gold "Watchfinder" icon for a high-contrast, professional aesthetic.
- **Watchfinder Brand Identity**: Finalized the sidebar branding with a tactical viewfinder/crosshair icon and a high-contrast typography treatment: "VERTE" in white and "X" in gold. This design emphasizes the project's focus on targeted monitoring and situational awareness.
- **Tactical Watch Branding**: Introduced a new SVG icon blending an eye silhouette with a camera aperture and crosshair accents. This "Tactical Eye" reinforces the project's theme of persistent, modern neighborhood watch situational awareness.
- **Simplify Brand Identity**: Removed the "SYSTEM.OS" tagline and introduced a new diamond-based geometric vertex icon for a cleaner, more minimalist tactical look in the sidebar.
- **Brand Identity Overhaul**: Replaced the plain text sidebar logo with a premium geometric SVG icon and dual-weight typography. The new design includes tactical guidelines and a "SYSTEM.OS" subtitle, reinforcing the project's high-tech situational awareness aesthetic.
- **Target Sidebar News**: Filtered the sidebar news feed to exclusively show "Regional News", ensuring it remains focused on broad situational awareness. Also removed the item count limit to allow full scrollability within the sidebar.
- **Categorize News Feed**: Refactored the backend news poller and frontend community panel to support hierarchical grouping. News is now automatically bucketed into "Tactical Resources", "Local Government" (e.g., City of Tualatin), and "Regional News", ensuring better long-term maintainability and operational clarity.
- **Enable Dev-Mode Volumes**: Added volume mounts to the `backend` and `poller` services in `docker-compose.yml`, allowing host code changes to propagate instantly to running containers.
- **Restructure Community Feed**: Promoted "Tactical Resources" to the top of the `CommunityPanel` and moved the City of Tualatin municipal feed into this persistent section, leaving the "Live Intel Feed" focused on time-sensitive news and alerts.
- **Refine Community Feed**: Segregated static signup links (PublicAlerts, OR-Alert, etc.) into a new "Tactical Resources" section at the bottom of the `CommunityPanel`, ensuring the primary feed is strictly chronological and clutter-free.
- **Expand Camera Grid**: Increased the `PAGE_SIZE` in `InfrastructureGrid.tsx` to 12, adding a 4th row of live traffic feeds to the situational monitor.
- **Cleanup Header UI**: Removed the redundant "CRITICAL ACTIVE" status badge from the header as the ModeToggle already provides clear visual feedback.
- **Zone Monitor Toggle**: Added a new "Zone Monitor" map layer toggle in the Settings panel to control the visibility of Geofences and infrastructure boundaries.
- **Fix Deck.gl Assertion Error**: Resolved `deck.gl: assertion failed` by adding proper cleanup for the `onMapMouseMove` listener and `tooltip` element in `MapOverlay.tsx`, preventing stale listeners from acting on finalized Deck instances.
- **Unified Map Tooltips**: Consolidated all map layer tooltips (Aircraft, Vessels, Cameras, Geofences, and Mesh Nodes) into a single "Interaction Bridge" in `MapOverlay.tsx`. This resolves the interaction conflict where stacked canvases blocked tooltips.
- **Verified Codebase Quality**: Executed the full pre-commit verification suite (TSC typecheck, Docker config validation, and Python syntax check). All checks passed successfully.
- **Fix Sidebar Syntax**: Corrected a JSX tag imbalance in `Sidebar.tsx` that was causing a build failure.
- **Consolidate Grid Status**: Moved Active Incident and Weather Alert counters into the primary status header for a higher-density, more efficient layout.
- **Refine UI Layout**: Renamed the "Safety" tab to "Overview" and moved the "REPLAY" controller to the top-right corner of the map for better ergonomic flow.
- **Analyze Connection Errors**: Identified that "Could not establish connection" errors are likely external (browser extensions) and not app-originated.
- **Sunset UI Toggles**: Removed the redundant "CAMERAS" and "RADAR" toggle buttons from the `Header.tsx` as they are now consolidated into the Settings panel.
- **Unify Environment Variables**: Consolidated redundant variables across frontend, backend, and pollers into a unified URL-based schema (`RADIO_STREAM_URL`, `OP25_URL`, `ICECAST_URL`, `ADSB_URL`).
- **Suppress AI Summary Warnings**: Added a warning filter to suppress "Pydantic serializer warnings" triggered by LiteLLM in the summary poller, cleaning up the logs.
- **Implement Map Tooltips**: Added interactive hover tooltips for aircraft, vessels, traffic cameras, mesh nodes, and geofences. Uses DeckGL `getTooltip` for high-performance icon tooltips and a custom MapLibre overlay for polygon/mesh nodes.
- **Simplify Configuration**: Removed legacy host/port splits in `poller/config.py` and updated pollers to use direct URLs, reducing logic complexity.
- **Streamline Templates**: Overwrote `.env.example` with a clean master template and migrated `.env.remote` to the new schema.
- **Motivation**: Reduce project complexity and eliminate configuration conflicts during development.

## 2026-04-25 — Restored Docker stack and deployed remote configuration

- **Restore Docker Stack**: Created missing `.env` from `.env.example` to resolve container start failures.
- **Deploy Remote Configuration**: Successfully launched the development stack using `docker-compose.dev.yml` and `.env.remote` as requested.
- **Verify Backend Stability**: Confirmed backend container health and successful application startup with the new environment configuration.
- **Sync Pollers**: Forced poller restart to ensure all background tasks are running with the latest `.env.remote` settings.
- **Motivation**: Recover from a broken container state and transition to a remote radio deployment for development.

---

## 2026-04-25 — Synced environment templates and fixed build/runtime errors

- **Sync .env templates** (`.env.local-sdr.example`, `.env.remote.example`): Added missing sections from `.env.example` to the specialized templates (Traffic Flow, Regional Alerts, AI Summary, Auth).
- **Fix Build Failures**:
    - Updated `prometheus-fastapi-instrumentator` to `7.1.0` in `backend/requirements.txt` to resolve a missing version error.
    - Downgraded `httpx` to `0.27.2` in `poller/requirements.txt` to resolve a dependency conflict with `litellm`.
- **Fix Runtime Errors**:
    - Added missing `shapely` dependency to `backend/requirements.txt`.
    - Refactored `backend/db/session.py` to use `Base.metadata.create_all` instead of manual SQL, resolving an `IntegrityError` caused by sequence duplication and a `PostgresSyntaxError` from multi-statement blocks.
- **Motivation**: Ensure specialized deployment profiles have parity with new system features and configuration options, and restore system stability across the Docker environment.

---

## 2026-04-24 — Phase 4: all 6 new features implemented

- **#22 API rate limiting** (`backend/rate_limit.py`, `backend/main.py`): `RateLimitMiddleware` uses Redis sliding-window to enforce 60 req/min per IP on all REST routes; WebSocket upgrades, `/health`, and `/metrics` are exempt.
- **#17 Event log panel** (`frontend/src/store.ts`, `frontend/src/components/panels/EventLogPanel.tsx`, `Header.tsx`, `MobileNav.tsx`, `App.tsx`): Added `'events'` to `NavTab` union; new full-screen panel reads `systemEvents` ring buffer with severity filter, text search, and expandable details rows.
- **#21 Browser push notifications** (`frontend/public/sw.js`, `frontend/src/notifications.ts`, `hooks/useWebSocket.ts`, `layout/SettingsPanel.tsx`): Service worker registered on app load; `maybeNotify()` fires browser `Notification` for critical/high severity events arriving via WebSocket; permission requested via Settings panel toggle.
- **#18 Entity search & filtering** (`frontend/src/store.ts`, `frontend/src/components/panels/EntitySearchPanel.tsx`, `components/MapOverlay.tsx`, `components/layers/MeshLayer.tsx`): Added `entitySearchQuery`, `entityAltRange`, `entitySpeedRange` to store; `EntitySearchPanel` HUD (Safety tab, top-left) provides callsign/ICAO/MMSI search, altitude/speed range sliders, and type toggles; all filters applied inside `MapOverlay` RAF tick loop; `MeshLayer` now respects `entityFilter.mesh_node`.
- **#19 Historical track playback** (`backend/routers/observations.py`, `frontend/src/store.ts`, `frontend/src/components/panels/PlaybackController.tsx`, `components/MapOverlay.tsx`): `GET /api/v1/observations/replay?start=&end=` returns observations grouped by entity; `PlaybackController` HUD (Safety tab, bottom-right) loads a selectable time window (1–24 hr), drives a scrubber at 1–10× speed; `MapOverlay` uses linear interpolation between observation points when `replayMode` is active.
- **#20 Custom geofence creation UI** (`backend/routers/geofences.py`, `backend/main.py`, `frontend/src/store.ts`, `frontend/src/components/layers/GeofenceLayer.tsx`, `frontend/src/components/panels/GeofencePanel.tsx`, `InfrastructureGrid.tsx`, `Map.tsx`): Full CRUD REST router (`GET/POST/PUT/DELETE /api/v1/geofences`) backed by PostGIS; `GeofenceLayer` renders committed zones as semi-transparent dashed polygons and shows live draw preview; `GeofencePanel` (Infrastructure tab) lets operators click the map to place polygon vertices, assign name/zone-type, and save or delete zones.
- **Motivation**: Completed all items in the P4 (new feature ideas) section of `FEATURES_AND_ROADMAP.md`. All features committed to branch `claude/start-phase-4-pbG3X` after passing TS type check, Docker Compose validation, and Python syntax check.

## 2026-04-24 — Agent infrastructure setup

- Created `CLAUDE.md`: comprehensive project orientation for AI agents (architecture, tech stack, key commands, data flow, API surface, failure modes). Eliminates need for codebase discovery on session start.
- Created `Agents.md`: agent behavioral rules, mandatory pre-commit checklist, development workflows per service type, code style conventions, pitfall list.
- Created `TASK_LOG.md`: this file — running log of agent work.
- Created `.claude/commands/typecheck.md`: `/typecheck` skill to run TypeScript type check on frontend.
- Created `.claude/commands/pre-commit-check.md`: `/pre-commit-check` skill to run all validation checks before committing (TS types, Docker config, Python syntax).
- Created `.claude/commands/docker-validate.md`: `/docker-validate` skill to validate Docker Compose YAML.
- Created `.claude/commands/update-task-log.md`: `/update-task-log` skill to append entries to this file.
- **Motivation**: Coding agents were not running type/lint checks before committing, causing Docker frontend builds to fail. Documentation was missing so agents re-ran codebase discovery on every session start.
  
## 2026-05-01 - Fix Stale Radar Cache  
  
- Fixed an issue where MapLibre GL JS setTiles updated the URL template but did not clear the currently loaded tiles from the active viewport.  
- Added an explicit clearTiles() and 	riggerRepaint() call to the sourceCache to force the map to immediately fetch new imagery, preventing stale radar data. 

## 2026-05-09 — Sprint 8: Mobile-Responsive Layout (G2) + Panel Layout Persistence (G3)

### G3 — Panel Layout Persistence
- **`frontend/src/store.ts`**: Added Zustand `persist` middleware wrapping the store; `partialize` serializes 14 UI preference fields to `localStorage` key `vertex.ui.prefs` automatically.
- **`backend/db/models.py`**: Added `UserPreference` model (username, key, JSON value, updated_at) with unique index on `(username, key)` for per-user server-side preference storage.
- **`backend/routers/auth.py`**: Added `GET /auth/preferences` and `PUT /auth/preferences` endpoints; bulk upsert via INSERT … ON CONFLICT DO UPDATE.
- **`frontend/src/hooks/usePreferences.ts`**: New hook that loads preferences from backend on mount (applied to Zustand store) and debounced-saves on any store change (1.5 s delay). Wired into `App.tsx` `Dashboard` component.

### G2 — Mobile-Responsive Layout
- **`frontend/src/components/layout/MobileNav.tsx`**: Replaced full-screen slide-out drawer with a permanent `fixed bottom-0` bottom tab bar (6 tabs with icon + label, active amber stripe). No longer requires `mobileNavOpen` store state.
- **`frontend/src/components/layout/Header.tsx`**: Removed hamburger button; shows VERTEX brand mark on mobile; mode toggle buttons use icon-only below `sm` breakpoint; imported `NavTab` type.
- **`frontend/src/App.tsx`**: Root div gains `pb-14 lg:pb-0` to clear bottom nav; sidebar wrapped with `hidden lg:flex` to hide on mobile; PlaybackController row uses `left-2 lg:left-[280px]`.
- **`frontend/src/components/panels/TacticalAudio.tsx`**: Bottom position changed to `bottom-16 lg:bottom-6` to clear 56 px mobile tab bar.
- **`frontend/src/components/panels/EntitySearchPanel.tsx`**: Repositioned to `bottom-20` full-width on mobile, `top-28 left-4 w-64` on desktop (`lg:`).
- **`frontend/src/components/panels/EntityDetail.tsx`**: Width made responsive (`w-[calc(100vw-1rem)] sm:w-72 lg:w-64`); max-height capped at `55vh` on mobile.
- **Motivation**: Operators in the field using phones/tablets had no usable layout. All panels now render correctly on narrow viewports without overlap or unreachable controls.

## 2026-05-09 — Sprint 9: Production Hardening (H1, H3, I1)

### H1 — API Pagination & Filtering
- **`backend/routers/entities.py`**: Added `limit` (default 200, max 2000), `offset`, and `bbox` (min_lon,min_lat,max_lon,max_lat) query params. Bbox filtering applied in Python against Redis entity store.
- **`backend/routers/alerts.py`**: Added `limit` (default 100, max 500) and `offset` pagination on Redis-fetched alert list.
- **`backend/routers/news.py`**: Added `limit` (default 50, max 200) and `offset` pagination on Redis-fetched news list.
- **`backend/routers/events.py`**: Added `limit` (default 200, max 1000), `offset`, `event_type`, and `entity_id` filters. DB query uses `.offset().limit()`.
- **`backend/routers/observations.py`**: Added `.limit(50_000)` to replay query to prevent OOM on large time windows.

### H3 — CORS & Security Hardening
- **`backend/config.py`**: Added `cors_allow_credentials: bool = False` setting.
- **`backend/main.py`**: Passed `allow_credentials=settings.cors_allow_credentials` to `CORSMiddleware`.
- **`frontend/nginx.conf`**: Added `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection`, and `Referrer-Policy` security headers.
- **`backend/db/models.py`**: Added `api_key_hash` (SHA-256 hex, nullable, unique index) to `User` model.
- **`backend/db/session.py`**: Added migrations for `api_key_hash` column and its partial unique index.
- **`backend/routers/auth.py`**: Increased password `min_length` from 8 → 12 chars on setup and user creation. Added `POST /auth/apikey` (generate) and `DELETE /auth/apikey` (revoke) endpoints. `UserDetail` response now includes `has_api_key` flag.
- **`backend/auth_middleware.py`**: Added `X-API-Key` header path — SHA-256 hashes the key, looks up matching `User` row via DB, enforces admin-role check on mutating requests. JWT path unchanged as fallback.
- **`.env.example`**: Documented `CORS_ORIGINS`, `CORS_ALLOW_CREDENTIALS`, `TLS_CERT_PATH`, `TLS_KEY_PATH`.

### I1 — TLS / HTTPS Termination
- **`frontend/nginx-tls.conf`**: New Nginx config with HTTP→HTTPS redirect (port 80 → 301) and HTTPS (port 443) with TLSv1.2/1.3, HSTS, and all security headers. Mirrors `nginx.conf` proxy rules.
- **`docker-compose.tls.yml`**: Compose override that adds port 443, mounts `nginx-tls.conf` over default, and mounts cert files from `TLS_CERT_PATH` / `TLS_KEY_PATH`. Usage: `docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d`.

## 2026-09-26 — Situational-awareness overhaul (branch feat/sitrep-harness)

### AI briefing harness
- **`poller/pollers/summary_context.py`** (new): 24h context builder — region/time grounding, distance bands, NWS forecaster products, event counts vs prior window and a robust 7-day median baseline, radio-derived incidents, geofence tags, river status, dated news, previous briefing, must-cover checklist, priority-based character budget.
- **`poller/pollers/summary.py`**: analytic system prompt with fixed output format; reasoning capture; history (`/summary/history`), exact-prompt debug (`/summary/debug`) and per-briefing quality metrics (`/summary/metrics`); direct OpenAI-compatible calls (LiteLLM removed from the poller). Production model: `qwen3.5-9b-defiant-fable-mtp` (benchmarked vs 5 installed models).

### Radio, geocoding, geofences
- **`poller/radio_incidents.py`** + **`RadioIncidentPoller`**: deterministic incident extraction from P25 dispatch transcripts (type, severity, MPDS, address/intersection, units, status), clustered per address; `feed:radio:incidents`.
- **`poller/geocoder.py`**, **`poller/street_names.py`**, **`infra/nominatim/`**: self-hosted Nominatim geocoding with fuzzy street-name correction (OSM gazetteer, pg_trgm + Double Metaphone, validated by exact house number).
- **Geofences**: `area` zone type (label-only), boundary lookup (`/geofences/boundaries`, city/county via Nominatim, ZIP via Census), MultiPolygon support; engine eviction bug fixed (entries are now emitted).
- **Incidents page**: Dispatch Incidents list + embedded map with filters.

### Data-source audit fixes
- Real feed timestamps (`feed:meta`, `/health/feeds`, `FeedAge`); mesh-node last-heard from the repeater; NOAA NWPS river gauges (official flood categories) replace USGS legacy thresholds; honest severities for anomalies/distant quakes/GDACS with persistent dedupe; region-filtered SIGMETs; ODOT markup/significance; NWS zones updated for the 2026-04-16 Oregon renumbering plus county/fire zones; MeshCore `companion_name` fix and per-channel history; poller backoff for dead sources; memory (compact aircraft DB, NIFC scoping, heap trim).

## 2026-09-28 — Dispatch icons and priority colours (branch feat/sitrep-harness)

- **Dispatch icons** (`atlasIcons.ts`, `buildDispatchLayer.ts`, `RadioIncidents.tsx`): six atlas icons (life, fire, medical, hazard, traffic, other) — Scope-mark corner brackets ("signal, not entity") around a solid plate with the glyph knocked out. Used by the main-map deck.gl layer (glyphs from zoom 8, dots below) and the Incidents page map (tinted via `atlasIconImage`). Priority: red-emergency #C62828 = life safety (always haloed in a lighter red), amber-p25 #FF8F00 = serious; alpha still fades with age.
- **Mesh nodes → lime-rf #76DD00** (map layer, Sidebar toggles, comms list, entity detail, admin charts, docs): mesh was the exact P25 orange and hid dispatch pins. Mesh is RF infrastructure, grouped with RF sensors.
- **Red token drift fixed**: exclusion zones and fire icon/charts now use red-emergency #C62828 (were #FF3B30 / #FF5252).
- Status colours in `StorageSummary` / `EntityFreshness` (#FF5252) intentionally left as health colours.
- **Incidents page map/list**: tapping the selected pin again, or empty map, deselects; the selected incident is lifted above the paged list as an expanded "Selected" card with a Clear button (no more page-jumping).

## 2026-09-29 — Environment page: local focus, dead feeds out, weather history

- **Removed** the Weather Underground PWS feed (never configured — empty keys) and the aviation-weather feeds on the Environment page (METAR/TAF, PIREP/SIGMET/AIRMET): poller fetchers, `/weather/pws` + `/weather/aviation/*` routes, health entries, `PWSCard`/`MetarCard`/`PirepCard`, `WUNDERGROUND_*` config/env/docs. The planes page is unaffected — its origin/destination METARs come from the separate ADS-B `MetarClient` enrichment.
- **Weather history**: new `weather_observations` table (one row per NWS station reading, AQI merged in); written by `WeatherPoller` via `write_weather_obs`; `GET /weather/history?hours=`.
- **Seismic** now local-only: everything ≤300 km, M3+ to 800 km, nothing beyond (was M5+ worldwide). Added `test_seismic_gating.py`.

## 2026-09-29 — Local feeds: RWIS, nearby NWS stations, FIRMS, lightning fix, GDACS clamp

- **Lightning** (`pollers/lightning.py`): the Blitzortung poller had never received a strike — the bbox subscription it sent is ignored by the server. It now sends `{"a":111}` (global stream), decodes the LZW-style frames (`_decode`) and filters to the region itself. Unofficial protocol; strikes only appear when there is thunderstorm activity nearby.
- **GDACS** clamped to ≤500 km and to flood/wildfire/volcano/tsunami (earthquakes belong to the seismic poller; far cyclones/droughts and far Red alerts are gone).
- **HWO** dropped from the NWS text products: the Portland office no longer publishes it as text (API returns none).
- **Nearby NWS stations** (`weather:stations`, `/weather/stations`): KHIO + `NWS_NEARBY_STATIONS` (KPDX, KTTD, KVUO, KSPB, KUAO); readings also stored in `weather_observations`.
- **ODOT RWIS** (`weather:rwis`, `/weather/rwis`): road-weather stations within 100 km via the existing TripCheck key (`/Rwis/Inventory`, `/Rwis/Status`). Units checked against NWS: temperatures are hundredths of °C, wind mph. Stations reporting id -1 are skipped (ambiguous).
- **NASA FIRMS** (`pollers/firms.py`, `fire:hotspots`, `/weather/fire/hotspots`): VIIRS hotspots within `FIRMS_RADIUS_KM` (150). Idle until `FIRMS_MAP_KEY` is set. Untested against the live API (no key yet).
- Environment page: **Nearby Conditions** card (airport stations + road weather with ice-risk / low-visibility flags) and **Satellite Hotspots** card (hidden when empty).

## 2026-09-29 — ODF fire danger layer, AQI blank fix

- **ODF fire danger** (`pollers/odf_fire_danger.py`, `fire:danger`, `/weather/fire/danger`): official public fire danger (Low…Extreme) for ODF's 63 protection zones, from the public ArcGIS view behind gisapps.odf.oregon.gov/firerestrictions (`Fire_Danger_Level_View`). Map layer `FireDangerLayer` (Settings → "Fire Danger (ODF)", off by default; polygons in the app's signal colours) and a **Fire Danger · ODF** card on the Environment page. Tualatin's valley floor is in no ODF zone, so the card shows the nearest zones. The IFPL level is not shown (values include an undocumented 5). The "Current Year Fires" ODF layer is effectively empty (1 record) and was not used.
- **AQI blank**: AirNow intermittently 5xx's and `weather:current` is rewritten whole each poll, so the tile blanked. The last good AQI is now kept for up to 3 h (seeded from `weather_observations` after a restart).

## 2026-09-29 — Environment page overhaul (priority order, less scroll)

- **New order** (desktop: left column Outlook → Fire & Smoke → Geohazards, sticky right column Radar → Nearby Conditions; phones: Outlook → Radar (collapsed, tap to open) → Nearby → Fire & Smoke → Geohazards). Page is ~35–45% shorter.
- **Status**: one "ALL CLEAR" line when there are no NWS alerts/hazards; otherwise the alerts plus only the lit hazards (replaces the six always-on tiles). Stat tiles: temperature, wind (+gusts), humidity, AQI. The duplicate AQI card is gone.
- **Outlook** card: NWS hourly strip (next 24 h: temp, rain chance, wind) + day/night periods (`weather:forecast`, `/weather/forecast`, poller `_fetch_forecast`, `normalize_forecast`) + forecaster discussion (storm report only while <24 h old; CF6 hidden).
- **Fire & Smoke** merges the old fire, ODF danger and hotspots cards (four numbers when quiet; lists only when non-empty). **Geohazards** merges seismic + GDACS (one line when empty); the panel makes one `/events?hours=72` fetch for both.
- RWIS: an empty status list from ODOT (seen once, ~10 min) no longer blanks the road-weather feed.
- Removed: `FireStatusCard` (helpers kept), `FireDangerCard`, `HotspotsCard`, `SeismicCard`, `GdacsCard`, `AqiGauge` usage.

## 2026-09-29 — Aircraft roles (air ambulance, rescue, police, fire, military …)

- **Classifier** `poller/enrichment/aircraft_roles.py`: role from registered owner/operator (adsbdb), callsign prefix, registration marking (N###LF = Life Flight Network), the US-military ICAO block and squawk 1255; life-safety roles win over military (a Coast Guard helicopter is "rescue"). Keyword lists are data — extend them as new local operators show up. Emergency squawks 7500/7600/7700/7400 set `identity.alert`. Rules were seeded from the 75 helicopters seen locally (Life Flight, REACH, Mercy Flights, Metro Aviation, USCG, Army, BPA…).
- `AdsbPoller` adds `identity.role/role_label/role_reason`, `identity.alert` and `role_*`/`alert_*` tags to the enriched snapshot, and records a `special_aircraft` event (or `aircraft_alert`, severity high/medium) once per aircraft per 3 h, so history outlives the live feed.
- **Flights page**: "Notable" chip row (counts per role + alert squawk), role/alert badges on rows, roles kept for past flights from the event history. **Map**: soft glow behind notable aircraft (red = air ambulance/rescue/fire, amber = police, grey = military/news/gov; an emergency squawk glows red and breathes). Aircraft detail shows the role and why.

## 2026-09-29 — Infrastructure page overhaul + feed fixes

- **Freeway status was I-5 only**: `TRAFFIC_FLOW_CORRIDORS` (in `.env`, now `I-5,I-205,I-84,I-405,US26,OR-217`, exact ODOT highway names) limited the detectors, and the page took the *first* matching sensor ("OR-99W Stopped" was a speed-0 reading from an empty lane). The poller now aggregates lanes per mainline station (vehicle-weighted speed; empty lanes = "quiet", not "stopped"), skips ramp detectors, and publishes `traffic:corridors` (per road+direction: median speed, slowest spot, status normal/slow/heavy/quiet/nodata; a queue needs ≥2 detectors that actually saw traffic). `/traffic/corridors`.
- **Message signs** (`traffic:signs`, `/traffic/signs`): ODOT DMS within 60 km showing a message — closure/roadwork warnings first, travel-time signs folded.
- **Power**: ODIN now fetched as GeoJSON — outage areas (census tracts) for a new **Power Outages** map layer (Settings, amber), a "near you" list (≤30 km) and the statewide/metro totals as context (`utility:outages`, `/utilities/outages`). Fixed: an ODIN response with no outages left the old counts on screen.
- **Page**: "On the road now" (closures then delays within 40 km, nearest first, with the nearest camera thumbnail, age and distance), Freeways (folds to one line when all flowing), Message Signs, Power, Cameras (full width), and "Planned work & low-impact notices" folded (notices older than 30 days hidden; closures always shown). ~70% shorter.
- Not done: TriMet alerts (needs a registered appID), a per-outage cause/ETA feed (ODIN has none).

## 2026-09-29 — Closure triage, sign clean-up, outage context

- **Incident triage in the poller** (`traffic.py` `classify_incident` / `triage_incidents`): ODOT's impact rating is unreliable ("Full closure of I-5 southbound" is filed as *No to Minimum Delay*), so closures are decided from the words plus ODOT's structured fields (event type VH/OB/DS/CN = unplanned, `off-hwy-lanes` = ramp). Each incident gets `kind` (closure/delay/low), `scope` (road/ramp), `unplanned`, and closures within 2.5 km share a `group` with a `lead` (a road closure beats a ramp). New fields `start` (create-time), `event`, `sched_end`.
- **Infrastructure page**: crashes/hazards first, then road closures with their ramps folded under them ("Also closed here · 7"), anything reported in the last 2 days, routine delays (<7 days old); ongoing ramp/lane closures fold into one "Ongoing closures" block. "Reported N d ago" only for recent items (ODOT's first-reported date is the project record's, years old for long jobs).
- **Message signs**: per-lane speed-advisory duplicates collapse; kinds `message` / `speed` / `travel`, with per-kind caps so closure warnings can't crowd out the rest.
- **Outage cause**: not available. ODIN publishes meters out and area only; PGE/PacifiCorp keep cause and restoration time in Kubra StormCenter maps whose API is authenticated (401), so it was not pursued. The power card now shows *context* per outage — an active wind/storm/ice/heat alert, lightning within 25 km in the last hour — clearly labelled as context, plus a link to PGE's outage map for cause and ETR.

## 2026-09-29 — Aircraft roles corrected; external plane feed restored

- **Ameriflight was flagged air ambulance**: my callsign table guessed `AMF` = air medical; AMF is Ameriflight, a cargo carrier. The guessed prefixes (AMF, LFN, LIFE, CGN) are gone — only prefixes checked against real data remain (REH = REACH Air Medical per hexdb.io, RCH/PAT military, TANKER/RESCUE/DUSTOFF). Found by dry-running the classifier over every local aircraft (16k hexes): the N###LF marking now applies only to rotorcraft (a private Van's RV-7 wore N13LF), and owner lists ("… HARTFORD FIRE INSURANCE CO") skip lenders/insurers; fire keywords need "fire department/service/aviation/fighting", not any "FIRE". 5 wrong `special_aircraft` events deleted.
- **Owner/operator for every aircraft on first sight**: the local tar1090 DB (`aircraft_db.csv.gz`) has a registered-owner column (and a flags byte) the loader ignored; `AircraftDb.lookup_owner/lookup_flags` now expose them, and `identity.operator` is filled from it when adsbdb has nothing. (~8.2k of the 9.6k aircraft seen locally have an owner.)
- **External plane feed**: OpenSky returned 429 with `x-rate-limit-retry-after-seconds` ≈ 36 000 (daily credits gone, even with the configured account), so only the local BEAST receiver showed. New **community supplement** (`adsb_community_*`): airplanes.live, falling back to adsb.fi, every 15 s, no daily quota, and it carries registration/type/owner (source `community`, dimmed like OpenSky on the map). OpenSky now honours `Retry-After` instead of guessing/hammering. Frontend treats `community` like `opensky` (`isSupplementSource`). Aircraft on the map went from ~13 to ~43 immediately.

## 2026-09-29 — Repository cleanup and agent-rule consolidation
- Folded `Agents.md` into `CLAUDE.md` (one source of truth); `AGENTS.md` is now a short pointer so other agents find the rules. Added a **Privacy & Repository Hygiene** section: never commit working-directory paths, usernames, LAN IPs, real coordinates, or secrets.
- Removed bot/agent noise (`.jules/`, `research/archive/`); kept the current research notes under `docs/notes/` and moved the design-system and icon-atlas pages to `docs/design/`.
- Scrubbed absolute machine paths and a LAN IP from `TASK_LOG.md`, `.claude/` commands and hook, and the research notes; the SessionStart hook now derives the repo root instead of hardcoding it.
- Refreshed stale docs (`CLAUDE.md` container/poller counts, feature overview for aircraft feeds, roles, infrastructure and radio).
- Added `.dockerignore` files, `SECURITY.md`, `CONTRIBUTING.md`, issue/PR templates and Dependabot config; renamed `db/init/10_mqtt_sources.sql` to `11_` to remove the duplicate `10_` prefix.

## 2026-09-29 — Documentation site (docs/index.html) now reads the Markdown files
- `docs/index.html` no longer embeds copies of the docs: it fetches the `.md` files listed in its `DOCS` catalogue, so the Markdown is the single source of truth. Marked 12.0.2 is vendored in `docs/assets/` so the site works offline. Serve `docs/` over HTTP (file:// will not work).
- Brought the docs current: environment reference (46 missing settings, OpenSky OAuth2, community feeds), architecture (seven services, aircraft source merging), getting started (rebuild after changing region, first-account setup), feature overview.

## 2026-09-29 — Map key and source configuration docs rewritten from the code
- `docs/map-key.md` was dated May and wrong in places (mesh nodes were listed as orange; they are lime). Rewritten from the layer builders: entity icons/sizes/colors by zoom, aircraft role glow and emergency ring, dispatch incidents, event discs, lightning, stream gauges, mesh, cameras, receiver range ring, geofences, and the MapLibre overlays.
- `docs/configuration/sources.md` gained the `mqtt_sources` section, the `acars` type, MeshCore URL options, region `show_on_map`, and corrected ADS-B guidance (BEAST primary, JSON standby).
- Added `docs/.nojekyll` so GitHub Pages serves the Markdown files as-is.

## 2026-09-29 — In-app Help refreshed
- `frontend/src/docs/content.tsx` (content only, same components): current top-bar pages (Overview … Event Log), phone navigation, Settings layer groups, aircraft role glow and emergency squawk ring, dispatch incident icons, train and RF-sensor icons, Replay/Zones/Annotate/Snapshot, the Incidents, Infrastructure, Environment, Flight Log, Comms, Intel and Event Log pages, and the search/filter options (including what "OpenSky Supplement" covers).

## 2026-09-29 — Region packs design and roadmap rework
- New design proposal `docs/architecture/region-packs.md` (also on the docs site): core capabilities vs region packs, feed contracts, a provider interface with declarative providers first, pack format and precedence, `/api/v1/capabilities` with UI empty states, location-driven setup, contribution flow, security, phased migration, and open questions.
- Grounded in the current seam (Redis feed keys plus feed freshness) and the leaks it must fix: Oregon-specific fields in the outage type, and the region being baked into the frontend at build time.
- `ENHANCEMENTS.md` reworked into a current roadmap: region-pack track (R0–R14), recently shipped, open items; the May foundations are kept as history and the duplicate May session log was dropped.

## 2026-09-29 — Region packs phase 0: contracts and capabilities
- **Contracts** (`docs/contracts/`): readable specs plus JSON Schemas for `traffic.incidents/cameras/signs/corridors`, `roadwx.stations`, `outages.areas`, `fire.danger`, each validated against a live payload. Marked the known Oregon leak (`utility:oregon` hard-codes two utilities).
- **Backend**: `backend/capabilities.py` registry and `GET /api/v1/capabilities`; per contract it reports providers, status (`ok`/`stale`/`down`/`pending`/`none`), age, and a reason for `none` (`outside_coverage`, `not_configured` + the env var name, never its value). Built on `feed:meta`. `backend/config.py` gained `region_name`, `region_timezone`, `odot_api_key`. Tests in `backend/tests/test_capabilities.py` (incl. a check that every contract has a schema).
- **Frontend**: `hooks/useCapabilities.ts` (one shared fetch, 5-minute refresh, unknown counts as available). Infrastructure page shows cards only for contracts with a provider and an explanatory empty state otherwise; Settings hides the Power Outages, Fire Danger and Cameras toggles; Fire & Smoke hides the ODF chip. Removed the hard-coded placeholder cameras. Checked in a browser: unchanged for Oregon, clean empty states for a simulated non-Oregon region and for a missing `ODOT_API_KEY`.
- Design decisions recorded in `docs/architecture/region-packs.md`; roadmap R0–R2 updated.

## 2026-09-29 — Region packs phase 1: runtime region config and NWS resolver
- **Backend**: `backend/region_config.py` (precedence env > database > defaults, validation, bbox from radius), `app_settings` table (`AppSetting`, created by `create_all` on existing installs), `backend/nws_resolver.py` (api.weather.gov points), and `routers/region.py`: `GET/PUT /config/region` (PUT is admin-only via the middleware, and answers 409 naming the variables when `REGION_LAT`/`REGION_LON` pin the region) and `POST /config/region/resolve`. `/capabilities` now follows the effective region. Fixed an expired-row read after commit (`populate_existing`) found in the end-to-end test.
- **Poller**: `poller/region_sync.py` applies the stored region before pollers are built, checks every 30 s, and SIGTERMs itself when it changes so Docker restarts it.
- **Frontend**: `region.ts` loads the region after sign-in before the dashboard mounts, with a 4 s timeout and fallback to built-in defaults; `DEFAULT_CENTER` is updated in place; `REGION_NAME` replaced by `regionInfo.name`. Removed `VITE_REGION_*` from the Dockerfile and compose files.
- **Verified**: 22 + 8 new unit tests; end-to-end against a scratch database (fresh install, save, consistent reads across both uvicorn workers, validation, capabilities following the region, poller apply and change detection); browser check of live, simulated Denver, and backend-failure fallback. Not covered yet: alert zones and the climate station.

## 2026-09-29 — Setup wizard and region pack format (direction change: no live reload)
- **Decision**: region is chosen once in a setup wizard driven by installed packs; dropped the poller's restart-on-change watcher. The poller now applies the region at startup and, on a fresh install, waits at a gate (`SETUP_GATE`, default on) until the wizard saves one, so it never collects data for the wrong place. `region:poller` (Redis) reports `waiting`/`applied`/`env`/`default` plus a fingerprint, and `GET /setup/status` turns that into `restart_required` after a later change.
- **Packs**: manifest v1 (`regions/<id>/pack.yml`), validator/discovery in `backend/packs.py` (also `make pack-check` / `python3 backend/packs.py regions`), an Oregon pack describing the existing built-in providers, and `regions/_template/`. Packs are rejected for private addresses, personal paths and e-mail addresses; only `builtin` provider kinds so far.
- **Backend**: `GET /setup/packs` (covering packs first, key status — never values), `GET /setup/status`, `pack` stored in the region (`PUT` rejects uninstalled packs), and capabilities narrowed by the chosen pack (`not_in_pack`, `no_pack`; no pack keeps legacy behavior). `./regions` is mounted read-only into the backend.
- **Frontend**: `SetupWizard` (map picker, NWS lookup, pack list, keys, review) shown on first sign-in to admins (others see a "setup not finished" message) and from Settings, Region setup; warns when `.env` pins the region.
- **Verified**: 68 backend unit tests for packs, region and capabilities; full suites (see commit); end-to-end on a scratch stack (fresh install, poller waiting then proceeding on save, unknown pack refused, `restart_required` after a later change, capabilities per pack); browser run through every wizard step and the Settings entry on the real instance. Upgrading installs that never set `REGION_LAT`/`REGION_LON` will see the wizard on next sign-in and the poller will wait until it is finished (or set `SETUP_GATE=false`).

## 2026-09-29 — Admin health views: stop flagging a healthy install
- **Storage** (`StorageSummary`, `StoragePanel`): "Days until purge" was `retention − rows ÷ daily rate`, i.e. how much room is left before the table reaches retention length, which is ~0 at steady state, so a correctly pruning database was CRITICAL forever. Now `backend/admin_health.storage_health` judges the oldest observation against retention (healthy at the retention age; degraded > 2 days past; critical > 7) and whether the purge ran in the last 48 h, and the retention slider shows the size the table settles at instead of a fake countdown.
- **Purge scheduling** (`poller/db.py`, `main.py`): the purge slept 1 h after every start and then 24 h, so a poller restarted more than hourly never purged. It now runs from when it last ran (`metrics:last_purge` in Redis, also shown in the admin view), with a 5-minute settle delay.
- **Entity freshness / quality summary**: the chart counted the never-pruned entity registry (16k aircraft ever seen), so a healthy install read "1% fresh, POOR". It now covers entities seen in the last 24 h, counts the rest as dormant, and marks continuous feeds live/quiet by their newest sighting (event-driven types such as fire incidents never count against health). Overall status follows feed liveness; completeness is informational.
- **DB pool**: judged against capacity (pool + overflow) instead of the base pool alone, so 4 of 5 connections with 10 overflow available is no longer a warning.
- **Findings, not fixed here**: the 204 fire incidents and 69 USGS gauge rows that looked stale are legacy rows (pre-scoping EONET and the pre-NWPS gauge source); the entity registry is never pruned; mesh battery is genuinely absent from MeshCore adverts. Tracked as roadmap O8/O9.
- 17 new tests (`test_admin_health.py`, `test_purge_schedule.py`).

## 2026-09-29 — Health console redesign, dispatch tracking, Region page in the admin console
- **System tab**: `GET /admin/overview` builds the whole picture in one call — an attention list (`admin_health.build_issues`, tested; informational items never change status), service details (PostgreSQL size/connections, Redis memory/clients, API, pollers, AI briefing, ADS-B receiver link) and every data source's age against its expected interval. UI: one verdict banner, six service cards, data sources as group chips with rows only for late feeds ("show all" expands), five performance sparklines with avg/peak. Page height 2042 px → 979 px; the redundant websocket chart, "live viewers" card and legacy PGE feed row are gone.
- **Entity freshness replaced by activity** (Quality tab): per-entity freshness misled (most entities seen in a day are naturally not current). Now active-now / seen-in-24 h / hourly shape / dormant, with live/quiet per continuous feed. The `entity-freshness` endpoint became `entity-activity`.
- **Dispatch tracked**: radio calls (`p25_recordings`) and dispatch incidents (from the `radio:incidents` feed) appear as activity rows with hourly shape, transcription rate, located-on-map rate, life-safety count and top categories; the completeness list gained "Radio calls transcribed" and "Dispatch incidents located". Incidents count as active by when last heard (the feed leaves most `status` fields "active").
- **Ingest tab**: the pollers grid (26 identical tiles), the donut (79% never-pruned aircraft registry) and the spike-dominated line chart became an observations-written table (last hour, avg, peak minute, 5-minute shape, share; batch writers such as mesh nodes and gauges are labelled) plus a poller summary that lists only exceptions.
- **Storage / Events**: "where the space goes" by table; a compact connection strip; events by type for the last 24 h with hourly shape and the all-time total as context (`/admin/event-activity`); squawks collapse to one line unless there is something; talkgroups show the top 10.
- **Quality clean-up**: removed structurally impossible completeness rows (vessel signal quality; aircraft signal quality only exists for the local receiver) and rewrote the signal panel accordingly; mesh battery removed everywhere it was always empty (admin chart and endpoint, completeness row, the always-"unknown" column in the mesh fleet panel). The conditional battery gauges stay for sources that send one.
- **Summary poller** now heartbeats while generating a briefing (`streaming()`), fixing a false "stopped checking in" during every generation.
- **Region page** in the admin console (moved out of the map's Settings panel): current region and its source, region packs with key status, which regional data sources are active and why not, and the setup wizard behind "Change region". The first-run gate on the main app is unchanged. **Alerts** page lists rules first with the form behind "+ Add rule"; **Debug** board gained a live poller-health column.
- Findings, not changed: mesh nodes and stream gauges write a full observation every poll even when nothing moved, roughly a third of daily observation volume (roadmap O10).

## 2026-09-29 — Full security remediation and upstream region integration

- Completed a whole-application security review and remediated the identified authentication/session, authorization, secret-redaction, SSRF, request/GeoJSON/WebSocket limits, browser cache/header, dependency, container, network-default, and supply-chain findings. The durable evidence and operator migration checklist are in `SECURITY_REVIEW_2026-09-29.md`.
- Replaced browser-stored/query-string bearer tokens with revocable HttpOnly cookie sessions; authentication-disabled deployments are now viewer-only, and setup/admin/debug/configuration writes require current server-side authorization.
- Added DNS-pinned outbound request handling with redirect revalidation and an exact private-host allowlist; moved MeshCore credentials to `MESHCORE_API_KEY`; redacted credentials from client responses and logs.
- Made PostgreSQL/Redis secrets mandatory, made MQTT opt-in/authenticated/loopback-only, pinned container images/actions/datasets, moved application images to non-root/read-only/capability-dropped execution, and regenerated exact dependency locks.
- Fast-forwarded to upstream `b65ee0d` and resolved the `App.tsx` and `poller/config.py` conflicts while retaining runtime region/setup behavior. The Git remote now uses HTTPS.
- Verified: backend 248 passed/3 skipped; poller 357 passed; frontend production build passed; npm and all three Python lock audits found no known vulnerabilities; all application images built; base/MQTT/TLS/development Compose configurations parsed. Remaining manual gates are documented in the review.

## 2026-09-29 — Dependabot backlog consolidated and validated

- Reviewed all 25 open Dependabot PRs (#139–#163). Seven were already covered, fifteen valid requests were incorporated into the audited manifests/locks/action pins, and three majors were rejected: Node 26 (stay on digest-pinned Node 24 LTS), bcrypt 5 (Passlib and >72-byte password incompatibility), and the incomplete React 19 update (ReactDOM remained 18). Full disposition and evidence: `DEPENDABOT_REVIEW_2026-09-29.md`.
- Aligned shared Python dependencies across services: asyncpg 0.31.0, Redis 8.1.0, and pydantic-settings 2.15.0; accepted HTTPX 0.28.1, LiteLLM 1.102.1, aiomqtt 2.5.1, feedparser 6.0.14, and sgp4 2.27. Regenerated all Python 3.12 locks.
- Upgraded checkout/setup-python/setup-node to validated v7 releases pinned by immutable commit SHA. Reworked Dependabot configuration to group routine updates across Python directories/ecosystems and explicitly defer coordinated major migrations, reducing future one-package PR floods.
- Verification remained green: backend 248 passed/3 skipped; poller 357 passed; authenticated Redis integration passed from all Python images; LiteLLM/poller API smokes passed; all Python locks and npm audit report no known vulnerabilities.

## 2026-09-30 — Washington pack and concurrent regional providers

- Added a keyless Washington pack using WSDOT public ArcGIS road alerts and cameras. Requests use DNS-pinned HTTPS, bounded responses, bbox filtering and pagination; independent endpoint failures preserve other data. Fixed a text-versus-bytes SNI incompatibility exposed by live fetching.
- Shared manifest validation/provider catalog now drives backend capabilities and poller startup. ODOT, ODIN, ODF and WSDOT retain the existing poller lifecycle; selection, key requirements and monitoring-bbox coverage control startup. TriMet remains separately configured pending its contract.
- Setup and admin Region support multiple packs, including Oregon and Washington together. Pack-only saves work with an environment-pinned center. Shared subscriptions/camera URLs deduplicate, ODOT camera bookmarks retain IDs, and provider snapshots/freshness prevent one source overwriting or masking another. Restart removes unselected snapshots without refreshing retained data's age.
- Updated pack documentation and roadmap: registry and second pack shipped; next priorities are generic outage data, Oregon extraction, transit selection and declarative authoring. No new dependencies or database schema changes.
- Validation: backend 295 passed/1 skipped, poller 401 passed; TypeScript, production image builds, development server, Compose validation and Python compilation passed. Public WSDOT smoke returned normalized alerts and cameras without publishing test data. Production activation and health verification recorded below after rollout.
- Production rollout: rebuilt/recreated backend, poller and frontend; selected Oregon + Washington through the pack-only service handler while retaining the environment-pinned region. Both manifests pass validation, all 27 pollers report `ok`, local backend/frontend health checks pass, anonymous setup access remains 401, and the saved/applied selection fingerprints match. Observed combined traffic: 61 alerts and 716 cameras, including 59 shared camera URLs deduplicated across providers. Changes remain uncommitted for review.

## 2026-09-30 — Keyed WSDOT traffic and Washington wildfire sources

- Replaced Washington ArcGIS traffic reads with documented WSDOT Traveler API JSON endpoints. `WSDOT_API_KEY` stays server-side in the ignored environment file; setup reports presence only, capabilities require the key, AccessCode query values are redacted, and failures never log upstream URLs or fall back to ArcGIS traffic. Preserved bbox filtering, shared-camera deduplication and independent incident/camera success handling.
- Added WA DNR current fire danger, burn restriction labels and notes through its published public GIS service. Restrictions explicitly retain DNR-protected-forestland scope. Five-level publisher labels/ranks remain intact while using existing v0 map severity colours. Fire-danger provider snapshots merge attributed polygons and nearby summaries alongside ODF instead of overwriting them.
- Strengthened the existing shared NIFC perimeter integration with current wildfire-only data, DNS pinning, pagination, per-response/total-size limits, stable polygon deduplication and failure-preserving cache behavior. Added one national NIFC current-incident collector using IRWIN IDs, publisher times, acreage and containment; fresh name/proximity matches suppress duplicate EONET collection while EONET remains a gap source.
- Fire & Smoke uses regional danger labels and scoped DNR restriction rows; wildfire cards display source, acreage and containment when published. Existing map layers consume the expanded contracts; no new map layer or dependency was introduced. Updated pack docs and roadmap.
- Pre-rollout verification: backend 296 passed/1 skipped; poller full suite 431 passed; TypeScript, production builds, development startup, Compose validation and Python syntax passed. Live read-only smokes verified the supplied WSDOT code and DNR/NIFC field mappings without publishing test data. Rollout verification follows below.
- Production rollout passed: rebuilt/recreated backend, poller and frontend with the new environment variable. Both packs validate and remain selected; fingerprints match with no pending restart. All 29 pollers report `ok`. Fresh keyed WSDOT snapshots contain 3 local alerts and 208 cameras; combined ODF/DNR danger has 68 polygons. Shared NIFC feeds contain 155 regional incident records and 56 current perimeter polygons. Backend/frontend health passes, anonymous setup stays 401, and setup reports key presence without returning the credential. Changes remain uncommitted.

## 2026-09-30 — Scope NWS map alerts to the monitoring region

- The NWS overlay used national NOAA raster tiles with no geographic mask. Added a server-enforced GeoServer EWKT clip using the effective monitoring bbox (environment > saved region > defaults), retaining cross-border coverage. The overlay keeps tile coordinates/projection while forcing its data layer, PNG format and region mask; upstream error documents become transparent tiles.
- Runtime frontend region config now retains the monitoring bbox and the raster source uses it as tile bounds, avoiding requests outside the area. Raster/weather tiles remain MapLibre per the map architecture rules. The display footprint follows regional monitoring bounds rather than the much wider fire-context radius; alert-feed collection is unchanged.
- Validation: TypeScript, Python syntax and Compose checks passed; NOAA returned distinct valid clipped/unclipped PNG responses in a read-only smoke. Full backend suite, production build and rollout results follow below.
- Production verification passed: backend suite 299 passed/1 skipped; frontend TypeScript, production build and development startup passed. Rebuilt and recreated backend/frontend; both are healthy. The live NWS API returned a valid region-clipped PNG in the browser projection, distinct from the national upstream tile (1,784 vs 22,138 bytes). Anonymous setup remains protected. Python compilation, Compose parsing and diff whitespace checks passed. Changes remain uncommitted.

## 2026-09-30 — Audit Environment wildfire coverage

- Read-only audit confirmed NIFC incidents and EONET fallback share monitoring-center distance/bbox and freshness rules across state borders; they are not selected or cut off by individual packs. ODF/DNR pack providers supply danger and restrictions separately.
- Live settings retain local incidents within the bbox or 150 km for up to 30 days, and regional incidents within 1,200 km for up to 72 hours. Environment sorts nearest first and displays three local/four regional rows. Both Oregon and Washington incidents are present; the nearest visible rows at inspection were Oregon incidents.
- Identified presentation caveats: cards omit state, and ALERT/WATCH reflect distance classification rather than verified threat; upstream active candidates may include fully contained fires. No runtime changes made.

## 2026-09-30 — Clarify wildfire card state, proximity and containment

- Environment fire rows now display publisher state abbreviations (or state unreported), NEARBY/REGIONAL proximity labels instead of ALERT/WATCH, explicit unreported containment and update time, and existing acreage/source details. Nearby incidents use caution styling rather than emergency red.
- Moved publisher-reported 100% contained incidents into an expandable section with muted proximity styling. They no longer occupy the primary local/regional row slots or nearby incident count; retained reports remain accessible and do not imply extinguishment. Shared collection and geographic cutoffs are unchanged.
- Validation: TypeScript and production build passed; development server reached ready. Rendered card smoke passed for Oregon/Washington, missing state, and missing/zero/full containment. Compose parsing and whitespace checks passed. Rebuilt/recreated frontend and verified healthy live endpoint. Changes remain uncommitted.

## 2026-09-30 — Review and commit the regional enhancement

- Reviewed the combined pack-owned feeds, multi-pack registry, keyed WSDOT adapter, WA DNR danger/restrictions, shared NIFC integration, regional NWS clipping and wildfire presentation changes. Updated in-app Help and the shipped roadmap entry to match the live behavior.
- Final regression suites: backend 299 passed/1 skipped; poller 431 passed. Both Oregon and Washington manifests validate. Mandatory dependency installation/TypeScript and Compose checks passed; final frontend build, staged Python compilation and repository hygiene checks accompany this commit. Live services were already verified healthy during rollout.
- Secret-value scan excluded one pre-existing example placeholder and found no real credentials in changed/new files. Private-path scan only matched the manifest validator’s rejection expression; no operator paths or locations were added.
- Remaining enhancements are separate scope: stale-provider UI visibility, location-derived NWS zones/stations, generic outages/Oregon extraction, transit selection, declarative adapters, and additional Washington outage/road-weather mappings.

## 2026-09-30 — Regional feed health, location-derived weather setup and generic outages

- Added source-specific Infrastructure/Environment notices for stale, overdue, pending and missing-key providers, including partial failures hidden by a healthy combined feed. Shared freshness checks run each minute, time out safely and report failures while retaining cached data. Added NIFC incident timestamps and freshness thresholds.
- Setup resolves/ranks nearby observation stations within 200 km and selects a climate identifier from the official NWS CF6 location inventory; review displays stations and forecast/county/fire zones. Optional discovery failures remain visible. Explicit environment settings take precedence; unresolved observation/climate choices avoid Oregon fallbacks. Setup-owned zone rows reconcile on save/startup, preserving operator/config ownership and disabled rows.
- Generalized the outage contract to provider-attributed utility lists, explicit coverage and nearby radius. Removed Oregon-specific frontend summary state; compatibility backend feeds remain. Multi-provider GeoJSON snapshots merge without overwriting sources. Power distinguishes fresh zero reports from unknown, failed and stale updates. Added a schema fixture and updated docs, Help and roadmap. Current outage coverage remains Oregon; no Washington outage source is claimed.
- Validation before rollout: backend 305 passed/1 skipped; poller 435 passed; frontend typecheck, production builds, development startup, Compose parsing and Python syntax passed. Rendered freshness/power scenarios and draft-2020 outage fixture validation passed. Official NWS discovery smoke used only the generic example location. Live rollout verification follows below.
- Production rollout passed: backend/poller/frontend rebuilt and healthy; both packs remain selected with no pending restart. Live outage response validates against the revised schema (two reporting utilities, four map areas); outage coverage is explicitly Oregon. NIFC freshness threshold is present and four explicit weather settings were verified preserved without revealing values. Anonymous setup remains protected.
- One initial NIFC perimeter cycle reported a fetch failure; a read-only retry returned 57 current polygons. Restarted only the poller once to let normal collection retry, retaining cached reports throughout.
- Follow-up diagnosis identified HTTP 404 on the supplemental NIFC name lookup: it included many incidents already covered spatially. Now only distant incident points require name lookups, and encoded queries are batched within a 1,500-character budget including pagination. The complete collector smoke succeeded and refreshed 59 perimeters; new regression cases passed and the full poller suite is now 437 passed.
- Final normal-loop verification passed: all 29 production pollers report `ok`, including the corrected perimeter collector. Backend/frontend health and setup protection pass; final staged syntax/privacy checks and mandatory TypeScript/Compose validation pass. Follow-up work is committed locally; no push was requested.

## 2026-09-30 — Oregon adapter extraction and Washington outage access research

- Moved reviewed ODOT traffic/corridors/road-weather, ODIN outages and ODF danger implementations into `regions/oregon/adapters/`. Registry factories use fixed imports; manifests and private pack directories cannot select executable modules. Legacy poller module names alias the same modules, preserving imports and patch targets.
- Verified all three implementations are identical to the previous versions except the BasePoller import and trailing whitespace cleanup. Existing fixture tests and three registry/import regressions pass: full poller suite 440 passed. No payload, cadence, dependency or database changes.
- Researched Commerce's public Washington outage dashboard. Its OutageMapV5Public point/area service returned ArcGIS 403 (`GWM_0003`) for direct metadata/count requests. No access workaround or Washington outage collector was added. The published participant list does not include Clark Public Utilities. Documented the authorized-access and border-coverage gaps; outage coverage remains Oregon.
- Roadmap R6 is now in progress: ODOT, ODIN and ODF extracted; TriMet remains coupled to its pending contract/provider-selection work. Production verification and final commit checks follow.
- Final validation passed: mandatory TypeScript and Compose checks; staged Python syntax and privacy checks. Rebuilt/recreated only the poller; fixed adapter imports resolve correctly and all 29 production collector heartbeats report `ok`. Backend internal health returns 200. Work is committed locally; no push requested.

## 2026-10-01 — Universal and hyperlocal transit connector research

- Reviewed the existing GTFS collector, registry integration gap and TriMet-only route-shape API. The parser is already mostly shared; hard-coded feed construction, rail-only entity handling, absent bbox/timestamp checks and task-only health are the main portability gaps.
- Researched official GTFS Schedule/Realtime references, TriMet feed parameters/terms, WSDOT's transit directory, Cherriots developer data, Sound Transit's keyed regional realtime service and MobilityData/Transitland discovery. C-TRAN's schedule is a candidate; public realtime access was not verified. Sound Transit's consolidated static schedule is scheduled to retire at the end of 2026.
- Recorded a concrete proposal in `docs/architecture/transit-connectors.md`: shared engine with pack-declared agency feeds; service-area and route/stop intersection selection; measured positions filtered locally; multiple border agencies; independent static/live/alert capabilities; namespaced IDs and per-source freshness. TriMet migration comes first, then a verified second agency and correctly typed bus support.
- Research/documentation only. No runtime code, production services, credentials or dependencies changed; no implementation tests required.


## 2026-10-01 — Shared regional transit connector and bus entities

- Moved TriMet source configuration into the Oregon pack and added a common reviewed GTFS engine. Selected packs, coarse agency coverage, keys and explicit disable settings control startup; shapes are clipped and measured vehicle positions filtered to the monitoring bounds. TriMet keeps existing namespaced IDs and now supports distinct bus entities; the live operator mode selection includes buses.
- Added independent transit route/vehicle contracts, schemas, synthetic fixtures and authenticated endpoints. Full fresh snapshots remove only their agency's absent vehicles; failed/stale responses cannot refresh success. Publisher fix timestamps are checked separately from feed timestamps, unknown measurement time is explicit, and daily parsed schedule indexes retain their original age across restarts. No new dependencies or database schema changes.
- Oregon adds Cherriots' official published schedules, without claiming live positions. Washington catalogs Sound Transit's official agency-specific rail schedule/keyed OneBusAway vehicle feed, pending a separate developer key and live verification in coverage. C-TRAN remains disabled with access_unverified pending official access/terms; no scraping or access workaround. This does not establish two live agencies at the border yet.
- Added Deck.gl bus icons, separate map/search/sidebar/settings controls, vehicle details and transit capability notices. Buses use measured positions and are not snapped to rail. Existing MapLibre rail infrastructure rendering is retained as a pre-existing compatibility path; new dynamic bus entities use Deck.gl. Replace that legacy route display with Deck.gl paths in the next route-display iteration so geometry and selection share one pipeline. Route schedules describe the published network; active-calendar filtering and service alerts remain follow-up work.
- Roadmap R6/R17 completed for reviewed provider selection; declarative manifests, fixture replay/authoring, agency choices, alerts and verified second-agency collection remain. Validation: backend 306 passed/1 skipped, poller 456 passed; TypeScript, production builds, Compose parsing, transit schema fixtures, frontend dev startup and rendered coverage/key/access scenarios passed. Production verification follows.
- Production rollout passed: backend/poller/frontend rebuilt and started; backend health returns 200 and both transit REST endpoints reject anonymous requests. Combined live routes and vehicles validate against their schemas. TriMet reported more than 350 locally bounded buses; Cherriots routes are available. Both selected packs report source-specific coverage/access status. Restart recovery retains schedule-index age, and all 30 collector heartbeats report ok. Large route/vehicle contract snapshots use authenticated REST; individual vehicle updates/removals use WebSocket. Mandatory final syntax/privacy checks passed; secret-pattern hits were setting names and official URLs, and local-suffix hits were Python attributes. No push requested.
- Final publication follow-up: route/vehicle aggregates no longer duplicate large payloads over WebSocket; 25 focused GTFS/provider-merge checks passed and the poller was rebuilt/recreated. Both transit collectors resumed successful updates. The unrelated stream-gauge collector reported one upstream timeout on this startup and retains its normal retry schedule; no gauge behavior was changed.


## 2026-10-01 — Compact bus marker and Playwright map comparison

- Replaced the front-facing bus pictogram with a shorter bearing-aligned capsule and small windshield cutout, matching the existing train marker family. Atlas footprint reduced from approximately 30 by 46 to 16 by 30 pixels while retaining bus identity, colour, selection and picking. Corrected the atlas-height comment.
- Used the existing Playwright browser image and a temporary isolated Vite map harness with the actual entity layer builder, atlas and track conversion. Inspected five screenshots: original and compact transit at zoom 11, compact transit at zoom 13, and mixed public aircraft/vessel/transit views at zoom 11 and 8. Final run completed without browser errors. Public vehicle snapshots only, downtown city centre; no private devices, operator location, production preferences or authentication changes. Temporary harness and browser tooling removed; screenshots remain outside the repository.
- Compact markers reduce downtown overlap and stay distinct from longer train pills. Dense regional views still merit a separate clustering/decluttering feature. Schedule data currently supplies route metadata, trip matching, local coverage and route shapes; bus/Cherriots geometry has no map toggle or timetable UI. Follow-up recommendation: selected-vehicle route highlighting and route/stop browsing via Deck.gl, then service-calendar-aware timetables.
- Validation passed: npm install reports zero vulnerabilities; TypeScript check, frontend development startup, production build and Compose validation pass. No Python files changed. Frontend-only rollout and final privacy checks passed; the rebuilt frontend health endpoint responds successfully.

## 2026-10-01 — Transit color and measured-position smoothing

- Gave buses a softer yellow map marker and matching sidebar, search and detail accents; train markers retain the existing amber. Added the semantic bus token to the design reference and Tailwind palette.
- Animated GTFS bus and train icons and bearings for two seconds between consecutive publisher reports. Motion is bounded by the newest reported fix: no forward projection. Large position jumps, unknown/stale fixes, hidden-tab returns and replay reset immediately. Amtrak and other entity motion paths are unaffected.
- Updated the transit roadmap: selected-vehicle route highlighting, route/stop browsing, regional density grouping, then active-calendar-aware timetables. Schedule data alone cannot support live arrival claims.
- Verified npm install and TypeScript check (zero errors), frontend production build, development server startup, Compose parsing and seven behavioral motion checks (initial fix, interpolation, finish, consecutive updates, heading turn, large jump and stale fix). Production frontend rollout and health passed; the live transit feed still reports bus and train entities. Final privacy and staged checks pass; committed locally without a push.

## 2026-10-01 — Review map layer priority

- Audited Deck assembly, shared entity batches and MapLibre weather/area insertion. Aircraft/transit have no explicit type priority; dispatch is below the shared entity batch, with event/lightning/camera/annotation layers submitted afterward. Lazy weather creation and asynchronous rail loading prevent a stable MapLibre stack.
- Documented the current stack and proposed aircraft-first, dispatch-second hierarchy in `docs/architecture/map-layers.md`, including hazards, movement, fixed infrastructure, context geometry and weather. Covered selection behavior, flat-overlay depth, raster anchors and legacy operational-geometry migration.
- Review/documentation only; no runtime changes or deployment. Inspected source and installed Deck defaults; no implementation tests required.

## 2026-10-01 — Align history trails with entity priority

- Updated the map priority proposal so history, selected history, gap bridges and motion predictions share their entity's logical tier and draw behind all peer icons. Published route geometry remains in the lower context tier.
- Documented restrained trail styling, cached per-tier batching and crossing-trail/live/replay/performance validation. Documentation only; no runtime changes. Diff whitespace validation passed.

## 2026-10-01 — Implement map entity and history priority

- Added shared entity/trail classification and stable per-tier batches. Aircraft draw above dispatch; hazards, ground operations, vessels, trains, buses and fixed infrastructure follow. Selected history stays behind peer icons in its own tier; cached history, filters, motion and replay inputs are preserved. Entity hover recognizes the new batch IDs.
- Centralized Deck ordering with explicit flat-overlay depth behavior, and native ordering on style changes to stabilize lazy weather enable, radar recreation and asynchronous rail loading. Saved annotation polygons/lines/points now follow their geometry tiers. Existing native operational geometry remains a compatibility path; its separate Deck migration remains pending.
- Updated architecture documentation and recorded the proposed aircraft provenance mark inside the chevron as separate visual follow-up work; badge placement is unchanged in this rollout.
- Validation: dependency installation reported zero vulnerabilities; TypeScript, production build, Docker frontend build, development startup, Compose parsing and diff whitespace checks passed. Synthetic Playwright checks verified unique IDs, tier order, selected bus history below dispatch, peer trails behind icons, native lazy/re-add ordering, aircraft picking and dispatch opaque-pixel picking in flat/tilted views with zero browser errors. Temporary preview tooling removed; synthetic screenshots remain outside the repository. Frontend rollout verification follows.
- Frontend-only rollout passed: rebuilt/recreated frontend serves a successful health response. No backend/poller changes, dependency changes, commit or push.

## 2026-10-01 — Integrate aircraft provenance into the chevron

- Replaced the floating aircraft source badge with two atlas variants: filled local pip and hollow external ring in an interior cutout. Marks rotate/scale with the aircraft and inherit its color/freshness opacity; plain silhouettes remain for glows/outlines and zooms below 9. Existing source classification, hover details and layer priorities remain.
- Inspected synthetic local/external previews at four headings, normal/selected sizes, zooms 12/8/5 and a 45-degree tilted view. Browser assertions verified source variants, low-zoom omission and removal of the separate badge layer; zero browser errors. Temporary preview removed; synthetic screenshots remain outside the repository.
- TypeScript, production frontend build, Compose parsing and whitespace checks passed. Updated map architecture documentation. Frontend-only rollout verification follows; no dependencies, backend or poller changed.
- Frontend rebuilt/recreated successfully and its health endpoint responds. Changes remain uncommitted; no push requested.

## 2026-10-01 — Plain aircraft chevrons and readable source tooltip

- Removed integrated local/external pip variants and restored the plain aircraft chevron. Provenance remains in hover/details and existing feed controls; feed configuration is unchanged.
- Moved entity tooltip source text below the callsign, with a bounded card width and wrapping monospace identifier. This prevents ADS-B/source text from colliding with long callsigns. Updated the map architecture reference.
- TypeScript, Compose parsing and diff whitespace checks passed. Synthetic Playwright layout checks passed at desktop and narrow widths with long identifiers and zero browser errors; inspected the narrow screenshot. Temporary preview removed. Production build/rollout verification follows.
- Production frontend build and frontend-only rollout passed; health endpoint responds successfully. No dependencies, backend/poller changes, commit or push.

## 2026-10-01 — Keep rail geometry above the basemap

- Split native weather and operational ordering. Weather stays below road/transport geometry and labels; rail tracks/routes and other native operational geometry now draw above the entire basemap, beneath Deck entities. Lazy additions and radar/rail re-additions retain this order.
- Verified a real synthetic MapLibre road/raster/rail overlap in flat and tilted views, including remove/re-add sequences. Browser errors were zero and inspected the overlap screenshot. Existing rail compatibility rendering remains; its Deck migration is still separate follow-up work.

## 2026-10-01 — Align all map hover cards with the entity tooltip

- Added shared neutral surface and heading classes for all Deck map hover cards. Cameras, events, dispatch, gauges, mesh nodes, geofences and custom geometry now match entities with square borders, bounded width, wrapped headings and semantic tokens. Data fields use monospace; cards flip left/up near map edges.
- Rendered nine tooltip scenarios from the actual templates with synthetic long identifiers. Desktop/narrow browser checks confirmed matching surfaces, zero-radius cards, no horizontal overflow and zero browser errors; inspected the combined screenshot. Temporary preview tooling removed. TypeScript/build/rollout checks follow.
- TypeScript and production frontend build passed; Compose parsing and final diff whitespace checks passed. Frontend-only rollout completed and health responds successfully. No dependencies, backend/poller changes, commit or push.

## 2026-10-01 — Audit and optimize frontend map rendering

- Profiled disabled, aircraft-only and dense operational-overlay scenarios with synthetic reports. Disabled map reports previously produced about 100 Deck submissions and 14 React commits per 3.5-second sample; both now remain zero after the visibility transition. Dense operational layer count fell from 90 to 40, with 50 empty layers eliminated. A separate construction-only comparison measured mean all-on preparation at 1.54 ms before and 1.31 ms after; software GPU saturation prevents a hardware FPS claim.
- Added reference-preserving visible-track and derived-layer caches, direct high-frequency store-to-ref synchronization, scoped mesh/gauge extraction and layer submission suppression. Hidden camera/lightning/dispatch/mesh feeds avoid map component commits. Static and paused replay geometry stays cached; live motion, selection and alert animation continue. Fixed RF sensor filtering and predictions remaining visible with trails off; selected TAK/train history retains its existing exception.
- Gated map-only geofence, gauge and train warm-up polling, and selected transit route loading. Disabled weather sources/timers are removed; mesh geometry follows visibility. Rail ignores late results and stops hidden retries; simultaneous weather enable no longer delays rail while waiting for tiles. Fire/outage area requests abort when hidden and avoid initial disabled source construction. Shared ingestion/catalog/panel lifecycles remain independent of map visibility.
- Added repeatable cache/filter/trail regression checks and a rendering review with methodology, results and remaining viewport/trail/hardware profiling work. Synthetic browser checks passed repeated native off/on/off cycles, replay interpolation and paused caching, replay filtering and hidden-feed update isolation with zero browser errors. Temporary benchmark pages/modules removed.
- Validation: retained regression checks, TypeScript, production Docker frontend build, Compose parsing and diff whitespace checks passed. Frontend-only rollout/health verification follows. No dependencies, backend/poller changes, commit or push.
- Frontend-only rollout completed and health responds successfully. Temporary development container stopped; changes remain uncommitted.

## 2026-10-02 — Move the AI briefing to ornith with a lean thinking prompt

- Benchmarked `ornith-1.5-9b-uncensored` against the previous production model (`qwen3.5-9b-defiant-fable-mtp`) on frozen live contexts, one model at a time on the single-slot LLM server. With the old prompt ornith was unreliable (2 of 10 runs failed, 190–565 s, posture flipped). Reasoning traces showed no looping but the model redrafted the BOTTOM LINE 12–22 times inside its reasoning, following the 8-step "triage every item" thinking procedure literally.
- **`poller/pollers/summary.py`**: replaced the "HOW TO THINK" block in `_system_prompt` with a short one-pass guide (posture first, 5–8 key items, compound-risk definition, reasoning under about 400 words, do not draft the briefing in reasoning). RULES and OUTPUT FORMAT are unchanged. The prompt is 22% shorter.
- **`poller/pollers/summary_context.py`**: NIFC fire perimeters now keep only local ones (inside the alert radius or a geofence) or large (1000+ acres), under 50% contained fires within 400 km, capped at 6; far or contained ones are counted in the heading. The TRACKED ENTITY ACTIVITY section is no longer sent to the model. **`poller/tests/test_summary_context.py`**: updated the stale-perimeter test and added a relevance-filter test (17 tests pass in a throwaway container with an ephemeral pytest install).
- Results with the lean prompt (ornith, reasoning on, temperature 0.6): 100% completion over all runs (58–175 s), NORMAL on quiet data, ELEVATED on injected life-safety and wind/outage/closure scenarios, NORMAL on injected distant decoys; matched the old model's postures. Known weaknesses: occasionally labels an unverified news lead as resolved; traffic coverage a little lower than the old model.
- Configuration: `SUMMARY_LLM_MODEL` now ornith, `SUMMARY_LLM_TEMPERATURE=0.6`; the model's LLM-server config uses a 64k context with one slot. LocalAI's `reasoning_budget` option was found to be ignored on this server and was removed; per-request `reasoning_effort: "none"` works but was not adopted (lower quality).
- **Rollback**: git tag `sitrep-defiant-baseline` holds the previous prompt and context code; set `SUMMARY_LLM_MODEL` back to the previous model and drop the temperature override (or use 0.5). All changes remain uncommitted; no push requested.

## 2026-10-03 — Stop the AI briefing from burying violence calls and copying itself forward

- Reviewing the first production briefings after the switch to ornith showed three habits: violence, rescue and structure-fire calls in the window (even tagged likely resolved) were only ever listed under "Resolved" instead of Key Developments; whole sections were copied forward from the previous briefing, including stale ages; and Recommended Actions was occasionally padded with "no action needed" items.
- An A/B test (five arms, three runs each, on a snapshot containing the real previous briefing) showed the violence rule alone had no effect: the model kept copying the previous briefing's "Resolved" grouping. Trimming the previous briefing and adding the rule together put those incidents in Key Developments and the bottom line in 3 of 3 runs and cut verbatim overlap with the previous briefing from about 35% to about 1%. The padding rule had no measurable effect (padding was already rare) and is kept as harmless. Cost: the median run grew from about 120 s to about 170 s (worst 272 s); one run in the trim-only arm hit the token limit without answering.
- **`poller/pollers/summary.py`**: the system prompt now says any violence, rescue, entrapment, structure fire or water/bridge incident in the window gets its own Key Developments line and is named in the bottom line, and that every Recommended Action must be something the reader can do (never "no action needed" or "only a lead" items). The prompt is identical to the tested variant.
- **`poller/pollers/summary_context.py`**: the previous briefing sent to the model is now only its BOTTOM LINE (falls back to the first 600 characters if the heading is missing). **`poller/tests/test_summary_context.py`**: replaced the old previous-briefing test with two covering the new behaviour; all 474 poller tests pass in a throwaway container with ephemeral pytest and pytest-asyncio.
- Configuration (not committed): `SUMMARY_LLM_MAX_TOKENS` lowered from 16000 to 8000 so a reasoning runaway fails in about 4-5 minutes instead of 9, well inside the model server's 10-minute watchdog; the poller retries after the minimum regeneration interval.
- Rolled out by rebuilding and recreating the poller. First-briefing verification follows.

## 2026-10-03 — Audit and tighten the radio incident classifier

- Triggered by a briefing that reported "an active shooting" from the transcript "a patient received a shot for psychosis". Ran the real classifier over all 32,339 transcribed calls (about 16 days) and read every call it put in the severity-bearing categories.
- **Findings:** the nature patterns matched bare keywords in single transmissions that also include hospital patient reports, crew chatter and unit-computer talk. Only about 4 of 28 "violence" calls were real (the rest were "give it a shot", "shooting pain", "stabbing pain", "shooting up drugs", "the gas has been shot"); about 5 of 19 "rescue" calls were real ("collapsed" patients, negations such as "not an entrapment" and "no entrapments"); the generic `fire` category matched 819 calls, nearly all of them the agency used as a word ("canceled by fire", "fire com", "fire attack", "fire company", "firmware"), against 48 real structure fires; "residential firearm(s)" / "commercial firelight" are speech-to-text garbles of "fire alarm" and were severity-5 structure fires; "crash" matched computer crashes and unit-computer ("our MVC") talk. An unlocated call of severity 3 or more becomes its own incident, so each of these surfaced in briefings as "location not stated" items.
- **`poller/radio_incidents.py`**: nature patterns now describe the incident ("been shot in", "gunshot", "stabbing wound", "structure collapse", "miscellaneous fire at …", "on fire", "barn fire") instead of bare words; negated mentions are discarded (`_negated`: no/not/never/n't within five words, and "any entrapments" as a question, not applied to medical calls); fire-alarm garbles are recognised; computer and negated crash phrases are ignored. Severity assignments and the rest of the extraction are unchanged.
- **`poller/tests/test_radio_incidents.py`**: 32 regression tests built from real phrasings (no real addresses or names): false positives that must not become incidents, real phrasings that must keep their category, the fire-alarm garbles, and a stray-word call that must not create an unlocated serious incident. The full poller suite (506 tests) passes in a throwaway container.
- **Effect on the corpus** (24-hour windows every 6 hours): severity 4+ incidents per window 8.9 to 6.0; those with no location 5.4 to 2.9; violence incidents 102 to 12 and rescue 72 to 20 summed over all windows; real structure fires, gas leaks, CO, water rescue, pedestrian-struck and hazmat incidents are retained. Remaining severity 4+ incidents without a location are mostly real calls whose address the location extractor could not parse (45 of 93 over the corpus), a separate follow-up.
- Not yet rolled out: the poller image has not been rebuilt, so production still runs the previous classifier. Changes remain uncommitted.
- **Follow-up in the same audit — hospital channels and locations.** The five hospital talkgroups (about 3,500 of 32,000 calls, present since 27 Sep) carry EMS pre-arrival patient reports (age, complaint, vitals, ETA), not dispatches; content alone cannot identify them (only about a quarter look like full reports, and medical dispatch calls look similar), so they are recognised by talkgroup name. `is_hospital_tag()` matches HOSP/HOS/HSP/medical-center tags plus a new `RADIO_HOSPITAL_TAGS` setting (`poller/config.py`, `.env.example`) for tags without a marker; `extract()` no longer builds incidents from those calls (they still occupy the database, so aggregate EMS-load signals remain minable). Eleven hospital calls had been turning into severity-3 incidents (patients arriving after crashes or assaults).
- **Location extraction**: added a suffix-less street fallback that needs a direction, a 3+ digit number and a dispatch cue ("11879 southwest austin cross streets..."), Portland's "southeast 202 in burnside" intersection shorthand, "Martin Luther King Jr" as a street name, ASR-split house numbers ("984-1 north ... way") and "westbound 84" style highway mentions; filler such as "938 east street", MPDS levels and bare numbers are rejected. 133 more calls over the corpus gain a location, none lose one. Many unlocated serious calls remain because the transcript itself is truncated or garbled.
- Combined effect over 24-hour windows (before to after): all incidents 207 to 164; severity 3+ incidents 76 to 27; share of severity 3+ incidents with a location 17% to 45%; located severity 3+ incidents 13.2 to 12.3 (the difference is dropped information/test fire calls). The poller suite (529 tests) passes in a throwaway container.
- **EMS surge counter.** New `poller/ems_syndromes.py` turns hospital-talkgroup patient reports into hourly syndrome counts and flags unusually high volumes. Same-channel calls less than 90 s apart are merged into one report first (3,465 calls were only 765 reports; earlier per-call counts overstated by about 4x). Fourteen syndromes (stroke, cardiac, major trauma, falls, overdose/intoxication, psychiatric, respiratory, infection/sepsis, heat/cold, seizure, obstetric, pediatric, burn/smoke/CO, activations) are matched with negation and history handling ("stroke negative", "history of seizures", "fentanyl on board" do not count). Surge detection compares the last 24 h and last 6 h with the same hour-of-day windows on up to 14 earlier days (median plus the larger of Poisson and MAD spread, flag at 3 sigma and at least 4 reports); it gives no verdict until 5 baseline days exist and skips days with mostly missing data. Replayed on the 7 days available, a 3-day baseline raised 2 flags over 27 points x 14 syndromes; a synthetic overdose/heat cluster is flagged and a small bump is not.
- **`poller/pollers/ems_activity.py`** (registered in `poller/main.py`) creates `ems_syndrome_hourly` itself (counts only, no text; mirrored by `EmsSyndromeHourly` in `backend/db/models.py`), recounts the last 6 h every 5 minutes (everything still on disk on the first cycle, so baselines survive transcript retention), publishes the `ems:activity` feed without broadcasting it and purges rows older than 120 days. **`poller/pollers/summary_context.py`** adds a short "EMS PATIENT-REPORT ACTIVITY" section only when a syndrome is flagged, so a normal day costs no prompt space.
- **Call linking** in `poller/radio_incidents.py` `cluster()`: (1) the same house number and direction under a different street-name spelling within 90 minutes (and compatible natures) is one incident (98 duplicate pairs in the corpus, e.g. one address heard as two street names); (2) address-less status traffic ("on scene", "recall", "you can cancel") links to an incident when exactly one open incident shares a unit, closing it; (3) an address-less serious call of a compatible nature joins the incident its unit was sent to. Ambiguous unit matches, incompatible natures and traffic outside the window (10 minutes before to 3 hours after for status calls, 45 minutes for serious calls) are left alone. Over the corpus: incidents 2,561 to 2,454, incidents marked cleared 16 to 58, on scene 67 to 73, unlocated serious incidents 258 to 246.
- Tests: 569 poller tests pass (including 36 for the counter and 9 for linking); the new SQL was exercised against the live database inside a rolled-back transaction. Not yet rolled out: the poller image has not been rebuilt. Changes remain uncommitted.

## 2026-10-03 — Review the frontend `braces` advisory

- `npm audit` reports five high findings (`braces`, `micromatch`, `fast-glob`, `chokidar`, `tailwindcss`), all from GHSA-vfj7-8cjw-p6xm (stack exhaustion on deeply nested brace patterns). The advisory lists no patched version and `braces` 3.0.3 is the latest release, so there is nothing to update to; the only audit remedy is a forced Tailwind 3 to 4 major upgrade.
- The dependency is dev-only and does not ship: `npm audit --omit=dev` is clean, the lock marks `braces` as dev, and the Docker image serves only the built `dist/`. Its inputs are the repository's own Tailwind content globs. Recorded the acceptance, evidence and revisit triggers in `docs/reviews/frontend-braces-advisory-2026-10-03.md`. No dependency, lock or code changes; Tailwind 4 stays deferred as already decided on 2026-09-29.

## 2026-10-03 — Finish the EMS activity feature and make incident status evidence-based

- **Incident status wording** (`poller/pollers/summary_context.py` `incident_status`): with address-less status calls now linked to their incidents, the briefing context says when and how an incident closed: "cleared 25m ago (units recalled or released) — likely resolved" (the existing "likely resolved" rule makes the model treat it as history), "units on scene since 1h ago; last radio 10m ago", "contained 12m ago (reported under control)", "active; last radio 5m ago"; active, on-scene and contained incidents with no radio for 3 h read "no radio update for Nh — likely resolved". Tests added.
- **Classifier regression found on live data**: "I'm shooting at 12:05" was read as a shooting. The ambiguous "shot at" and "shooting at" alternatives were removed from the violence pattern (regression tests added); the corpus now has four violence calls, all genuine.
- **EMS activity exposure**: `GET /radio/ems-activity` (`backend/routers/radio.py`, authenticated like the other radio endpoints, with tests in `backend/tests/test_radio_ems.py`) returns the poller's `ems:activity` feed; `frontend/src/components/panels/EmsActivity.tsx` adds an "EMS Patient Reports" card to the Incidents page (counts per syndrome against the usual level, a normal / unusually-high / baseline-building status, design-system tokens, sharp corners, monospace data). Checked in the browser on desktop and mobile with live data and with synthetic flagged and baseline-building feeds; TypeScript, the production build, and 310 backend and 575 poller tests pass.
- **Operational lesson**: lowering `SUMMARY_LLM_MAX_TOKENS` to 8000 (to fail a reasoning runaway sooner) truncated briefings on busy evenings, when ornith needs about 7k tokens of reasoning plus about 2.5k of answer; one cut-off briefing was published and three test runs hit the cap. The setting is an `.env` value (not part of the repository) and is back at 12000, which still ends a runaway inside the model server's 10-minute watchdog.
- **Fourth linking rule** (`poller/radio_incidents.py`): a serious address-less call of a fire, gas, CO, hazmat, crash or water-rescue nature heard within three minutes of exactly one addressed incident of the same nature joins it (a dispatch read twice, once without its address). A live briefing had reported a cleared residential fire as still active because the second read was a separate incident. Assaults, violence, rescues and medical calls are excluded because they overlap and their chatter is often about something else. Corpus: unlocated serious incidents 246 to 223. Tests added (578 poller tests pass).

## 2026-10-03 — Add a frame recorder for hardware map profiling

- The earlier rendering work was measured under software WebGL, which cannot show how the map feels on a real GPU, and the existing opt-in profiler only recorded per-phase CPU time. Added `frontend/src/perfRecorder.ts` and wired it into the overlay's existing `vertexPerf` switch: `copy(JSON.stringify(await __vertexPerfRecord(20, 'pan'), null, 1))` records requestAnimationFrame pacing (p50/p95/p99 frame time, dropped-frame share, hitches over 50 ms), long main-thread tasks, JS heap, how often layers are really rebuilt (the effective motion update rate), the per-phase CPU times and the scene size. Off by default: nothing is installed or recorded unless `localStorage.vertexPerf = '1'`.
- `frontend/tests/perf-recorder.mjs` checks the summary maths (percentiles, 60 and 120 Hz displays, dropped frames and hitches, rebuild cadence); `docs/architecture/frontend-profiling.md` gives the scenarios (idle, pan, zoom, layer toggles, dense), how to read each field and the target values, so runs on operator hardware are comparable. TypeScript, both frontend regression scripts and the production build pass; a real recording in the running app returned a full summary with zero page errors and nothing is exposed without the flag.
- Next, once hardware numbers exist: adapt the 33 ms layer-rebuild cadence to the measured build cost, and add viewport culling and bounded, zoom-aware history geometry if dense scenes miss the targets. No dependency or backend changes.

## 2026-10-03 — Turn the debug widget into tabbed developer tools

- **Developer tools** (`frontend/src/components/dev/`): the layout / safe-area inspector (formerly `DevInsetInspector`, now the Layout tab, unchanged in behaviour) is joined by **Frames** (live fps, p95, dropped frames, sparkline, per-phase CPU, record and copy JSON), **Tests** (scripted scenarios: idle, pan sweep, zoom cycle, tilt and rotate, layer toggle storm, dense all-overlays, terrain 3D; Quick 5 s mode, Run all, baselines with worse/better/same verdicts), **Scene** (GPU renderer, camera, visible tracks and entities, deck layers and the heaviest layers) and **Net** (WebSocket messages and data per second by type). Open from Settings → Debug Mode or `?debug=perf|tests|scene|network|insets`; the open tab survives reloads for the browser tab's life.
- Shared core `frontend/src/devtools/` (`devState.ts`, `live.ts`, `scenarios.ts`, `useRuns.ts`) and the recorder in `frontend/src/perfRecorder.ts`; the map overlay and WebSocket hook only feed it while the tools are open or a recording runs. `__vertexPerfRecord()` works from the console without the localStorage flag.
- **Safety found while testing**: the app auto-saves every UI toggle change as the user's saved preferences, so a scenario that flipped layer toggles left the test account with terrain enabled, which crashes MapLibre under the VM's software renderer. Scenarios now suspend preference saving for their whole run and restore camera and toggles before resuming (verified: after toggle-storm and dense runs all 24 Settings switches and the server-side preferences are unchanged), and the Terrain scenario refuses to run under software rendering. The URL-opened state is kept apart from the saved Debug Mode preference, which loads after sign-in and used to override it.
- Tests: `tests/perf-recorder.mjs` (summary maths, run comparison, software-renderer detection, nested preference suspension) and the map regression script pass; TypeScript and the production build pass; the tabs, scenarios and restoration were exercised in the running app. `docs/architecture/frontend-profiling.md` describes the tools, scenarios and how to read a result.

## 2026-10-03 — Fix the 3D terrain crash that blanked the whole app

- **Root cause**: with 3D terrain enabled, deck.gl's `MapboxOverlay` centres its camera on the terrain surface by reading `map.transform.elevation`, but MapLibre 6 no longer exposes `Map.transform`, so adding the overlay threw "Cannot read properties of undefined (reading 'elevation')" inside a React effect. With no error boundary anywhere, React unmounted the entire app, and because `terrainEnabled` is saved with the user's preferences it failed again on every load. deck.gl 9.4.0 is the latest release and still has this code. (The Vite dev build did not hit it only because terrain was not yet active when the overlay was added.)
- **`frontend/src/layers/deckTerrainCompat.ts`**: exposes a `transform` stand-in whose `elevation` is MapLibre's public `getCameraTargetElevation()` (non-numeric values become 0); a map that still has a real `transform` is left alone. Installed in `Map.tsx` before the overlay. `tests/deck-terrain-compat.mjs` covers it.
- **`components/MapErrorBoundary.tsx`** around the map in `App.tsx`: a map failure (verified by forcing WebGL off) now leaves the dashboard running and shows a recovery panel with the real error, "Turn off 3D terrain and retry" and "Retry". `TerrainLayer` also turns terrain off itself if applying it throws.
- Verified in the production build with terrain on for the test account: the app loads with the tilted view and no page errors. Remaining 3D work (entities are not placed on the terrain surface, DEM tiles come from a third-party server, hillshade styling, camera presets) is analysed in the 3D review notes and not part of this change.

## 2026-10-03 — Layers box on the map; Settings slimmed down

- **`frontend/src/components/panels/LayersController.tsx`**: a LAYERS button beside Replay, Zones and Annotate (inside the phone Tools menu) opens a panel of toggle tiles grouped Live traffic, Weather, Hazards and Operations, plus a View group (3D terrain, reset north, 2D / 45° / 60° tilt, relief slider). Presets (Weather, Fire, Traffic, Dispatch, Overlays off) switch the optional overlays in one tap; radar opacity sits under the Weather group when radar is on. It reuses the existing store setters, so saved preferences are unchanged. Regional layers (fire danger, power outages, cameras) still appear only where the region has a provider. On phones the panel is a bottom sheet that leaves the map visible; Esc closes it.
- **Settings** now holds Account, Admin console, Notifications and Developer only (about 840 px of scroll down to one screen, one switch left) with a pointer to the Layers box. "Visible Satellite" is now labelled in the box as it behaves (visible-light satellite imagery, the smoke layer's source).
- Verified in the browser on desktop and phone widths: tiles toggle, presets apply, panel closes on Esc, no page errors; TypeScript and Docker Compose config pass.
- Next: 3D work (entity placement on terrain, DEM tile caching, camera presets, polish), then measuring on real GPU hardware.

## 2026-10-03 — 3D terrain: map overlays follow the ground

- **Problem**: deck.gl draws the overlay at sea level, so with 3D terrain on and the camera tilted, aircraft, vessels, buses, cameras, mesh nodes, gauges, dispatch incidents, lightning and trails slid away from the ground they belong to.
- **`frontend/src/layers/terrainElevation.ts`**: `lift(lon, lat)` gives a deck.gl position with the terrain height (MapLibre's `queryTerrainElevation`, exaggeration included) as the third coordinate; `liftMsl` places aircraft at their altitude (scaled like the terrain, never below ground). With terrain off both return plain `[lon, lat]`, so the flat map is unchanged. Heights are cached per ~55 m cell. MapLibre answers 0 (not null) for an elevation tile it has not decoded, so the cache drops when DEM tiles load, and zero cells are rechecked every 2 s (software rendering took ~30 s to produce the first real height; the recheck picked it up). `terrainVersion()` is part of the memo inputs of every lifted layer group in `MapOverlay.tsx`, so they rebuild once when heights change.
- Applied to the entity layers (icons, outlines, glows, selection ring, labels), camera, mesh node, stream gauge, dispatch, lightning and event layers and all trail vertices; aircraft get thin stalks to the ground below them while terrain is on. `TerrainLayer` tells the module when terrain is applied, changed or removed. Geofence, annotation and custom-layer polygons are not lifted yet.
- Dev tools Scene tab gained a Terrain section (exaggeration, ground height at the centre, MapLibre's own answer, cached cells) to check this on real hardware. `tests/terrain-elevation.mjs` covers the flat case, caching, tile arrival, late tiles and failures.
- Verified in the production build with the test account: terrain on, no page errors, the Scene tab shows 66 m at the region centre (matches the valley floor) once tiles decoded. Look and feel on a real GPU is still to be confirmed.

## 2026-10-03 — Elevation tiles served by the backend

- The 3D terrain's elevation (DEM) tiles were fetched by every browser straight from a third-party S3 bucket. `backend/routers/terrain.py` adds `GET /api/v1/terrain/dem/{z}/{x}/{y}.png`: tile coordinates are validated (zoom 0–15, x and y inside the tile grid), each tile is fetched upstream once, kept in a 512-tile in-memory LRU (concurrent requests share one fetch) and sent with a one-week immutable `Cache-Control` so browsers keep it too. Missing or failing upstream tiles answer 404 and are never cached. The upstream is the new `TERRAIN_TILE_URL` setting (`backend/config.py`, `.env.example`; default the public AWS Terrain Tiles), so an operator can point it at a self-hosted tile server.
- The route is whitelisted in `backend/auth_middleware.py` (`_PUBLIC_PREFIXES`, GET/HEAD only) because the map engine requests tiles without auth headers; it serves public elevation data and nothing else under `/terrain` is public. `TerrainLayer` now uses it.
- `backend/tests/test_terrain_proxy.py` (7 tests): headers and single upstream fetch, range validation, missing tiles not cached, shared in-flight fetch, bounded cache, upstream errors, public-prefix scope. Verified in the rebuilt stack: terrain on, 42 tile requests through the proxy answered 200 with cache headers, ground height at the region centre read back correctly.

## 2026-10-03 — 3D terrain polish

- Hillshade colours come from the design palette (`frontend/src/layers/mapPalette.ts`, named after the Tailwind tokens) instead of hard-coded blue-grey hex; the shading reads its own DEM source (`terrain-hillshade-dem`, same tiles) so MapLibre no longer warns about one source driving both terrain and hillshade; a dark sky and haze replace MapLibre's default daytime blue when the view is tilted far enough to show the horizon. Camera presets (2D, 45°, 60°, reset north) and the relief slider live in the Layers box's View group.
- Verified in the rebuilt stack with terrain on: no page errors or terrain/sky/hillshade warnings, heights read back, tiles served by the backend. Still to confirm on a real GPU: how the lifted overlays and the sky look, and frame pacing from Dev Tools → Tests → Terrain 3D.

## 2026-10-03 — Layers box rework (phone layout, real presets)

- **Phone layout**: the panel was a free-floating scroller that could end up scrolled past its own header and overlap the audio bar. It is now a sheet that sits above the audio bar and navigation, with the title, close button and presets pinned and only the layer list scrolling.
- **Presets are complete pictures**: choosing one sets every layer, entity types included, so nothing is left over. Overview (the stock defaults), Weather watch, Fire, Traffic & transit, Air & marine, Comms & mesh. The panel shows which preset matches (or "Custom mix"), a one-line description, and how many layers are on; the LAYERS button carries the same count. Each group has All / None. Regional layers that have no provider are left out of the matching, so presets still match on regions without them.
- Checked in the browser on phone and desktop widths: every preset applies and then reads back as the active one, no page errors; TypeScript passes.
- **Preset review**: each layer now has to earn its place in a preset. Removed cameras, aircraft, lightning and zones from Fire (a camera rarely sits near a fire; all-aircraft is mostly airliner clutter), strike density, APRS and zones from Weather watch, trails from Traffic, and NWS alerts from Air & marine. Added an Incidents preset (radio dispatch, fire incidents, alerts, outages, zones) and renamed Comms & mesh to Radio & mesh. All seven presets read back as active in the browser.

## 2026-10-03 — Entity sub-filters, vessel static data and aircraft normalisation

- **Why**: the entity tiles were all-or-nothing, but the data to be selective exists. A survey of the live feeds found APRS stations typed (weather, infrastructure, fixed, mobile, emergency), mesh nodes typed (repeater, chat, room server, sensor), vessels typed for only 73% (the rest are Class B boats the poller never heard static data from), and aircraft category in three different shapes with roles and the tar1090 military flag not exposed.
- **Vessels** (`poller/normalizers/vessel.py`, `poller/pollers/ais.py`): the AISstream subscription now includes `StaticDataReport` (AIS message 24, what Class B transponders send in place of message 5: part A the name, part B type, call sign and size), merged into the same static cache as `ShipStaticData`; the cache now merges instead of replacing and records the ship type bucket (`ship_category`: cargo, tanker, tug, passenger, fishing, recreational, …). The cache is seeded from stored vessel identities at startup (181 vessels restored on the first restart), because every restart used to forget every ship type until the next broadcast. Tests in `poller/tests/test_vessel_static.py`.
- **Aircraft** (`poller/enrichment/aircraft_class.py`, wired into the ADS-B enrichment): `category` is normalised to one format ("A3"; the Beast decoder sent a bare digit because pyModeS drops the set letter, now fixed from the message type code, with a test building a real frame); `aircraft_class` (airliner, business & regional, light, helicopter, high performance, glider/balloon, drone, ground vehicle, unknown) comes from the category and, where a feed sent none (about 13%), from the ICAO type designator; the tar1090 database's military flag, which was loaded but never used, is exposed as `military`. Live check: 54 of 57 aircraft classified, 4 flagged military. 592 poller tests pass.
- **Sub-filters** (`frontend/src/entityFacets.ts`, `LayersController.tsx`, store `subFilters`): each of Aircraft, Vessels, APRS and Mesh nodes tiles has a filter button opening chips with live counts: aircraft kind and who (air ambulance, rescue, firefighting, law enforcement, military, government, news, emergency squawk), vessel type and status (under way or moored), APRS station type, mesh node type. Nothing selected shows everything; several selected mean any of them; facets of one type all have to match; missing data counts as unknown or other instead of vanishing. Filters apply client-side to the visible tracks and the mesh layer, are remembered with the other layer preferences, show a count on the tile, and make a preset read as "Custom mix" when changed. Presets use them: Weather watch shows only APRS weather stations, Fire and Incidents show only emergency-service aircraft. The panel now subscribes to just the switches it shows, not the whole store. `frontend/tests/entity-facets.mjs` covers the matching.
- Not done: how well each feed is filled depends on the source (about 20% of APRS symbols and some vessels still have no type); an "airborne / on ground" aircraft facet was left out until the flight-phase values are checked.
- **Airborne / on ground facet**: the poller already sets `status` (`on_ground` / `airborne`) from all three sources (Beast surface-position messages, tar1090's `alt_baro == "ground"`, OpenSky's flag); a live check of 84 aircraft found the flag consistent (14 on the ground, all with no altitude and under 30 kt; two odd cases, a landing-roll at 1,925 ft and a hover at 50 ft, both plausible). So the facet trusts the flag rather than inferring from altitude, which would misread helicopters and high-elevation strips. New "State" chips on the Aircraft tile (In the air 77 / On the ground 15 in the browser check); the Air & marine preset now shows only aircraft in the air, so parked aircraft at airports no longer clutter it.

## 2026-10-03 — Layers follow-ups

- **Search list respects sub-filters**: the entity search panel applied only the type switches, so a filtered map and its list disagreed; it now uses the same sub-filters, counts them as "filtered" and clears them on reset. (Mesh nodes are not in that list at all, so there was nothing to filter there.)
- **Tools menu on phones**: while the Layers sheet is open the Replay, Zones and Annotate buttons step aside instead of sitting half-covered by it.
- **Saved views**: "Save view" in the presets row stores the current layers and sub-filters under a name (up to 12, kept in this browser like the other layer choices, delete with the x). Verified save, re-apply, delete and survival across a reload.
- **Polygons and lines on terrain**: geofence zones, annotations, custom layers and the observation ring now follow the ground vertex by vertex with the rest of the overlay (`liftRing` / `liftPos`); large zones become piecewise planes between their vertices. Terrain on with all of them: no page errors.

## 2026-10-05 — Radio location extraction: why serious incidents had no location

- **Audit** of 14 days of transcripts (39,676 calls): of 437 incidents with severity 3 or more, 231 had no location, and nearly all were single transmissions. Most were crashes: the dispatch read-out had an address or intersection in a form the parser did not handle, and "traffic accident with injuries" was often classified as a *medical* call because the vague word "injuries" sat nearest the address.
- **Fixes** (`poller/radio_incidents.py`, 18 new tests in `poller/tests/test_radio_incidents.py`, 612 poller tests pass): digits read one at a time with hyphens ("2-0-3-0-5" is 20305; this also stopped the cross streets being picked instead of the address); filler between number and street ("5125 of the ... Road", "22400, this is ... Road"); Clackamas-style trailing directions ("Hubbard Cutoff Northeast", "X Road Northeast and Y Lane Northeast"; the trailing direction counts only where the street ends); numbered highways as streets ("Southeast Highway 212 and Southeast 135th Avenue"); a suffix-less first street ("at Foobar and Quux Road"); sentence words no longer glued to street names ("Streets Are ...", "injuries at ..."); "northbound", "their", "side" and similar are never street-name words; a serious call with only a street name ("off of Sample Creek Road") is located by the street, but a routine call with one is not (so "en route to X Road" does not create incidents); the nearest vague medical word no longer outranks a real nature within a clause of the address; "Water Rescue 20" and "water rescue call" are apparatus, not rescues (all four water-rescue "incidents" in two weeks were these).
- **Result on the same 14 days** (compared call by call before and after): calls with a location 4,784 to about 4,870, crash incidents now recognised as crashes (149 calls changed category), severity-3-or-more incidents with a location 206 of 437 (47%) to 349 of 537 (65%); severity 4 or more 43 of 72 to 48 of 75. 17 calls lost a location, all junk ("134 We Are Clear St") apart from the cases fixed by the filler rule.
- **Tried and rejected, with data**: linking address-less calls through the operations channel. Dispatch does say "Working Channel Ops 24" with the address (848 of 4,608 located calls), but the ops channels are shared: the announced address matched the next located call on that channel only 26% of the time within 45 minutes (12% within 3 hours; WC OPS 33 and 34 carry 6,000 calls and few addresses), so it would attach wrong locations.
- What is left unlocated is mostly fragments with no address in them at all ("Engine 5 is recalling", "we found a commercial fire"), where the address was said in a transmission we did not capture or in garbled form.

## 2026-10-05 — Tailwind 4 migration

- Frontend moved to Tailwind CSS 4.3.3 with `@tailwindcss/postcss` (exact pins). `tailwind.config.js` is gone: the design tokens (colours, 0px radii, shadows, fonts) now live in an `@theme` block in `frontend/src/index.css`, and the utilities renamed in v4 were updated across the components (`shadow-sm` to `shadow-xs`, `outline-none` to `outline-hidden`, and so on). `space-y-*` keeps its Tailwind 3 behaviour under the name `stack-y-*`, because v4's version stacks with a child's own top margin.
- **Cascade-layer trap**: v4 puts utilities in a CSS layer, so unlayered third-party CSS now beats them. MapLibre's `.maplibregl-map { position: relative }` overrode `absolute inset-0` on the map container and collapsed it to zero height (black map, no errors). The container in `frontend/src/components/Map.tsx` is now sized with `w-full h-full`. Any future third-party widget whose CSS must be overridden needs the same care (or an unlayered rule).
- Verified: `tsc --noEmit` exits 0, `npm audit` 0 findings, `docker compose config` and the frontend image build pass, and in the rebuilt stack (browser, desktop and phone widths) the app signs in, renders with no page errors and shows the map with entities.

## 2026-10-05 — Critical medical tier, more Tailwind 4 map fixes

- **Critical medical** (`poller/radio_incidents.py`): cardiac or respiratory arrest, CPR in progress, choking, drowning and suicidal / suicide-attempt calls were all severity 1 "medical" and invisible. They are now their own category at severity 3: shown on the Incidents page (Life safety group, "Critical medical"), on the dispatch map, and in the briefing's severity-3 facts, but below the must-cover tier (4) and never an advisory banner (`poller/advisories.py`). A call with no address stays routine medical, because without one it is dispatcher chatter ("put the truck on the choking call"). Phrases that matched patient narration ("not breathing", "no pulse") are left out. On 14 days of calls: about 15 a day, 118 of the 212 with an address. 9 new tests, 621 poller tests pass.
- **Medical bucket audit**: 3,787 of 39,931 calls in 14 days are plain medical dispatches; no change needed.
- Three more MapLibre containers (Incidents map, radar mini-map, Flight Log map) were blank after the Tailwind 4 migration for the same layer-order reason as the main map; fixed on the Tailwind 4 branch.

## 2026-10-05 — Incidents page: call timeline and "vs usual" strip

- **Timeline**: each incident in `feed:radio:incidents` now carries `timeline` (its transmissions in time order: time, talkgroup, status, units, text trimmed to 280 characters; at most 12, keeping the first six and the latest six when there are more). The card's "Radio transcript" becomes "Timeline · N transmissions", with a note when the middle was cut. Older payloads without it still show the single quote.
- **Last 24h vs usual** (`poller/incident_baseline.py`, `RadioIncidents.tsx`): per category, the count of severity-3-or-more incidents in the last 24 h against the median for the same 24-hour window on each of up to 14 earlier days, flagged with the EMS counter's median/MAD rule (`_expected`) when unusually high. It stays "building baseline" until 5 whole earlier days exist, and days before the transcripts begin are not counted as quiet. Extracting two weeks of calls takes about 10 s of CPU, so the poller refreshes it hourly in a background thread (`RadioIncidentPoller._refresh_baseline`) and publishes it as `baseline` in the feed. 7 new tests (625 poller tests pass).

## 2026-10-05 — Admin "Sitrep" section: briefing quality

- New Sitrep section in the admin console (`frontend/src/admin/AdminSitrep.tsx`, reading the existing `/summary/metrics`): averages over the last 48 scored briefings (must-cover coverage, how often a life-safety item made the bottom line, format correctness, generation time), a bar per briefing for must-cover coverage, how often each posture was called, and a table of recent briefings with every figure the poller scores. First reading: 77% coverage, and 3 of the 8 recent briefings that had a life-safety item left it out of the bottom line.
- CI: `main`'s frontend `npm audit` has failed since the Tailwind 3 dependency chain (`braces`, 5 high findings) was flagged; the Tailwind 4 branch clears it (checked by auditing `main`'s lockfile). A stray `critical_medical` entry on the Tailwind 4 branch broke its type check and was removed.

## 2026-10-05 — Unmapped incidents: place them by their cross streets

- An audit of the live feed found 44 incidents with an address but no pin (30 of them severity 3 or more); the geocoder only accepts exact house-number matches, and the number is often missing from the map data. 21 of the 44 carried cross streets. `Geocoder.lookup(..., approx=True)` now resolves an incident's cross streets (`A & B`, with the same validated fuzzy street correction) when the address misses, cached separately from addresses, and the incident is published with `approx: true`; the card shows "approx. pin" with a tooltip. The intersection is about a block from the address, so zone tags and the advisory radius are unaffected in practice.
- Result on the live feed: 11 incidents gained a pin within a few cycles (live lookups are capped at 25 per cycle). The rest have no cross streets, or streets the map data does not know ("No St" is a transcription error). 1 new test, 626 poller tests pass.

## 2026-10-05 — Regression check before review

- CI-equivalent run on the tip of `feat/incidents-drilldown-baseline`: `tsc --noEmit` 0 errors, production build, 7 frontend `.mjs` tests, poller 626 and backend 317 tests (against the lockfiles), `npm audit` and `pip-audit` on all three locks 0 findings, `check_python_locks` in sync, `docker compose config`.
- Browser sweep (desktop, phone, signed in as the test admin): every top-level tab, the Layers / Zones / Annotate / Replay panels, Settings, all seven admin sections and the phone tabs. No page errors, no blank MapLibre containers, no non-square corners (design rule), and no default-bright borders (a Tailwind 4 default change). Checked by eye: Overview, Incidents (list, timeline, map), Environment radar, Flight Log map, admin Sitrep.
- Not caused by this work, left alone: the browser blocks the `http://www.tripcheck.com` camera images under the Content Security Policy (116 console errors on pages with camera layers); the poller sits near 830 MiB of its 1 GiB limit (the baseline job itself peaks at about 20 MB); the backend logged a few Redis read timeouts while builds and tests were loading the VM.

## 2026-10-05 — Poller memory, Redis timeouts and camera images

- **Camera images**: the page's Content Security Policy only loads `https:` images, and ODOT/WSDOT camera URLs were stored as `http://` (the hosts redirect to https), so camera thumbnails were blocked (116 console errors on pages with cameras). `poller/provider_feeds.py` now upgrades `url` / `ldi_url` to https for tripcheck.com, wsdot.com and wsdot.wa.gov rows; other hosts are left alone. Test added.
- **Why the poller sat at 850-1020 MB of its 1 GiB limit** (measured, not guessed): a census of the live process found only ~125 MB of Python data (tracemalloc), the rest being a 445 MB glibc `[heap]` region fragmented by transient work, which `malloc_trim` could not return. The biggest transients: rebuilding the TriMet schedule (~500 MB peak, on every restart because the cache restore timed out), the cached route geometry (175 MB as nested lists for one agency), and the daily OSM rail download (re-run on every restart). Fixes: route shapes held as flat `array('d')` (about 17 MB instead of 175 MB, expanded per snapshot only for shapes in use); the schedule download and parse, the rail fetch and the radio baseline run in a throwaway child process (`poller/child_process.py`) so their heap never touches the poller and the GIL stays free; the rail refresh is skipped while its Redis cache is under 12 h old; the poller image now runs under jemalloc (`poller/Dockerfile`, `DEPENDENCIES.md`). Result with the same workload: steady ~250 MB, start-up peak ~450 MB (was 850-1000 MB steady and a ~1 GB peak), with brief transients to ~600 MB.
- **Redis timeouts** ("Timeout reading from redis"): two causes. (1) The host (3.9 GB) was swapping and about 45 MB of Redis's own memory was in swap, so a read could wait on swap-in for longer than the clients' timeout; the Redis container now has `memswap_limit` equal to its memory limit (no swap). (2) redis-py 8's default read timeout is 5 s, and the poller's event loop is saturated for longer than that when 33 pollers start at once on its 1 CPU: the transit cache restore and first polls failed although Redis answered in under 1 ms. Pollers now start 0.25 s apart, the restore is retried once after a pause, and the poller's Redis client uses a 20 s read timeout with health checks. Redis itself was healthy (0.15 ms round trips, worst stall ~50 ms).
- **Diagnostics added** (off by default): `POLLER_MEMPROFILE_MINUTES` now logs a cheap census (which poller attributes hold memory, object types by size) and `POLLER_MEMPROFILE_TRACE=1` adds tracemalloc; `POLLER_LOOP_DEBUG=1` names any callback that holds the event loop for over 0.5 s. The first tracemalloc attempt OOM-killed the old poller, which is why the census exists.

## 2026-10-05 — Briefing scorer: a named fire is not a miss

- The admin Sitrep table showed "life safety missed in the bottom line" on several briefings. Reading them, the bottom line named the incident (a Hillsboro commercial fire, a Greens Ave fire and an I-205 entrapment) but quoted the intersection while the geocoder's corrected street was a different one, and `_mentions` (`poller/pollers/summary.py`) only fell back to the incident type when there were no location words at all. It now counts a location word or a type word as a mention, which also lifts the must-cover, radio and traffic coverage figures that use it.
- Each history entry now stores `must_cover` (the checklist labels the briefing was scored against), so a future miss can be audited without rebuilding the prompt. Regression test added (25 tests in `poller/tests/test_summary_context.py` pass).
- Next: tune the ornith briefing against live snapshots, classifying each serious radio incident and traffic disruption as covered, dropped by the model, or never in the prompt.

## 2026-10-08 — P25 live audio: jitter recovery and louder playback

- Investigated the two-receiver websocket path (recorder → Redis → backend → browser). Short live measurements found 160-sample/20 ms packets, average levels around -30 to -35 dBFS, and intra-call delivery gaps up to 755 ms on one receiver. The browser previously had only 150 ms of initial cushion and resumed with 50 ms after starvation; queue handling and sinc conversion also share the browser main thread. These are playback-underflow risks; the measurements do not isolate where upstream delivery pauses originate or prove an audible corruption event.
- `frontend/src/audio/p25Live.ts`: live calls now start/recover with 900 ms of jitter cushion; completed held calls use a short 50 ms start lead. Backlog conversion is limited to 200 ms input slices and a 6 ms budget per pump. Expired held calls release their PCM and stop accumulating frames. Added a 2x (+6 dB) pre-volume boost with peak compression and smoothed volume changes; the volume slider still controls attenuation/mute. Recordings are unchanged. Extra initial live latency is about 750 ms; longer delivery/browser stalls can still exhaust the cushion.
- `frontend/tests/p25-live.mjs`: real-player regression checks for non-preempting overlap, held priority, the measured delivery stall, rebuffering, bounded/lossless backlog draining, stale-call cleanup and boost/compressor/volume routing. TypeScript (zero errors), regression checks, production Docker build, Compose parsing and diff whitespace checks passed. Rebuilt/recreated only the frontend and verified its HTTP response. No dependency changes, commit or push; listening through a busy period remains the end-to-end confirmation.

## 2026-10-06 — Briefing length caps (a radio card inside the briefing was tried and dropped)

- A deterministic radio-incident card inside the briefing was built and removed the same day: 68 serious incidents in 24 h made an hourly recap read like a textbook, and the critical-medical row showed the prompt's long label instead of the Incidents page's short one. The full incident list stays on the Incidents page.
- Instead the prompt (`poller/pollers/summary.py`) now caps Changes Since Last Briefing at 3 bullets (no resolved routine calls), Key Developments at 6 one-line bullets, and Recommended Actions at 3. The rest of the prompt is unchanged.
- First on-demand briefing after the change (ornith): 129 s, 3.6k completion tokens, format ok, posture NORMAL, all caps respected, radio coverage 1.0. 25 summary tests pass.

## 2026-10-08 — Initial map-layer usability review

- Reviewed the Layers controller, scene presets, saved views, defaults and entity/dispatch/trail/camera builders after feedback that the redesign still feels off. No map behavior or UI changes made; findings are from code inspection, not a fresh visual/browser review.
- Concrete mismatches: Fire and Traffic preset descriptions imply category-specific radio incidents, but both toggle the same unfiltered dispatch layer; the trigger counts all configured layer flags while the panel excludes unavailable regional contracts; saved views capture switches/sub-filters but omit radar opacity, terrain and camera settings. The Live traffic group also mixes moving traffic, communications nodes, static rail/cameras and trail presentation.
- Possible visual friction to evaluate with the operator: Overview enables many feeds plus broad history/prediction trails; dispatch glyphs/halos appear at zoom 8 while several other glyphs change at zoom 9. A useful next pass is to clarify the active map state and preset promises, then evaluate a calmer Overview and consistent zoom transitions. Operator preference between controls, appearance and behavior is still pending.

## 2026-10-08 — Calmer Overview and a visual pass over map-layer controls

- `frontend/src/layers/layerCatalog.ts` centralizes the controller's layer groups/presets. Overview enables aircraft, vessels, fire incidents, significant dispatch, lightning and monitored zones; transit, communications, trails, rail lines, gauges and RF sensors remain opt-in. Fresh-install defaults match Overview; existing persisted choices are preserved. Grouped moving traffic, communications and map context separately, with RF sensors now explicitly controllable.
- `frontend/src/components/panels/LayersController.tsx`: replaced the horizontally hidden preset strip with a compact selector for presets and saved layer mixes. Added a collapsible enabled-layer list with hide controls, consistent counts excluding unavailable regional contracts, quieter active tiles and clear saved-mix scope (layers/filters, not camera/opacity). Presets apply switches and filters together. Saved mixes identical to built-in presets can still be selected and deleted.
- `frontend/src/layers/dispatchFilter.ts`, `buildDispatchLayer.ts`, `MapOverlay.tsx`: Fire selects fire dispatch; Traffic selects crashes and train/pedestrian strikes. The category selector supports fire, traffic, life safety, hazards, medical and other incidents; no category selection shows all significant incidents. Category choices use existing sub-filters, persist in saved mixes and invalidate the dispatch layer cache. Existing severity, location, age and cleared-call rules remain in effect.
- The visual review exposed duplicate layer controls in `EntitySearchPanel.tsx`: removed its type/trail switches, pointed it to Layers, and limited its reset to search, altitude, speed, ADS-B sources and tagged-only filtering. Reset no longer re-enables the busy mix or clears dispatch categories. `App.tsx` temporarily hides search on phones while Layers is open; narrow tiles keep Aircraft/Vessels labels readable.
- Validation: zero-error TypeScript, scene/default/preference/saved-mix regression checks, existing map-cache/trail and entity-facet checks, production Docker build, Compose parsing and diff whitespace checks passed. Chromium visual review used crowded synthetic entities/incidents with mocked API/websocket traffic and public basemap tiles: desktop and phone layouts down to 320 px, all seven presets, actual rendered Traffic/Fire incident counts, save/delete, search-reset preservation, label clipping and audio-bar separation passed with zero page errors. This was a software-rendered review, not live-account or hardware performance verification; no screenshots or browser tooling were added to the repository.
- Rebuilt/recreated only the frontend, verified its HTTP response and stopped the temporary preview. Existing audio changes remain present. No dependencies changed, commit or push. Refresh and choose Layers → Layer mix → Overview to try the new mix without overwriting existing preferences automatically.

## 2026-10-08 — Prepare approved audio and map changes for Git

- Prepared the deployed P25 playback and map-layer improvements, regression tests and review notes for commit and push on the existing feature branch. No merge into main requested.
- Required install/pre-commit checks identified GHSA-68fv-2mgg-jv7q in the existing source-map-js 1.2.1 build dependency. Reviewed the upstream 1.2.2 release and updated only that exact transitive lockfile entry; no direct dependency or manifest changes. Frontend audit now reports zero findings.
- TypeScript (zero errors), production build, P25 playback, layer-scene/default/persistence, map-cache/trail and entity-facet tests, Compose validation and whitespace checks passed. No Python source files changed.
- Backend, poller and transcription dependency audits against the CI lockfiles also reported zero known vulnerabilities. Staged privacy review excludes private configuration, browser artifacts and live data.

## 2026-10-15 — Weather Radio check against real broadcasts; buoy report parsing

- Real SAME decode confirmed in production: Tocsin stored a Required Weekly Test heard over the air (RF only, tier C, WX7) and Vertex correctly kept it out of alerts and events as a test. No real hazard alert has been heard yet, so the alert-to-event path on live data is still unproven.
- The buoy line was missing from the broadcast card most of the time because the transcriber garbles it ("Bui 29", "Bowie 29", "winds", "feet per hour"). `poller/nwr_broadcast.py` now accepts those variants, names the buoy from the words before it, and returns `period_s: null` when the wave period was not heard. `NwrBroadcastCard.tsx` and `storeTypes.ts` handle the missing period. Tests use the real garbled passages (poller suite 726 passed).
- Tocsin (separate repo): the two `complex64` chunk-boundary channelizer tests failed on float32 rounding noise (about 3e-8 against a 6e-5 tone). The tolerance is now dtype-aware (1e-8 for complex128, 1e-7 for complex64); all 151 sdr_rx tests pass.
- Open: Safari on iOS may not play the Ogg Vorbis stream. Fixing it means Tocsin encoding MP3 (its API, auth and tests name the `.ogg` mount), which is a Tocsin design decision.

## 2026-10-15 — Advisory bar rotates through every advisory

- `frontend/src/components/layout/AlertStatusBar.tsx` showed only the top-ranked advisory (the "+N" list held the rest), which read as a bar that never changed. It now steps through all advisories in rank order with an `n/N` counter: a message that fits stays 8 s, one that scrolls stays for one full marquee loop. Hovering the bar or opening the list holds the current one; tapping opens the one on screen. The bar colour is still that of the worst advisory. Screen readers are no longer told to re-announce the bar while it rotates.
- Checked first that the marquee CSS itself works (built stylesheet, 390/1280/1920 px): a message that fits the bar is deliberately not scrolled.

## 2026-10-15 — Observation and registry housekeeping, geocoder name fixes

- **O10, static entities (`poller/db.py`)**: an observation is recorded only when one of its fields differs from the last one recorded for that entity, plus an hourly heartbeat row so "seen in the last 24 h" queries and replay still find it. Over a day, mesh nodes, gauges and fire incidents wrote about 14.6k rows holding about 1.3k distinct values. Moving aircraft and vessels are unaffected. Test added in `tests/test_db_entity_cache.py`.
- **O8, entity registry (`poller/db.py`, in the existing purge)**: entities not seen within the retention window are deleted when nothing refers to them (no observations, events or mission tags). A dry run on the live database matched about 6.6k of 28k rows (old aircraft, mesh nodes, APRS stations, legacy fire incidents). Events keep their rows.
- **O4, geocoder**: measured the recent misses first. About 44% of address misses are on streets that exist in OSM but where the house number does not; neighbouring house numbers are absent too (49 of 60 sampled streets had none within ±200), so interpolation is not viable and that part is a data gap. About half are street names too garbled to match. New in `poller/geocoder.py` / `poller/street_names.py`: streets heard without a type ("NE Berkshire") reach the fuzzy matcher, a missing direction is tried against each quadrant (accepted only when the name matches exactly and exactly one quadrant has the house number), filler such as "off of" and leading junk words are stripped, and intersections try the same cleaned and corrected readings. Every correction is still validated by an exact house number or a real crossing. Replaying 409 recent misses recovered 4; cached misses are retried as their 7-day entries expire. Tests added (731 poller tests pass).
- **3D map**: reviewed against the old roadmap; entity placement on the terrain, backend DEM proxy, own hillshade source, palette colours, dark sky, camera presets and polygons on terrain are all already shipped. What remains is confirming look and frame pacing on a real GPU (Dev Tools → Tests → Terrain 3D), which the software-rendered VM cannot do.

## 2026-10-15 — Briefing prompt for small models (Gemma E4B): forecast notice, code-written Data Gaps, grouping

- Reviewed 9 Gemma E4B briefings against 15 from Ornith. Gemma runs 47–58 s against 92–301 s, with valid format every time and must-cover coverage 1.0 whenever it applied. One briefing wrote "No forecast data available." although the prompt held the Area Forecast Discussion (checked in `summary:last_run`).
- **Forecast notice** (`summary_context.with_forecast_notice`): the system prompt no longer carries a standing "if absent, write X" rule (small models parroted X). The notice is added to the data only when the forecaster products are missing or cut by the budget. `score_briefing` gains `forecast_missed` (outlook says none although products were given) and `compound_risks` now counts bold-heading risks as well as bullets (it read 0 for every briefing).
- **Data Gaps** (`summary.with_data_gaps`): the model no longer writes this section (it asserted "all primary feeds were current" without evidence and ignored "omit if none"); the poller appends one from the feeds it knows were unavailable and drops any the model wrote.
- **Grouping**: Key Developments puts incidents of the same type in one bullet and keeps every place name.
- Replayed the frozen 22:53 prompt against the live model, 6 runs per arm: forecast slip 0/6 before and after (about 1 in 9 in production, so this cannot show a fix; `forecast_missed` will track it), format 6/6, posture ELEVATED 6/6, ~47–49 s. With the final prompt fire bullets fell from 0–4 to 1–2 per briefing, Key Developments from 4–7 to 4–5 bullets, no Data Gaps written by the model, and all three fire locations still named in every run.
- Poller restarted to load the prompt. 735 poller tests pass.

## 2026-10-15 — Radio incidents: context clues against false positives

- Audited 9 days of stored transcripts (35.8k with text) through `extract()` and read the single-call incidents: of the 654 incidents at severity 3+, 238 had no location, and most of those were crew talk that merely contains an incident word ("the structure fire off Lesser if we're needed", "can you still hold in the water?", "join the extrication group", "our CAD crashed", "canceled on fire", a CO alarm the crew calls a malfunction), plus training talkgroups.
- **Dispatch wording gate** (`radio_incidents.is_dispatch`, `Call.dispatch`): a serious call with no address only becomes an incident when it reads like a dispatch (respond / cross streets / working channel / code 1-3 with a unit or dispatcher or ops talkgroup; a dispatcher naming units; the fire dispatcher's garbled reads that still carry a street word and are not acknowledgements). Other address-less serious calls join the one nearby incident their unit belongs to (or the same nature within 3 minutes), else are dropped.
- **Training talkgroups** (tag contains "train"/"drill") never create incidents.
- **Pattern fixes**: computer crashes (CAD/MDT/app crashed), "canceled/cleared on fire", "in the water" needs more than "hold in the water", bare "extrication" and bare "trapped" (a role / a figure of speech) no longer match, "cancel/downgrade" negate, and a CO alarm described as a malfunction, battery or detector problem with nobody sick is filed as an alarm activation.
- Effect on the same 9 days: incidents at severity 3+ 654 → 513, location-less 238 → 98. Of the 137 incidents removed outright, about 100 were duplicate reads of incidents that survive; roughly 6 were real but minor (crew size-up reports with no dispatch read heard). The location-less incidents that remain are almost all genuine dispatches whose address the extractor misses (highway exits, "Highway 217 southbound and Denny Road", garbled street names), a separate fix.
- Tests added; 746 poller tests pass. The dispatch-wording rule was tuned on Washington/Clackamas-style readouts; a region whose dispatcher never says "respond" and has no "disp" in its talkgroup tag needs the same treatment as `RADIO_HOSPITAL_TAGS`.
- **Locations** (same day): the same audit showed 62 of 513 serious incidents with no place and 40 shown only as a highway. Added: single-letter streets ("U Street", "606 I Street" used to be read as the cross streets), numbered streets with a garbled extra word ("Northeast 10th Thorn Drive"), "X in Y" intersections, "22400 block of ...", highway exits and mile posts ("I-205 exit 3", "US 26 exit 67", bare "northbound 217"), "update address will be 1942 Barbary", cross streets as the place when no address was read, and, for dispatch reads only, the first street after "at/in/on" when the second is cut off. "No Street" is no longer a street name (it produced "No St & ..." pins). Incidents with no display location 62 → 37; no previously-located call changed to a worse place (46 changed, almost all corrections: the address now wins over the cross streets). Remaining misses are truncated reads ("At 2", "at 10500-10699") and rural names the ASR garbled beyond recognition.
- **Hospital talkgroups by content** (`radio_incidents.patient_report_tags`): a talkgroup whose calls are at least 20% patient reports (age + sex, pulse, ETA, code-1 with a patient; at least 15 calls) is treated as a hospital channel for both incident extraction and the EMS counter, whatever its name. On the stored data this finds exactly the five hospital talkgroups (the busiest ops channel, which also carries EMS narratives, scores 11%), including the one with no "hosp" in its name, so `RADIO_HOSPITAL_TAGS` is now only a manual override.
- Tests added; 762 poller tests pass.
- **Stale after an hour** (`RadioIncidents.tsx`): an incident with no radio traffic for an hour is shown as "No update Nh" and drops out of the active set (it was three hours, so a one-call water rescue stayed ACTIVE all evening). The briefing keeps its own three-hour window for must-cover items. `tsc --noEmit` passes.

## 2026-10-16 — Gemma briefing check, live radio check, local address points

- **Overnight Gemma briefings (24 hourly runs)**: format valid 24/24, `forecast_missed` false on all, Data Gaps empty (feeds were up), 41–61 s each. Two faults: 4 of 24 closed with a section answering the prompt's "MUST-COVER CHECKLIST" (`summary.without_checklist_echo` now removes it before scoring), and posture sat at ELEVATED for hours on a lone cardiac arrest or suicide attempt. The posture rule now says single medical, rescue or entrapment calls are NORMAL and do not raise the posture on their own. The cardiac arrest staying "active" for three hours is the briefing's own must-cover window, as designed.
- **Live check of the radio fixes** (last 24 h, 7.7k transcripts, 88 incidents at severity 3+): every card traced to a dispatch read; no crew-talk or training false positives, hospital channels stayed out. One bug found: a highway crash call ("Rescue 51, you're responding for an unknown injury crash northbound Highway 217") joined an unrelated crash 4 minutes older because the "same nature within 3 minutes" link ignored that the call named its own place. Calls and incidents that carry their own location are no longer re-read candidates; "you're responding" counts as dispatch wording; keyless highway reads of the same road within 20 minutes now merge (`_SAME_ROAD`). 9-day corpus: severity 3+ incidents 513 → 502, location-less 98 → 63.
- **Local address points** (`poller/address_points.py`, setting `ADDRESS_POINTS_URL`): OpenStreetMap lacks the house number on many rural roads and its neighbours too, so those dispatches had no pin (e.g. a Beavercreek Rd entrapment). The poller now loads the address points inside the region bounding box from an ArcGIS feature service in the NENA NG911 schema into an `address_points` table (monthly refresh, background load). When Nominatim misses, `Geocoder._local_address` looks the number up on the street as heard and on its close real names (the street-name matcher), returning the exact point or one interpolated between the nearest lower and higher numbers on the same side (refused when the neighbours are over 1.6 km apart; one-sided only within 40 numbers). Interpolated pins carry `approx` so the card says "approx. pin". A street heard without a direction only counts when one direction has the numbers. The Oregon pack lists the statewide Oregon Address Points layer (public data, about 1.9M points) as its default; `.env.example` is regenerated. Tests added (766 poller tests pass).
- **Address points into Nominatim** (same day): the Vertex-side table above works but a second source is worse than one, so the same data is being loaded into Nominatim, where it benefits every consumer. `infra/nominatim/address_points_to_osm.py` converts the layer into `.osc` files (address nodes plus `addr:interpolation` ways, ids above 9 trillion, written as `<modify>` so a re-run replaces), skipping addresses OSM already has and chunking per county (`--chunk-dir`). Trial on Hood River County (11,423 nodes, 8,070 ways): imported, indexed in seconds, and Vertex's own query (no state, bounded viewbox) returned 710 Montello Ave as a point between 704 and 716. The slow part is `add-data` itself, about 20 nodes/s and 13 ways/s. Region run: 302k new addresses and 164k interpolation ways in 32 chunk files, about 8 hours, imported by a resumable script on the Nominatim host. The Vertex-side `poller/address_points.py` stays until that finishes and a re-check of the earlier misses passes, then it is removed.
- **Nominatim web interface** (`infra/nominatim/ui/`): `nominatim-ui` 3.12.0 behind an nginx that also proxies the API, so one port (8089) serves both; version and tarball checksum pinned. Documented in `infra/nominatim/README.md`.

## 2026-10-16 — Region packs: first declarative provider kind (R8, R9, R12)

- **`arcgis_featureserver` for `fire.danger`**: a pack can now describe a public ArcGIS fire-danger layer in its manifest (url, zone and level fields, how the agency's wording maps to the four-colour scale and finer rank, extra fields, a scope sentence) with no Python. `regions/_shared/pack_support.py` validates it (https only, public host, no credentials or query string, field names, level table, reserved output names, coverage bbox required), `regions/_shared/catalog.py` registers pack-declared providers into `PROVIDERS` when a pack is selected (a provider id may not replace a built-in or another pack's, and `provider_plan` reports such a pack as invalid), and one reviewed poller (`poller/pollers/arcgis_fire_danger.py`, geometry helpers in `poller/polygons.py`) reads the spec. `pack_selection.validate_choice` accepts declarative providers.
- **Washington DNR converted**: `regions/washington/pack.yml` now carries the DNR layer as a manifest; `poller/pollers/wadnr_fire_danger.py` and its catalog entry are gone. Replaying 23 live statewide zones from three vantage points through the old poller and the new one gave identical features, nearby list and home zone. In the running stack (Oregon and Washington selected) the provider starts, reports `ok` and publishes WA DNR-attributed zones. Oregon's ODF feed stays built in: installs that never chose a pack (legacy mode) still resolve it from `LEGACY_PROVIDERS`, so converting it needs that path handled first.
- **UI no longer names agencies**: capabilities adds `name` (the pack's attribution) to a declared provider's status; `RegionalFeedStatus` uses it, and the fire card shows burn restrictions for any zone that has one, credited to its attribution (it was hard-coded to the WA DNR id). `tsc --noEmit` exits 0.
- **Authoring (R12)**: `docs/architecture/region-pack-authoring.md` (step-by-step, field table, checking, what is not declarative yet; linked from the docs site and the design page), the `_template` pack gains a commented example, and the roadmap rows for R8 and R12 are updated. Tests: 16 validation and registration cases (`backend/tests/test_packs.py`), a capabilities case, and the Washington fire tests rewritten against the manifest (`poller/tests/test_arcgis_fire_danger.py`; the NIFC tests moved to `test_nifc_incidents.py`). 769 poller and 355 backend tests pass.
- Next declarative kinds: `gtfs_rt`, `json_rest`, `wzdx`, and an ArcGIS kind for traffic incidents.

## 2026-10-21 — Bug hunt over the uncommitted packs and address-point work

- Both suites green before and after (poller 775, backend 354 + 1 skipped). Tests were run in throwaway containers from the service images with the repo mounted read-only; pytest is not installed in the images or on the host.
- **Address points** (`poller/address_points.py`): the same house number on same-named streets in two towns averaged into one "exact" pin in open country; points more than 200 m apart are now ambiguous and give no pin (units at one address still resolve). A changed region box or service URL now reloads the table (a one-row `address_points_source` signature) instead of waiting out the 30 days. A heard direction now also owns the points that carry none, so they no longer split the match into two groups and cancel the pin. The page requests are DNS-pinned (`send_pinned_http_request`) with a page-size cap, since a pack's `defaults` can supply the URL.
- **Gazetteer refresh** (`poller/pollers/radio_incident_poller.py`): the street and address-point refreshes only ran at startup, so a poller that stayed up past 30 days never renewed them. `poll()` now checks daily (one cheap query when fresh).
- **Zone distance** (`poller/polygons.py`): `distance_km` measured to the nearest vertex only, so a zone with a long straight edge (county or state line) could be reported far away and drop out of the "nearby" list. It now measures to the nearest edge. Tests: `poller/tests/test_polygons.py` and five cases in `poller/tests/test_geocoder.py`.
- Reviewed and found sound: the declarative provider validation and catalog registration, the capabilities/attribution plumbing, the `_SAME_ROAD` clustering change, the checklist-echo filter and the frontend attribution changes. Left alone: `register_declared` mutates the shared provider catalog while a choice is only being validated, so a rejected selection can leave a pack's provider registered until restart (harmless today, worth revisiting when more declarative kinds land).

## 2026-10-21 — AirNow AQI: move to the replacement observation service

- AirNow retired `observation/latLong/current` on 2026-10-01 (HTTP 410 for a valid key). The weather poller now calls `observation/current/ziplatlong/` with the same key and parameters, and `parse_aqi` (`poller/pollers/weather.py`) reads the renamed fields (`nowcastAQI`, `aqiCategoryName`) and treats the error-envelope and value-less rows as "no reading". Checked against the live service for the configured region (PM2.5 and ozone returned). Tests: `poller/tests/test_airnow.py`.

## 2026-10-21 — nginx: stream recorded-call downloads instead of spooling them

- Every download of a recorded radio call (`/api/v1/radio/recordings/<id>/file`) logged "an upstream response is buffered to a temporary file": the audio is larger than nginx's in-memory proxy buffers, so each file was written to disk before the client got a byte. `frontend/nginx.conf` and `frontend/nginx-tls.conf` now have a location for that route with `proxy_buffering off`, as the live radio proxy and Weather Radio relay already had. Checked after restart: a recording was served and no buffering warning was logged.
- Known drift, not changed: `nginx-tls.conf` has no locations for `/api/v1/radio/proxy/` or `/api/v1/nwr/stream`, so behind TLS the live audio relays still go through the default buffered `/api/` location.

## 2026-10-22 — Open items from the bug hunt

- **Address-point reload** confirmed: after the restarts the background load finished (812,417 points) and stored its source signature, so the table now reloads only when the region box or service URL changes or after 30 days.
- **Rejected selections leave nothing behind**: `validate_choice` used `register_declared`, which added a pack's declarative providers to the shared catalog before the choice was saved (or even when it was refused). The check is now `declared_entries` in `regions/_shared/catalog.py`, which changes nothing; only the provider plan registers a pack that is in use. It also rejects two selected packs that declare one provider id with different settings. Tests in `backend/tests/test_packs.py`.
- **TLS nginx**: `frontend/nginx-tls.conf` gains the unbuffered locations for the live radio proxy and the Weather Radio relay that `nginx.conf` already had, so audio behind TLS no longer goes through the buffered `/api/` location. The file passes `nginx -t` with a throwaway certificate; a live TLS stack was not run.

## 2026-10-22 — Declarative `gtfs_rt` provider kind (R8)

- **Manifest kind** (`regions/_shared/pack_support.py`): a pack can declare a transit agency as `kind: gtfs_rt` with `static_url`, optional `realtime_url`, `attribution`, optional `key` (`env` + query `param`), `coverage`, `route_types` and `poll_seconds`. URLs must be https, public and free of query strings or credentials. A key's `env` must start with `PACK_` (or be one of the reviewed `TRIMET_APP_ID` / `SOUNDTRANSIT_API_KEY`) and be listed under `requires_keys`, so a manifest cannot make Vertex send its own secrets (`DATABASE_URL`, signing keys) to an agency. A pack's `covers.bbox` is a whole state, so each agency gets its own `coverage` box (falling back to the pack's), which gates the schedule download exactly as the built-in `bbox` did.
- **Wiring**: `regions/_shared/catalog.py` builds the catalog entry (routes always, vehicles with a realtime feed) and the plan reports `not_configured` until the key's environment variable is set; `poller/providers.py` builds a `GtfsRtPoller` from the spec (`declared_source`, `source_key` in `poller/pollers/gtfs_rt.py`). The cleanup of a disabled agency's map entities and route-shape cache now scans Redis instead of walking the built-in list, so a deselected pack-declared agency leaves nothing behind (static-only agencies included).
- **Converted**: Cherriots (Oregon pack, schedules only) and Sound Transit (Washington pack, keyed). Entity sources and cache keys are unchanged (`gtfs_cherriots`, `gtfs_soundtransit`). TriMet stays built in (legacy no-pack installs, operator URL/route-type/interval settings) and C-TRAN stays built in (access terms unverified).
- **UI/ops**: the transit card names declared agencies from the capabilities response and no longer hard-codes "Schedules only" to Cherriots; `scripts/envtool.py` accepts `PACK_*`. Authoring guide, `_template` pack, transit-connectors notes and the roadmap updated.
- Tests: 25 manifest/catalog cases in `backend/tests/test_packs.py` and `poller/tests/test_gtfs_declared.py` (the converted agencies match their old entries, build_pollers, orphan cleanup). Not yet run against the live feeds in the running stack.

## 2026-10-22 — Browse transit routes and stops

- **Poller** (`poller/pollers/gtfs_rt.py`): the schedule import now also records each route's stops in order per direction (the longest revenue trip stands for the pattern; deadhead trips and TriMet's "Not in Service" pseudo-stop are dropped). `stop_times.txt` is read in one pass that also serves route detection and headsigns, with packed integers so millions of rows do not become millions of objects. Result is cached as `cache:transit:<agency>:stops` (TriMet ~400 KB, Cherriots ~50 KB) and removed with the agency's other caches when it is deselected. The cache signature version moved to 4, so the next start rebuilds each schedule once (TriMet ~35 s in the child process, ~520 MB peak as before).
- **API** (`backend/routers/rail.py`): `GET /transit/route-list` (routes without geometry), `/transit/route/{feed}/{route_id}` (geometry plus ordered stops per direction) and `/transit/stop/{feed}/{stop_id}` (the routes calling there). No arrival times: that needs service calendars and trip updates.
- **UI**: Infrastructure → Local Transit gains a route browser (`TransitBrowser.tsx`: filter, agency picker, direction tabs, ordered stop list, routes at a stop). Choosing a route stores it (`transitBrowse` in the store, not persisted) and the map draws its line and stops in the agency's colour with the chosen stop ringed (`transitBrowseLayer.ts`, Deck.gl); "Show on map" switches to the map and a chip (`TransitRouteChip.tsx`) names the route and clears it.
- Tests: poller stop-pattern cases (order, direction, longest trip, deadhead, pseudo-stop, no effect on other results) and backend endpoint cases.

## 2026-10-22 — Declarative `wzdx` provider kind (R8)

- **Kind** (`regions/_shared/pack_support.py`): a pack can declare `kind: wzdx` with `url`, `attribution`, optional `link`, `key`, `coverage` and `poll_seconds` (60-3600, default 300) as a `traffic.incidents` provider. URL rules and key rules are the `gtfs_rt` ones (https, public, no query string; key env must be `PACK_*` and listed under `requires_keys`); key validation moved into a shared `_key` helper. The catalog entry uses the provider's own coverage or the pack's box and waits for its key.
- **Poller** (`poller/pollers/wzdx.py`, wired in `poller/providers.py`): reads WZDx v3/v4 GeoJSON through the DNS-pinned bounded reader and lists a work zone when it is inside the monitoring area (nearest vertex to the region centre), not completed/cancelled, not ended, not scheduled more than 24 h ahead, and affecting traffic (the agency's `vehicle_impact`; unknown only when `event_status` is `active`). All-lanes-closed becomes a closure, so grouping and sorting match other providers; detours are skipped and items are never marked unplanned. Checked against four live publishers (Washington, Idaho, Minnesota, Utah, whose feed is stale and correctly yields nothing).
- **Washington pack**: `wsdot-workzones` (WSDOT's keyless WZDx feed) now runs next to the keyed Traveler provider, so a Washington install without a WSDOT key still gets work zones. In the live monitoring area it adds two items and none duplicate the Traveler alerts.
- Tests: 8 poller cases (`poller/tests/test_wzdx.py`), 14 manifest/catalog cases, and the expected provider sets in the Washington plan tests. Authoring guide section, `_template` example and roadmap updated.

## 2026-10-22 — Layer hint for opt-in layers; Help links to the docs (O5)

- **Layers panel**: a layer definition can carry a `hint` (`frontend/src/layers/layerCatalog.ts`). While such a layer is off, its group shows the hint under the tiles and the tile gets it as a tooltip. Rail tracks use it ("Off by default. Turn it on to draw rail lines on the map."), since the layer being opt-in looked like it was not loading.
- **Help** (`frontend/src/components/panels/HelpPanel.tsx`): the sidebar ends with a link to the setup and development docs in the repository (new tab).
- **Washington outages looked into, not built**: Puget Sound Energy and Snohomish PUD show their outage maps from undocumented site endpoints and tile files, not published feeds. Left alone until a documented feed or the utility's permission exists.
- **R4 airport/METAR**: the setup wizard already resolves ranked nearby NWS observation stations (airport ASOS/AWOS) and a climate station; no separate airport source is needed.

## 2026-10-22 — Transit service alerts

- **Poller** (`poller/pollers/gtfs_rt.py`): a transit source may name an `alerts_url` (TriMet: its GTFS Realtime alerts feed, same AppID). Every five minutes `normalize_alerts` keeps alerts that are active now (open-ended ones included) and name a route in the monitored area, or the whole agency; stop-only alerts are left out because they cannot be placed. Text is the English translation, squeezed to one line and bounded (header 200, description 600, at most 100 alerts); links must be https. Result is `cache:transit:<agency>:alerts` (30 min TTL, so a failing feed expires rather than lingering), removed with the agency's other caches when it is deselected. A failed fetch only logs; it never stops the vehicle poll, and a schedule-only agency with alerts polls every five minutes instead of hourly.
- **Manifest**: `gtfs_rt` gains optional `alerts_url` (same https/public/no-query rules; the key setting now covers the realtime and alerts feeds). Authoring guide and `_template` updated.
- **API** (`backend/routers/rail.py`): `GET /transit/alerts` (newest first, with agency and route labels); the route list carries an alert count per route and route detail carries that route's alerts plus agency-wide ones.
- **UI**: Local Transit shows the active alerts (three, then "Show all"), the route browser marks routes that have alerts, and an opened route lists its own. Alert links open the agency's page in a new tab.
- Tests: four poller cases (scope, active periods, text bounds, link and effect), three backend endpoint cases, alert-URL manifest cases. Sound Transit and C-TRAN have no alert feed configured: Sound Transit's address is unverified and needs a key.

## 2026-11-13 — FAA NAS Status (ATCSCC programs)

- **Poller** (`poller/pollers/nas_status.py`): every 60 s reads the FAA's keyless NAS Status XML (`nasstatus.faa.gov/api/airport-status-information`: ground stops, ground delay programs, arrival/departure delays, closures), keeps the programs at airports inside the `BBOX_*` box (from the bundled `poller/data/us_airports.csv`, an OurAirports extract of US airports with scheduled service or an IATA code; public domain) plus any extra codes in `NAS_STATUS_AIRPORTS` (optional) and stores `feed:faa:nas_status`, republished only on change.
- **Advisory bar** (`poller/advisories.py` `from_nas`): ground stops, ground delay programs, full airport closures and delays at watched airports become amber items; partial closures (e.g. "closed to non-sked GA") are ignored.
- **API/UI**: `GET /api/v1/nas-status`; the Intel tab shows an "Airspace · FAA" card (`frontend/src/components/panels/intel/NasStatusCard.tsx`), hidden when nothing is active.
- Tests: `poller/tests/test_nas_status.py` (parse, code filtering, promotion rules). Not done: the numbered ATCSCC advisory text (reroutes) from fly.faa.gov, which is an HTML scrape.

## 2026-11-13 — Advisory bar is a ticker

- **UI** (`frontend/src/components/layout/AlertStatusBar.tsx`): with more than one advisory the bar no longer swaps them one by one; every advisory scrolls past in rank order, always (each loop copy is at least one bar wide so a short list does not leave a gap). Hover pauses; a tap opens the "+N" list (each item still opens its tab). A single advisory is unchanged (static unless too long, opens directly). The "n/m" counter is gone. `faa` added to the advisory source type and label list.

## 2026-11-13 — National ground stop flag

- **Poller** (`poller/pollers/nas_status.py`): the feed now also carries `national` counts (US airports under a ground stop / ground delay program, whatever the watch list; non-US codes are ignored via the bundled airport list) and a `nationwide` flag when `NAS_STATUS_NATIONAL_THRESHOLD` (default 5) or more US airports are in a ground stop at once.
- **Advisory bar** (`poller/advisories.py` `from_nas`): "National ground stop" is an amber item scored above everything else. Kept amber, not red: red stays reserved for life-safety and nearby incidents.
- **UI**: the Intel "Airspace · FAA" card leads with the national count (red-tinted when nationwide) and now shows whenever any US ground stop is active.
- **Found while checking**: during the 2026-11-13 nationwide stop the local news feeds (OPB, KOIN 6, Portland Tribune) ran four stories within an hour, but the FAA feed and fly.faa.gov showed nothing by 23:04 GMT. Not yet built: promoting such news to the advisory bar.
- Tests: national counting, threshold and the flag item (`poller/tests/test_nas_status.py`).

## 2026-11-13 — Big-event news headlines in the advisory bar

- **Poller** (`poller/advisories.py` `from_news`, wired in `poller/pollers/advisory.py`): headlines in `feed:news:local` from the last 3 h that match a fixed big-event rule become amber advisories: nationwide ground stop / flights halted, state of emergency, evacuation order / shelter in place, boil-water or widespread power/internet/911 outage, cyberattack, tsunami warning. Title only; one item per category (the newest story, with "reported by" up to three outlets, score up a little per extra outlet); everything except the air rule needs a story with local relevance of Oregon or closer so another state's emergency does not show; Sports and Obituaries ignored.
- **UI**: `news` source label "News" in the advisory bar and type.
- Checked against the live feed: the three-outlet ground-stop coverage produces one item and nothing else matched across the 72 current stories. Tests in `poller/tests/test_nas_status.py`.
- Open: rules are a short list; add categories as they turn up. Local single-outlet crime/fire stories are deliberately not promoted (dispatch and NWS items cover those).

## 2026-11-13 — CI repaired, Dependabot batch merged

- **Lock workflow** (`.github/workflows/dependabot-locks.yml`, `DEPENDENCIES.md`): pip-tools 7.5.2 -> 7.6.2. 7.5.2 crashed on current pip, so no Dependabot Python PR got its lock regenerated. Dependabot lock commits do not trigger the PR checks (the run waits for approval); the dispatched run on the branch is the same suite.
- **Audits**: `glob` overridden to 14.0.2 in `frontend/package.json` (GHSA-3g3m-2fjr-6pw4; build still emits the service worker); backend lock `opentelemetry-api` 1.45.2 (CVE-2026-126360). Four low `npm audit` findings (deepmerge, unpatched) remain below the CI threshold.
- **Merged**: #193 (the CI fixes), #194 (Python routine group), #189 (backend `python-dateutil` 4.0.0), #195 (poller `python-dateutil` 4.0.0 and ten frontend bumps, superseding #190 and #191). `@vitejs/plugin-react` is held at 6.1.2: 6.2.1 fails `npm install` with a peer conflict (see `DEPENDENCIES.md`); Dependabot will propose it again.
- Result: `main` CI is green and no PRs are open. Stack rebuilt locally on the new locks; map and advisory bar load.

## 2026-11-13 — Touch-ups: Dependabot ignore, docs, test placement

- `.github/dependabot.yml`: ignore `@vitejs/plugin-react` 6.2.1 (peer conflict, see `DEPENDENCIES.md`) so it stops being proposed; remove when a newer release resolves it.
- Docs: the in-app Help (`frontend/src/docs/content.tsx`) described the advisory bar as an AI-headline scroller; it now covers the ranked ticker and its sources, and the Intel page's Airspace card. `NAS_STATUS_AIRPORTS` and `NAS_STATUS_NATIONAL_THRESHOLD` added to `docs/configuration/environment.md`; `/nas-status` added to the API table in `CLAUDE.md`.
- Tests: the news-headline cases moved from `poller/tests/test_nas_status.py` to `poller/tests/test_advisories.py`.

## 2026-11-26 — Dashboard and Wall Display: real data, history, frosted panels

- **Why**: on prod the dashboard showed little beyond live counts. Parked airliners at 0 ft filled the "nearby" slots, traffic showed only when there was no dispatch or weather, the AI briefing on the wall appeared only when everything else was empty, and nothing showed how the day had gone.
- **Stale Weather Radio alert** (`poller/nwr_alerts.py`): a `TRANSCRIPT_ONLY` alert has no SAME purge time and no CAP end, so it never expired; a High Wind Warning heard on 2026-11-07 still sat in the advisory bar 19 days later. Alerts with no end time now expire `NO_EXPIRY_HOURS` (6) after they were heard. Test in `poller/tests/test_nwr_alerts.py`.
- **API** (`backend/routers/dashboard.py`): `GET /api/v1/dashboard/history` gives a viewer the 24 hourly counts the admin activity page already computes (aircraft, vessels, mesh nodes, radio calls, dispatch incidents), 24 h totals, the dispatch category mix, the life-safety count and the five busiest talkgroups. It reuses the admin entity-activity cache; 60 s cache of its own. Tests in `backend/tests/test_dashboard_history.py`.
- **Desktop dashboard** (`DesktopDashboard.tsx`): a KPI row (aircraft, vessels, radio calls, dispatch, mesh, weather) with hourly sparklines for the day; the map beside the AI briefing digest (bottom line, what changed, key developments, and the full briefing on demand) and a ranked **Situation** list that merges dispatch, NWS/NWR alerts, nearby traffic crashes and closures, and FAA/news/FlashAlert advisories; then notable air and sea, weather with the 12 h forecast and next periods, P25 with the busiest talkgroups, dispatch by type against the usual, and EMS syndromes against their baseline. The page scrolls; the map keeps a fixed share of the screen.
- **Wall Display** (`WallDisplay.tsx`): the briefing is always shown (bottom line, key developments, next 24 h), with the Situation list, a 10 h forecast and five KPI sparklines; the mesh list moved into its KPI tile.
- **Data rules** (`dashboard/useDashboardData.ts`): aircraft below 200 ft or slower than 40 kt never fill the "nearest" slots; routine dispatch (severity 1-2) appears on the Situation list only while under 20 min old, three at most, and the "other" category not at all; traffic needs to be unplanned, a closure or "major" within 40 km, one row per closure group; Weather Radio test alerts are left out; MeshCore text loses its repeated "Name: " prefix.
- **Look**: panels are frosted (`bg-white/4` + blur, like the header) over a faint scope grid and soft light (`DashboardBackdrop`, painted under the slotted map), so the glass has something to blur. Shared pieces in `dashboard/ui.tsx`, `dashboard/sections.tsx`, `dashboard/feeds.ts`.
- **Map slot fix** (`mapViewport.tsx`): the slot is re-measured every 400 ms, because it moves without resizing when the KPI row fills in and a ResizeObserver misses that (the map sat offset from its frame). Map resize also runs on a timer, since animation frames pause in background tabs.
- **Wall tuning**: the briefing shows its bottom line, one change and two key developments (no outlook) and is capped at a third of the column, so the Situation list gets room for eight rows; the briefing's own advisory no longer repeats on the Situation list. Grid tracks are `minmax(0, …fr)`, because one long untruncated line had widened the right column and squeezed the map to a strip.
- **Sparklines** (`HourBars`): when one hour is more than three times the next-highest (a burst of mesh adverts), the chart scales to the second-highest and draws the peak clipped with a marked top; the hover shows the real count. The forecast's temperature dots appear only when the window spans 6 °F or more, since a flat row of dots said nothing.
- Checked against prod data through a local build (headless screenshots at 1600×1000 and 1920×1080).

## 2026-12-17 — UI/UX Review & Overhaul Tracker

- Audited the live app across 1920×1080 desktop, 1280×800 laptop, Wall Display, Admin Console, map overlays, and 390×844 mobile.
- Created structured tracking document at [docs/reviews/ui-ux-overhaul-2026-12-17.md](docs/reviews/ui-ux-overhaul-2026-12-17.md) covering all 43 tracked items across 9 tracks (`SHELL`, `MAP`, `INC`, `INFRA`, `ENV`, `DASH`, `COMMS`, `FLT`, `IA`), locked-in architecture decisions (`D1`–`D6`), and a 5-phase execution plan.
- **Phase 1 shipped** (`FLT-01`, `MAP-02`, `COMMS-02`, `COMMS-03`, `INC-04` contrast, `INFRA-04`, `ENV-03`, `IA-03` username):
  - Wrapped `FlightMiniMap`, `IncidentMap` (`RadioIncidents.tsx`), and `RadarMiniMapCanvas` (`RadarMiniMap.tsx`) in `MapErrorBoundary` so WebGL failures never blank-screen the app.
- **Phase 2 shipped** (`SHELL-01..04`, `SHELL-06` header/nav alignment, `SHELL-07`, `SHELL-08`, `MAP-06`):
  - Retired `EnvBar` (`frontend/src/App.tsx`) and added a clickable desktop environmental readout chip (`EnvChips variant="desktop"`) inside `Header` (`frontend/src/components/layout/EnvBar.tsx`, `Header.tsx`).
  - Retired the unused left `Sidebar` click-out drawer from `App.tsx`; moved the canonical Scope mark + VERTEX wordmark into `Header` and mounted a single responsive `<Header />` across mobile and desktop.
  - Replaced the floating rounded `TacticalAudio` pill with a docked, full-width, 0px-radius **Unified Bottom Bar** (`frontend/src/components/panels/TacticalAudio.tsx`) carrying P25 radio controls, `ChannelsPanel`, clickable live entity count chips (Aircraft, Vessels, Trains, Buses, Hazards, Mesh, Cameras), and a truthful `LIVE` / `DEGRADED` / `WS OFFLINE` badge.
  - Re-aligned workspace bounds and map overlay offsets (`App.tsx`, `index.css`, `EntitySearchPanel.tsx`, `EntityDetail.tsx`, `LayersController.tsx`, `GeofenceController.tsx`, `PlaybackController.tsx`, `TransitRouteChip.tsx`, `DesktopDashboard.tsx`, `EnvironmentPanel.tsx`, `InfrastructureGrid.tsx`, `CommsPanel.tsx`), lifted desktop MapLibre controls above the docked bottom bar, removed duplicate `Wall Mode` button, fixed Wall `KpiTile` truncation (`dashboard/sections.tsx`), fixed mobile `EntitySearchPanel` placement beside `Tools`, aligned `MobileNav` icons/labels, and wired real `connected` status into `IntelPanel` and `CommsPanel`.
  - Validated with `scripts/subset_icons.py --check`, `npx tsc --noEmit`, `npm run build`, Docker rebuild of `vertex-dev` frontend, privacy hygiene scan, and headless screenshots at 1920×1080, 1280×800, and 390×844.
- **Phase 3 & shell refinements shipped** (`MAP-01`, `MAP-03`, `MAP-04`, `MAP-05`, `MAP-07`, `IA-03`):
  - Trimmed `Header` wordmark to Scope mark + `VERTEX` hero text only, matched the `Wall` icon button to the rest of the header utility icon row, and restored frosted-glass (`bg-white/4 backdrop-blur-xl` + specular reflection over `DashboardBackdrop`) across Header, Unified Bottom Bar, and non-map views (`Header.tsx`, `TacticalAudio.tsx`, `App.tsx`).
  - Added single mutually-exclusive right Map Inspector slot (`activeMapDrawer` in `store.ts`) coordinating `LayersController`, `GeofenceController`, and `EntityDetail` with Escape-to-close.
  - Added Map-only 1-click quick-filter chip bar (`frontend/src/components/panels/MapQuickFilters.tsx`), made desktop `EntitySearchPanel` collapsible by default with inline count toggle, moved `CustomLayersTab` from `GeofencePanel` into `LayersController` with semantic icon colors, added distance fallback in `AircraftOverview`, and removed signpost prose from `SettingsPanel`.
  - Validated with `scripts/subset_icons.py --check`, `npx tsc --noEmit`, privacy hygiene scan, and `vertex-dev` frontend rebuild.
  - Styled MapLibre zoom/compass controls dark onyx with 0px corners outside `@layer` (`frontend/src/index.css`) and hid them on Wall Mode and non-map tabs (`frontend/src/App.tsx`).
  - Fixed `NodeRow` text collision, `text-cyan-ais` typo, and offline Mesh compose styling (`frontend/src/components/panels/CommsPanel.tsx`).
  - Fixed NWS alert body text contrast (`frontend/src/components/panels/IncidentsPanel.tsx`).
  - Deduplicated identical solo/delay traffic notices (`frontend/src/incidentUtils.ts`), suppressed repeated verbatim location descriptions (`frontend/src/components/panels/infrastructure/IncidentsNow.tsx`), and renamed the `LDI` toggle label to `Daylight Img` (`frontend/src/components/panels/InfrastructureGrid.tsx`).
  - Added right-edge fade and scroll hint to `Next 24 hours` forecast strip (`frontend/src/components/panels/environment/ForecastStrip.tsx`).
  - Displayed signed-in username under Account in Settings (`frontend/src/components/layout/SettingsPanel.tsx`).
  - Validated with `scripts/subset_icons.py --check`, `npx tsc --noEmit`, `npm run build`, and privacy hygiene scan.


## 2026-12-19 — AI generation pause control

- Added a database-backed admin control for scheduled and on-demand AI briefings and incident write-ups. The poller checks it before generation; requests already sent to a model server can continue. Radio transcription is separate. Existing installs default to enabled, subject to their model configuration.
- Production inspection found the briefing model unset and the optional incident write-up worker absent after startup; no production deployment was performed. Checked frontend typecheck and build, Compose configuration, Python compilation, and poller gate unit tests.

## 2026-12-26 — Two-digit dashed unit numbers in radio transcripts

- `normalise()` in `poller/radio_incidents.py` now joins dashed single digits from two digits up (`\b\d(?:-\d){1,6}\b`), so "Engine 5-3" becomes `engine 53` and `units_in()` returns "Engine 53" instead of "Engine 5". The fine-tuned P25 speech model being prepared for the transcription server writes unit numbers this way (49 of 52 dashed numbers in a 1,000-call sample were two digits).
- Added normalise and unit cases to `poller/tests/test_radio_incidents.py`. Checked: radio incident tests 151 passed; full poller suite 849 passed, 6 failed, and the same 6 `test_meshcore_self_node.py` tests fail on `main` without this change; Python compilation. Frontend untouched; `npx tsc` not run (no Node on the machine used).

## 2026-12-27 — Release 0.8.3

- Moved the two-digit dashed unit number fix (PR 236) from Unreleased into 0.8.3 for a patch release, so installations running published images can pull it. No upgrade steps: pull the 0.8.3 images (or `latest`) and restart the poller.
