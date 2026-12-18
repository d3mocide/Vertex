# Changelog

Changes are collected under **Unreleased** as pull requests merge into `main`. At release time, the entries that shipped move into a dated version section. This file describes changes that matter to users and operators; `TASK_LOG.md` keeps the detailed engineering history.

## Unreleased

These entries describe work pending the next release. Changes in a pull request are included only if that pull request merges before the release.

### Added

- Include the approved Oregon and Washington region packs and shared regional providers in backend and poller images. Additional pack manifests can be mounted separately without replacing the bundled packs.
- Allow an OP25 observer to disable scanner-control commands while still receiving call information.

### Changed

- Publish container images only for version tags whose exact commit passed the main-branch tests. Pushing to `main` alone no longer publishes images.
- Run backend, poller and radio application code from their images by default; the development override mounts local source. When upgrading an existing installation, remove any local Compose override that still mounts source or regional files over the image before relying on the bundled versions.

### Fixed

- Recover the map after a lost WebGL context while preserving its camera view.
- Restore local Whisper audio decoding by pinning a compatible PyAV release; add a decoding check to CI.

## [0.7.0] - 2026-12-18

First versioned release. Includes the real-time dashboard and map, radio audio and transcription, incident extraction and optional AI summaries, region packs, and self-hosted Docker images. See the [v0.7.0 release notes](https://github.com/d3mocide/Vertex/releases/tag/v0.7.0) for the release baseline.
