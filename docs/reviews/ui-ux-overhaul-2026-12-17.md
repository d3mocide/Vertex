# Vertex — UI/UX Review & Overhaul Tracker (2026-12-17)

Structured master tracker capturing the full live-app UI/UX audit (1920×1080 primary desktop target, 1280×800 HiDPI laptop check, Wall Display, Admin Console, and 390×844 mobile) combined with operator product direction.

Status legend (matches [`ENHANCEMENTS.md`](../../ENHANCEMENTS.md)):
`[ ]` pending · `[~]` in progress · `[x]` done · `[-]` deferred / needs decision

---

## 1. Product Direction & Design North Star

Vertex started as a map-centric live tracker and has evolved into an **operator-grade local feed classification, correlation, and logging platform** — centering on local SDR/P25 trunked radio dispatch and RF/mesh feeds augmented by real-world external APIs (NWS, traffic cameras, transit, utilities, aviation/maritime, local news).

### Non-Negotiable UX Principles
1. **1080p+ desktop is the primary workspace** (1920×1080 min); 1280–1440px (2× HiDPI laptops) and mobile must still degrade cleanly without off-screen clipping or buried panels.
2. **Match the internal benchmark**: **Admin Console** (`/admin`) and **Wall Display Mode** already feel cohesive because each has **one** navigation chrome, **one** status strip, crisp 0px geometry, and zero floating collisions. Bring the main workspace up to that same standard.
3. **Strict 0px tactical geometry**: Square corners throughout (except circular status dots / map markers), per [`CLAUDE.md`](../../CLAUDE.md) and [`docs/design/vertex-design-system.html`](../design/vertex-design-system.html). Retire the floating rounded pill audio player in favor of a docked, unified bottom bar.
4. **One source of truth per concept**: No triple-duplicated alerts, no competing map layer controls in two places, no contradictory dispatch counts or connection dots across views.
5. **Keep the dynamic top alert marquee (`AlertStatusBar`)**: It dynamically reflects live escalating situations and earns its persistent top slot; de-duplicate redundant alert banners elsewhere so it carries clear authority.

---

## 2. Architecture & Product Decisions (`D1`–`D6`)

