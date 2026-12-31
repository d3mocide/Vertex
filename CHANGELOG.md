# Changelog

Changes are collected under **Unreleased** as pull requests merge into `main`. At release time, the entries that shipped move into a dated version section. This file describes changes that matter to users and operators; `TASK_LOG.md` keeps the detailed engineering history.

## Unreleased

These entries describe work pending the next release. Changes in a pull request are included only if that pull request merges before the release.

## [0.10.0] - 2026-12-31

### Added

- Ask Vertex: type a question such as "Any fires near home today?" and an AI model answers it from Vertex's own data: dispatch incidents, radio transcripts, aircraft and ships (now and over the last week), weather, roads, outages, wildfires and news. It shows what it checked and how far it looked. It can only read, never change anything, and questions go ahead of background AI work when `AI_SERVICE_TIERS` is on. Off until `ASK_MODEL` is set.

### Fixed

- Mark the right aircraft as military. The aircraft database's flags were misread, so about 29,600 aircraft on the FAA's privacy list (LADD), mostly business jets, were shown as military and about 23,400 military aircraft were not. This affects the military filter on the map.

### Security

- Update `glob`, a build-time dependency of the frontend, to 15.0.14 to fix an advisory about ignored folders being read (GHSA-w4g8-mp59-hhc3). It is not part of the shipped app.

### Upgrade notes

- To turn on Ask Vertex, set `ASK_MODEL` to your model's name and recreate the backend. It needs sign-in (`AUTH_ENABLED=true`), `SUMMARY_LLM_API_BASE` and a model that supports tool calls. Every signed-in user can use it. The data looked up for an answer is sent to that model server, so with a cloud provider it leaves your network; mesh messages and hospital radio channels are never included. There are no database changes.

## [0.9.1] - 2026-12-29

### Added

- Ship positions from Open Waters AIS, a free shared network that needs no account (non-commercial use). Set `OPENWATERS_AIS_ENABLED=true`. It works alongside a local AIS receiver, and a ship heard by both keeps its newest position. An optional personal token (`OPENWATERS_AIS_TOKEN`) raises the limits.

### Changed

- Admin → Health now reports the AIS poller as failing when it is connected but no ship position has arrived for 15 minutes, or when a source cannot be reached. Before, an open connection was enough to show it as healthy.

### Upgrade notes

- AISstream.io shuts down on 31 December 2026. To keep receiving ships without a receiver of your own, set `OPENWATERS_AIS_ENABLED=true` in `.env` and recreate the poller. AISstream is no longer used once this is on, so `AISSTREAM_API_KEY` can be removed. Open Waters is a volunteer network in beta, so coverage depends on receivers in your area.

## [0.9.0] - 2026-12-29

### Added

- Optionally let an AI model double-check how news stories are sorted. Set `NEWS_ENRICHMENT_MODEL` to have each story's topic, local relevance and emergency flag reviewed once; the word rules still apply until a verdict arrives and whenever the model is unavailable. The model can withdraw an emergency flag but can never raise one. The admin pause control covers it.
- Optionally let an AI model read dispatch calls the rules could not make sense of. Set `RADIO_REVIEW_MODEL` to have garbled reasons and addresses filled in, so fewer incidents are listed as "Other" and fewer real calls are lost. The model cannot rate a call serious, cannot change or hide one the rules rate serious, and an address counts only when the transcript contains it. The incident card says what was read by AI.
- Optionally tell the model server which AI requests are urgent. With `AI_SERVICE_TIERS=true` (LocalAI 5.2 or newer), incident write-ups, requested briefings and checks of news alerts go ahead of scheduled briefings and routine news sorting when the server is busy. Requests already running are not interrupted.

### Security

- Update `minimatch`, a build-time dependency of the frontend, to 11.0.25 to fix a moderate denial-of-service advisory (GHSA-p9q2-3w37-w9wr). It is not part of the shipped app.

### Upgrade notes

- The new AI features are off until configured in `.env`, and need `SUMMARY_LLM_API_BASE` (already set if AI briefings work). To turn on all three, set `NEWS_ENRICHMENT_MODEL` and `RADIO_REVIEW_MODEL` to your model's name and, on LocalAI 5.2 or newer, `AI_SERVICE_TIERS=true`; then recreate the poller. There are no database changes.

## [0.8.4] - 2026-12-28

### Added

- Mark doubtful words in the P25 call log. When the speech server reports how sure it was of each word (the fine-tuned P25 speech server does; OpenAI-style servers that send no word probabilities are unaffected), words under 0.5 get a dotted underline. Transcripts store these as a new `p25_recordings.transcription_words` column, added automatically on startup.

### Changed

- The street-name fixer may now also replace a street name that exists locally when the speech model was unsure of it, but only when that street does not fit the call (no such house number, or it does not cross the dispatched street) and exactly one similar street does. Names the model was sure of are still never touched.

## [0.8.3] - 2026-12-27

### Fixed

- Read P25 unit and call numbers that the transcript writes digit by digit with a dash ("Engine 5-3", "5-2 copies") as one number (Engine 53). Before, only dashed numbers of three or more digits were joined, so a two-digit unit was read as its first digit.