| ID | Decision | Chosen Direction | Impacted Items | Status |
|----|----------|------------------|----------------|--------|
| **D1** | **Primary Desktop Navigation Shell** | **Top nav + no left `Sidebar`**, paired with a **Map-only quick-filter chip bar** (1-click entity toggles without opening the Layers drawer) and the **Unified Bottom Bar** carrying compact live entity counts. | `SHELL-03`, `SHELL-04`, `SHELL-05`, `MAP-07` | `[x]` |
| **D2** | **Top-Bar Environmental Summary** | **Drop `EnvBar`** (reclaiming 40px vertically everywhere) and place a compact clickable **environmental readout chip** in the desktop Header (matching Wall Display / Mobile `EnvChips`). | `SHELL-02`, `DASH-01` | `[x]` |
| **D3** | **Role of `Flight Log`** | **Regional Airspace Intelligence + ADS-B Archive** (inspired by **Plane-Fence**): highlight aircraft entering/near monitored zones, detect **circling / orbiting / loitering** tracks, and surface notable roles (medevac, military, law enforcement, fire) while retaining the searchable ADS-B history & trail archive. | `FLT-01`..`FLT-04`, `SHELL-05` | `[x]` |
| **D4** | **Fate of `Intel Feed` (Local RSS News)** | **Signal-first curated `News` workspace**: rebranded from `Intel Feed` / `psychology` icon to `News` / `newspaper` icon, defaulting to high-signal regional Safety, Weather, Transportation, and Government stories with a 1-click toggle to `All feeds`. | `IA-01`, `SHELL-05` | `[x]` |
| **D5** | **Fate of `Event Log`** | **Retire from main top-level nav → fold into Admin Console** (it predates `/admin` and analysts don't need raw system rows in primary nav). Move **SITREP export** into **Incidents** (and/or Header Export). | `IA-02`, `INC-04`, `SHELL-05` | `[x]` |
| **D6** | **Environment Radar Renderer & Feed Audit** | **High-res dark-native radar + full radar/satellite feed audit**: audit every radar/satellite feed currently wired up (`IEM`, `NOAA`, `Alerts`, `Bolts`, `Sat`, `GOES`, `Smoke`, etc.) for actual resolution & usefulness, then build a crisp dark-native high-res viewer. | `ENV-01`, `ENV-02`, `ENV-04` | `[x]` |

---

## 3. Master Tracking Table (All Findings & Operator Priorities)

### Track A — Shell, Navigation & Persistent Chrome (`SHELL`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `SHELL-01` | Keep dynamic `AlertStatusBar` marquee; de-duplicate redundant alert strips | P1 | `[x]` | `frontend/src/components/layout/AlertStatusBar.tsx`, `EnvBar.tsx`, `Sidebar.tsx` | Top `AlertStatusBar` marquee kept authoritative; retired duplicate alert strips from `EnvBar` and `Sidebar`. |
| `SHELL-02` | Retire middle `EnvBar` strip (reclaim 40px vertical space) | P0 | `[x]` | `frontend/src/App.tsx`, `frontend/src/components/layout/EnvBar.tsx`, `Header.tsx` | Removed 40px `EnvBar` strip; added compact clickable desktop `EnvChips` readout (`temp · wind · AQI · NWS badge`) in `Header`. |
| `SHELL-03` | Retire unused `Sidebar` click-out drawer & hidden logo-toggle behavior | P0 | `[x]` | `frontend/src/components/layout/Sidebar.tsx`, `Header.tsx`, `App.tsx` | Removed `Sidebar` from `App.tsx`; moved canonical Scope mark + VERTEX wordmark into `Header` (returns to Dashboard/Map cleanly) and preserved compact live entity counts in the Unified Bottom Bar. |
| `SHELL-04` | Build **Unified Bottom Bar** (docked 0px `TacticalAudio` + live entity counts + WS status) | P0 | `[x]` | `frontend/src/components/panels/TacticalAudio.tsx`, `ChannelsPanel.tsx`, `App.tsx` | Replaced floating rounded pill with docked full-width 0px Unified Bottom Bar outside scroll containers: P25 radio controls + `ChannelsPanel` pop-up + clickable live entity count chips + truthful WS/health badge. |
| `SHELL-05` | Consolidate top-level navigation & IA (from 9 flat tabs to focused workspaces) | P0 | `[x]` | `frontend/src/components/layout/Header.tsx`, `MobileNav.tsx`, `AdminApp.tsx` | Consolidated top-level nav to 8 focused workspaces (`Dashboard`, `Map`, `Incidents`, `Infrastructure`, `Environment`, `Comms`, `Flight Log`, `News`), retired `Event Log` into Admin Console (`Events` tab), and rebranded `Intel Feed` → `News`. |
| `SHELL-06` | Unify naming, icons, export entry points & single `<Header>` mount | P1 | `[x]` | `frontend/src/App.tsx`, `Header.tsx`, `MobileNav.tsx`, `IncidentsPanel.tsx` | Mounted single responsive `<Header />` with trimmed `VERTEX` hero wordmark and frosted-glass chrome, aligned MobileNav icons/labels, matched `Wall` button to utility icons, and placed `SITREP` export directly in `Incidents` header. |
| `SHELL-07` | Unify & make system/connection status truthful | P1 | `[x]` | `TacticalAudio.tsx`, `IntelPanel.tsx`, `CommsPanel.tsx`, `WallDisplay.tsx` | Unified Bottom Bar reports truthful `LIVE` / `DEGRADED` / `WS OFFLINE` (clickable to `/admin` for admins); `IntelPanel` and `CommsPanel` `StatusDot`s now reflect real `connected` / `meshStatus` state. |
| `SHELL-08` | Responsive safety for 1280–1440px HiDPI laptops & mobile (390px) | P2 | `[x]` | `Header.tsx`, `dashboard/sections.tsx`, `EntitySearchPanel.tsx` | Desktop nav tabs are single-line (`whitespace-nowrap`) with overflow-scroll so right controls never clip at 1280px; Wall `KpiTile` prevents label truncation; mobile `EntitySearchPanel` sits beside `Tools` at top instead of buried under `MobileGlanceSheet`. |

### Track B — Map Workspace & Overlay Architecture (`MAP`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `MAP-01` | Single mutually-exclusive right Map Inspector Drawer slot | P0 | `[x]` | `store.ts`, `LayersController.tsx`, `GeofenceController.tsx`, `EntityDetail.tsx` | Added `activeMapDrawer: 'layers' \| 'zones' \| 'entity' \| null` in `store.ts`; `Layers`, `Zones`, and `EntityDetail` now share one mutually-exclusive right inspector slot with Escape-to-close and aligned bounds above the docked bottom bar. |
| `MAP-02` | Dark-theme 0px MapLibre zoom/compass controls & visibility gating | P0 | `[x]` | `frontend/src/index.css`, `frontend/src/components/Map.tsx` | Styled `.maplibregl-ctrl-group`/`.maplibregl-ctrl-icon` dark onyx with 0px corners outside `@layer` (moved `@media` block out of `@layer base`); added `.map-controls-hidden` gating for `wallMode` and non-map tabs in `App.tsx`. |
| `MAP-03` | Move `Custom Layers` from `Zones` into `Layers` + fix semantic icon colors | P1 | `[x]` | `GeofencePanel.tsx`, `LayersController.tsx`, `CustomLayersTab.tsx` | Relocated `CustomLayersTab` into `LayersController` (`Built-in` / `Custom` tabs) and removed it from `GeofencePanel`; applied semantic signal colors (`LAYER_ICON_COLOR`) to every built-in layer tile icon. |
| `MAP-04` | Make desktop `EntitySearchPanel` list collapsible / on-demand | P1 | `[x]` | `frontend/src/components/panels/EntitySearchPanel.tsx` | Collapsed entity list by default on desktop until the user types, opens filters, or clicks the inline count/chevron toggle (`Escape` collapses cleanly). |
| `MAP-05` | Fix `EntityDetail` missing distance & clean up map backdrop bleed | P2 | `[x]` | `frontend/src/components/panels/entity/AircraftOverview.tsx`, `App.tsx` | Added Haversine distance fallback from `DEFAULT_CENTER` in `AircraftOverview` for parity with `EntitySearchPanel`; frosted non-map pages over `DashboardBackdrop` instead of leaking map boxes. |
| `MAP-06` | Remove duplicate `Wall Mode` button & sidebar layer redundancy | P1 | `[x]` | `Header.tsx`, `DesktopDashboard.tsx`, `App.tsx` | Removed duplicate `Wall Mode` button from Dashboard map card; switched non-map page backdrop to frosted `DashboardBackdrop`; retired sidebar duplicate layer controls. |
| `MAP-07` | Add Map-only quick-filter chip bar (replaces sidebar's 1-click toggles) | P0 | `[x]` | `frontend/src/components/panels/MapQuickFilters.tsx`, `App.tsx` | Added frosted 0px bottom-left quick-filter chip bar on the Map view (Air, Sea, Rail, Bus, APRS, Fire, Dispatch, Mesh, Gauges, Bolts, Radar, Cams) with live counts, semantic icon colors, and collapse toggle. |

### Track C — Incidents Hub (Primary Operator Pillar) (`INC`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `INC-01` | Elevate Incidents as the central P25 dispatch & multi-source correlation hub | P0 | `[x]` | `frontend/src/components/panels/IncidentsPanel.tsx`, `RadioIncidents.tsx` | Promoted P25 `Dispatch Incidents` immediately below the AI Briefing with active/significant count header, followed by NWS Alerts and Traffic/System feeds. |
| `INC-02` | Correlate nearby traffic cameras directly onto incidents | P0 | `[x]` | `IncidentsPanel.tsx`, `RadioIncidents.tsx`, `CameraModal.tsx`, `InfrastructureGrid.tsx` | Matched nearest live traffic camera (≤ 2.5 km) straight onto geolocated P25 dispatch cards with live thumbnail, distance badge, and 1-click `CameraModal` expansion. |
| `INC-03` | Reconcile conflicting Dispatch counts across views | P1 | `[x]` | `DesktopDashboard.tsx`, `IncidentsPanel.tsx`, `dashboard/useDashboardData.ts` | Standardized active dispatch KPI across Dashboard and Incidents on the same active significant definition (severity ≥ 3, plus explicit 24h significant / routine breakdown). |
| `INC-04` | Fix NWS alert card contrast + relocate `SITREP` export here | P1 | `[x]` | `IncidentsPanel.tsx`, `EventLogPanel.tsx` | Fixed NWS alert headline/body/footer contrast (`text-on-surface/90`, `text-on-surface/80`, `text-on-surface-variant`) and placed `SITREP` download directly in the Incidents header. |

### Track D — Infrastructure Overhaul (`INFRA`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `INFRA-01` | Redesign Infrastructure layout around operational correlation & transit | P0 | `[x]` | `frontend/src/components/panels/InfrastructureGrid.tsx`, `frontend/src/components/panels/infrastructure/` | Added 4-tile operational status strip (`Incident Cameras`, `On the Road Now`, `Active Transit`, `Cameras Online`) above a hero `Incident-Correlated Cameras` grid and reorganized lower roadway/transit/utility sections. |
| `INFRA-02` | Incident-linked camera browser (smart sorting + live incident badges) | P0 | `[x]` | `InfrastructureGrid.tsx`, `CameraModal.tsx` | Matched active P25 dispatch and roadway incidents to nearest traffic cameras (≤ 2.5 km), pinned them in a top hero grid with `P25 DISPATCH` / `ROAD` badges and `Open →` jump to Incidents, and sorted incident-linked cameras ahead of general feeds. |
| `INFRA-03` | Elevate rail & transit operations (service alerts, live lines, disruptions) | P1 | `[x]` | `frontend/src/components/panels/InfrastructureGrid.tsx`, `infrastructure/TransitCard.tsx` | Promoted `TransitCard` to the top of the right operational column alongside roadway status instead of burying it beneath sign/delay lists. |
| `INFRA-04` | Clean up traffic data noise & cryptic controls | P1 | `[x]` | `InfrastructureGrid.tsx`, `infrastructure/IncidentsNow.tsx`, `incidentUtils.ts` | Deduplicated identical solo/delay entries in `triageIncidents`, suppressed redundant verbatim location descriptions in `IncidentsNow`, renamed `LDI` toggle label to `Daylight Img` with full tooltip, and removed stray `rounded-sm`. |

### Track E — Environment & Radar Redesign (`ENV`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `ENV-01` | Redesign Environment page layout for scannable hierarchy | P1 | `[x]` | `frontend/src/components/panels/EnvironmentPanel.tsx`, `frontend/src/components/panels/environment/` | Rebalanced Environment into a clean 1080p 2-column hero (`Weather Radar` + `Outlook`) directly beneath alert banners and the 4-tile conditions strip, with Fire/Smoke, Nearby Conditions, Geohazards, and NOAA Weather Radio below. |
| `ENV-02` | Make Weather Radar look clean, sharp, and dark-native | P0 | `[x]` | `frontend/src/components/panels/environment/RadarMiniMap.tsx`, `RadarReflectivityLayer.tsx`, `RadarLayer.tsx`, `GOESLayer.tsx` | Upgraded WMS rasters to 512×512 HiDPI (`tileSize: 256`) placed below basemap `symbol` labels; enabled interactive pan/zoom with dark controls, `Reset`, `Full Map →`, mutually exclusive `NOAA Mosaic` / `NEXRAD Site` selector, and dBZ color scale legend; removed dimming filter, vignette, and conic sweep. |
| `ENV-03` | Fix `Next 24 Hours` forecast horizontal clipping | P2 | `[x]` | `frontend/src/components/panels/environment/ForecastStrip.tsx` | Added right-edge dark fade cue, trailing padding, and `Scroll →` affordance when >8 hourly columns exist. |
| `ENV-04` | Audit all radar & satellite feeds for resolution and operational value | P1 | `[x]` | `RadarMiniMap.tsx`, `RadarReflectivityLayer.tsx`, `RadarLayer.tsx`, `GOESLayer.tsx`, `SmokeLayer.tsx` | Completed feed audit (Section 4.1 below): standardized NOAA nowCOAST mosaic & GOES IR Ch 13 on 512×512 HiDPI under basemap labels, kept IEM NEXRAD site as an explicit mutually-exclusive toggle, and kept daytime-only visible satellite (`SmokeLayer`) on full Map layers. |

### Track F — Dashboard & Wall Display (`DASH`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `DASH-01` | Make Desktop Dashboard fit 1920×1080 cleanly above the fold | P1 | `[x]` | `frontend/src/components/panels/DesktopDashboard.tsx`, `dashboard/sections.tsx` | Combined retired `EnvBar` + docked bottom bar with tuned middle-row viewport heights (`lg:h-[52vh] lg:min-h-[390px] lg:max-h-[520px]`) so KPIs, Live Map, AI Briefing, Situation, and the bottom strip fit cleanly on 1080p. |
| `DASH-02` | Improve cold-start / sparse KPI sparklines | P2 | `[x]` | `frontend/src/components/panels/dashboard/sections.tsx` | Compacted sparse KPI sparklines (`barHeight = 14` when ≤ 2 non-zero buckets) so cold-start tiles stay tight and balanced. |
| `DASH-03` | Fix mid-line text clipping in `AI Briefing` & `Situation` cards | P2 | `[x]` | `DesktopDashboard.tsx`, `WallDisplay.tsx`, `dashboard/sections.tsx` | Tuned `AI Briefing` max height (`lg:max-h-[60%]`) with clean internal scrolling so `Full Briefing` and Situation entries aren't sliced mid-baseline. |
| `DASH-04` | Fix Wall Display KPI label truncation on <1440px viewports | P2 | `[x]` | `frontend/src/components/panels/WallDisplay.tsx`, `dashboard/sections.tsx` | Prevented `KpiTile` header labels from collapsing to 2-letter ellipses on narrower viewports. |

### Track G — Comms Polish (`COMMS`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `COMMS-01` | Smart default sub-tab (avoid landing on empty disconnected Mesh Chat) | P1 | `[x]` | `frontend/src/components/panels/CommsPanel.tsx` | Persisted last chosen sub-tab in `localStorage` and defaulted to `P25 Call Log` when Mesh is disconnected/empty. |
| `COMMS-02` | Fix `NodeRow` text collision in Topology Proximity | P1 | `[x]` | `frontend/src/components/panels/CommsPanel.tsx` | Added `min-w-0 flex-1` on left container and `shrink-0 whitespace-nowrap` on `{km} KM` badge; also fixed `SpectralMonitor` implicit 3-column grid collision (`col-span-3` inside `grid-cols-1`). |
| `COMMS-03` | Fix broken token typo `text-cyan-ais` & disabled Mesh search styling | P2 | `[x]` | `frontend/src/components/panels/CommsPanel.tsx` | Replaced all `cyan-ais` typos with `cyan-adsb`, added `disabled:cursor-not-allowed` + muted copy for offline Mesh compose input, removed stray `rounded-sm`/`rounded-full` on cards/badges. |
| `COMMS-04` | Tighten Comms P25 & Mesh workflows alongside docked audio bar | P2 | `[x]` | `CommsPanel.tsx`, `P25CallLog.tsx`, `TacticalAudio.tsx` | Docked `TacticalAudio` outside scroll containers with `ChannelsPanel` pop-up and `APRS` entity count chip so P25 call log & RF monitors never overlap floating controls. |

### Track H — Flight Log Bug Fix & Redesign (`FLT`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `FLT-01` | Wrap `FlightLogPanel` map in `<MapErrorBoundary>` (crash bug) | P0 | `[x]` | `frontend/src/components/panels/FlightLogPanel.tsx`, `RadioIncidents.tsx`, `environment/RadarMiniMap.tsx` | Wrapped `<FlightMiniMap />`, `<IncidentMap />`, and `<RadarMiniMapCanvas />` in `<MapErrorBoundary>` so WebGL failures never crash the app; removed stray `rounded-sm` on containers. |
| `FLT-02` | Un-crush the aircraft list (move 4 summary KPIs out of the list column) | P0 | `[x]` | `frontend/src/components/panels/FlightLogPanel.tsx` | Moved `Traffic Summary` into a compact 5-tile horizontal top strip (`Observed`, `Currently Live`, `Close ≤15km`, `Avg Altitude`, `Peak Altitude`), giving the aircraft list full column height and syncing initial/window-change loads immediately. |
| `FLT-03` | Eliminate blank initial map + clarify toolbar groups | P1 | `[x]` | `frontend/src/components/panels/FlightLogPanel.tsx` | Auto-selected top alert/orbiting/notable/live flight on desktop load and separated toolbar into labeled `Window` and `Refresh` control groups. |
| `FLT-04` | Refocus Flight Log on Plane-Fence regional awareness & circling detection | P1 | `[x]` | `frontend/src/components/panels/FlightLogPanel.tsx` | Added Plane-Fence regional proximity (`Close ≤15km` chip & distance badges) and client-side `detectOrbit()` circling/loitering analysis over live tracks and historical trails (`Orbiting` filter chip + `ORBITING` badge + turn count readout). |

### Track I — Condensed Feeds, Settings & Docs (`IA`)

| ID | Item | Pri | Status | Primary Files | Notes / Target Outcome |
|----|------|-----|--------|---------------|------------------------|
| `IA-01` | Rebrand & condense `Intel Feed` (local RSS news) | P1 | `[x]` | `frontend/src/components/panels/IntelPanel.tsx`, `Header.tsx`, `MobileNav.tsx` | Renamed `Intel Feed` → `News`, replaced `psychology` icon with `newspaper`, and added Signal-first default filtering (Safety, Weather, Transportation, Government local/emergency stories) with 1-click toggle to `All feeds`. |
| `IA-02` | Retire/demote `Event Log` from top-level navigation | P1 | `[x]` | `frontend/src/components/panels/EventLogPanel.tsx`, `Header.tsx`, `MobileNav.tsx`, `AdminApp.tsx` | Removed `Event Log` from primary desktop/mobile nav, moved `<EventLogPanel />` into Admin Console (`Events` tab), and relocated `SITREP` export to `Incidents`. |
| `IA-03` | Polish `SettingsPanel` (show signed-in username, clean up signpost prose) | P2 | `[x]` | `frontend/src/components/layout/SettingsPanel.tsx` | Displays signed-in `username` under `ACCOUNT` and removed the layer-discovery signpost prose. |
| `IA-04` | Update in-app Documentation (`HelpPanel`) to match new shell & IA | P2 | `[x]` | `frontend/src/docs/content.tsx` | Updated `Getting Started`, `Interface & Navigation`, and `Map Layers` chapters to match the 8-tab shell, Unified Bottom Bar, Map Quick Filters, Unified Inspector, Incidents camera correlation, Environment Radar, News, Flight Log, and Admin Events. |

---

## 4. Recommended Implementation Sequence (100% Coverage)

Every item in Section 3 maps cleanly into five shippable phases:

### Phase 1 — Stability & Instant Visual Polish (Low-Risk Quick Wins)
- `FLT-01` (wrap Flight Log map in `MapErrorBoundary`)
- `MAP-02` (dark 0px MapLibre controls + hide on Wall Mode & non-map tabs)
- `COMMS-02`, `COMMS-03` (`NodeRow` wrapping fix + `text-cyan-ais` typo + disconnected input state)
- `INC-04` (NWS alert text contrast)
- `INFRA-04` (dedupe delays, stop duplicate location lines, clarify `LDI` label)
- `ENV-03` (`Next 24 Hours` right-edge clipping)
- `IA-03` (show signed-in username in Settings)

### Phase 2 — Unified Shell, Unified Bottom Bar & Chrome Cleanup *(D1, D2 decided)*
- `SHELL-02` (retire `EnvBar` → add compact clickable environmental readout chip in Header)
- `SHELL-03` (retire unused `Sidebar` click-out drawer)
- `SHELL-04` (docked 0px **Unified Bottom Bar**: P25 radio + compact live entity counts + truthful connection status)
- `SHELL-01`, `SHELL-06`, `SHELL-07`, `SHELL-08` (single `<Header>`, de-duplicated alerts, unified status & exports, responsive 1280px & mobile fixes)
- `MAP-06` (remove duplicate Wall button & backdrop bleed)

### Phase 3 — Map Workspace & Inspector Unification
- `MAP-01` (single mutually-exclusive right drawer for `Layers` / `Zones` / `Entity Detail`)
- `MAP-07` (Map-only 1-click quick-filter entity chip bar)
- `MAP-03` (move `Custom Layers` into `Layers` + semantic icon colors)
- `MAP-04` (collapsible desktop `EntitySearchPanel`)
- `MAP-05` (`EntityDetail` distance parity)

### Phase 4 — Core Operational Pages: Incidents, Infrastructure & Environment *(D6 decided)*
- `INC-01`, `INC-02`, `INC-03` (Incidents as P25 dispatch + camera correlation hub, unified dispatch counts, SITREP export)
- `INFRA-01`, `INFRA-02`, `INFRA-03` (Infrastructure rework: incident-correlated cameras + elevated transit ops)
- `ENV-04`, `ENV-01`, `ENV-02` (Radar & satellite feed audit, Environment layout pass, high-res dark-native radar overhaul)
- `DASH-01`, `DASH-02`, `DASH-03`, `DASH-04` (Dashboard clean 1080p single-screen fit, sparklines, Wall Display tuning)

### Phase 5 — IA Consolidation, Comms, Airspace Intelligence & Docs *(All decisions resolved)*
- `SHELL-05`, `IA-02` (retire `Event Log` from main nav → fold into Admin Console; move `SITREP` export to Incidents)
- `IA-01` (curated Signal-first `News` experience replacing raw RSS firehose)
- `COMMS-01`, `COMMS-04` (smart default sub-tab + bottom bar audio sync + Spectral Health layout fix)
- `FLT-02`, `FLT-03`, `FLT-04` (Flight Log layout overhaul + Plane-Fence zone proximity & circling/orbiting detection)
- `IA-04` (update in-app Help documentation to match final IA)

### 4.1 Radar & Satellite Feed Audit (`ENV-04`)

| Feed / Layer | Source | Finding | Action Taken |
|--------------|--------|---------|--------------|
| **NOAA Mosaic** (`RadarReflectivityLayer.tsx`) | NOAA nowCOAST CONUS WMS | Requested `256×256` WMS tiles and rendered above basemap labels, obscuring roads/cities. | Upgraded to `512×512` HiDPI (`tileSize: 256`), inserted below basemap `symbol` layers (`beforeId`), made default regional radar in `RadarMiniMap`. |
| **NEXRAD Site** (`RadarLayer.tsx`) | IEM `ridge::<SITE>-N0B-0` + `nexrad-n0q` fallback | Single-site radial scan painted over map labels and could overlap NOAA Mosaic simultaneously. | Inserted below basemap `symbol` layers with subtle contrast/saturation boost; made mutually exclusive with `NOAA Mosaic` in `RadarMiniMap`. |
| **IR Satellite** (`GOESLayer.tsx`) | NOAA nowCOAST GOES-West IR Ch 13 WMS | Requested `256×256` tiles above labels. | Upgraded to `512×512` HiDPI (`tileSize: 256`), inserted below `symbol` layers at `0.5` opacity; kept as `IR Sat` toggle. |
| **Visible Sat / Smoke** (`SmokeLayer.tsx`) | Visible satellite imagery | Daytime-only (black at night); low value in always-on Environment mini-map. | Kept as opt-in `Visible sat` layer in full Map `LayersController` only. |
| **Environment Radar Framing** (`RadarMiniMap.tsx`) | MapLibre dark basemap | Dimming `brightness(0.85)` filter, dark bottom vignette, spinning conic sweep, and `interactive: false` at z=6.5 made radar look muddy and non-interactive. | Removed filter/vignette/sweep, enabled pan & zoom + dark 0px nav controls + `Reset` / `Full Map →` + NEXRAD dBZ color scale legend (`5–65+ dBZ`). |

---

## 5. Verification Checklist (Per Phase)

Before marking any item `[x]`:
- [x] `python3 scripts/subset_icons.py --check` passes (`icon font subset is current`).
- [x] `cd frontend && npx tsc --noEmit` exits 0 with zero errors.
- [x] `cd frontend && npm run build` succeeds cleanly.
- [x] Visual check at **1920×1080** (primary), **1280×800** (HiDPI laptop), and **390×844** (mobile).
- [x] Design-system compliance check (0px radius, Tailwind tokens only, semantic signal colors, Roboto Mono for data, Material Symbols only).
- [x] Privacy & repository hygiene diff scan (per `CLAUDE.md`) returns zero private paths/IPs/secrets.