## [0.8.2] - 2026-12-19

### Added

- Add an admin control to pause and resume AI briefing and incident write-up generation. The setting survives restarts; requests already sent to a model server may continue. Radio transcription is unaffected. Existing installations keep their model configuration and generation remains enabled unless paused.

### Fixed

- Fix slow/missed P25 `RF Monitoring` updates by inspecting all active OP25 `channel_update` receivers (not only channel 0), pushing instant call start/end state to `radio:active` directly from the dedicated `radio` service's WebSocket audio receivers, polling OP25 every 1 s with a persistent HTTP client, hydrating `radio:active` on WebSocket connect, and showing simultaneous active receivers + last-seen talkgroup in `Comms`.
- Isolate `Flight Log` aircraft selection from global map `EntityDetail` so clicking or auto-selecting a flight no longer leaves an `EntityDetail` card floating over `Dashboard` or `Map` when switching tabs (only `Track on Map →` selects on the map).

### Upgrade notes

- To use the control with models currently disabled in the environment, pause generation in the admin Sitrep page first, restore the model settings, and restart the poller. Resume generation in the app when ready.

## [0.8.1] - 2026-12-19

### Fixed

- Fix mobile/iOS PWA bottom-bar overlap by reserving full clearance for `TacticalAudio` + `MobileNav` + `env(safe-area-inset-bottom)` across all operational pages, enforce a 16 px font-size floor on mobile inputs/selects to prevent iOS Safari focus auto-zoom, balance the `More` sheet grid with Home Indicator clearance, bring Plane-Fence badges and `Map →` jump links to mobile `Flight Log`, widen mobile touch targets on P25 playback/radar loop/entity close controls, and tighten narrow-screen `StatTiles` and MapLibre zoom clearance.

## [0.8.0] - 2026-12-19

### Added

- Include the approved Oregon and Washington region packs and shared regional providers in backend and poller images. Additional pack manifests can be mounted separately without replacing the bundled packs.
- Allow an OP25 observer to disable scanner-control commands while still receiving call information.
- Add a docked unified bottom bar with live P25 audio controls, channel selector, clickable entity telemetry counters (including APRS), and WebSocket health status.
- Add a Map quick-filter bar, unified mutually-exclusive right map inspector (`Layers`, `Zones`, `Entity`), and a dedicated `Satellite` entity overview panel.
- Add regional density clustering with 0px Scope-bracket tactical cluster plates across transit, traffic cameras, and MeshCore nodes, plus 2× HiDPI map icons and crisp SDF map labels.
- Add a 50-minute animated NEXRAD radar loop with timeline scrubbing on `Environment`, inline P25 recording playback with search and talkgroup filters in `P25 Call Log`, and Plane-Fence proximity, orbit, and geofence zone filters in `Flight Log`.
- Add incident-correlated traffic camera thumbnails across `Incidents` and `Infrastructure`, plus a dynamic unmount-free masonry layout (`Infrastructure` and `Environment`) and a live sector advisory strip in the Wall Display header.
- Add a `check_layer_docs.py` check (`make layer-docs-check` and CI) verifying every built-in map layer is documented in in-app Help.

### Changed

- Publish container images only for version tags whose exact commit passed the main-branch tests. Pushing to `main` alone no longer publishes images.
- Run backend, poller and radio application code from their images by default; the development override mounts local source. When upgrading an existing installation, remove any local Compose override that still mounts source or regional files over the image before relying on the bundled versions.
- Consolidate top-level navigation into a single frosted-glass header with clickable environment chips, move `Event Log` into Admin (`Events`), rebrand `Intel Feed` to Signal-first `News`, promote P25 `Dispatch Incidents` on `Incidents`, and default `Comms` to `P25 Call Log` when Mesh is idle.
- Gate regional map layers (`Fire Danger`, `Power Outages`, `Traffic Cameras`, and `MapQuickFilters` chips) on `/api/v1/capabilities`.
- Upgrade weather radar and GOES overlays to 512×512 HiDPI tiles stacked below basemap labels, add `scope=wide` NWS alert rendering below radar, and deduplicate/fold overlapping NWS/NWR weather alerts.
- Make the sticky `Incidents` map dynamically fill viewport height and balance Dashboard cards and telemetry strips across 1080p+ displays.

### Fixed

- Recover the map after a lost WebGL context while preserving its camera view.
- Restore local Whisper audio decoding by pinning a compatible PyAV release; add a decoding check to CI.
- Deduplicate P25 dispatch fire incidents when ASR drops house numbers on unit-matched follow-ups or when Fire Marshal pages cite an adjacent corner address within 250 m.
- Fix `RadarLayer` `forceVisible={false}` override, wrap all MapLibre mini-maps in `MapErrorBoundary`, and strip stray rounded corners across operational panels.

## [0.7.0] - 2026-12-18

First versioned release. Includes the real-time dashboard and map, radio audio and transcription, incident extraction and optional AI summaries, region packs, and self-hosted Docker images. See the [v0.7.0 release notes](https://github.com/d3mocide/Vertex/releases/tag/v0.7.0) for the release baseline.
