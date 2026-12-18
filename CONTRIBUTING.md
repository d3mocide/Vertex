# Contributing

Thanks for helping. Vertex is a small project, so keep changes focused and easy to review.

## Setup

```bash
cp .env.example .env
cp config/sources.example.yml config/sources.yml
docker compose up -d                # full stack
cd frontend && npm install && npm run dev   # hot-reload frontend
```

## Before you open a pull request

```bash
cd frontend && npx tsc --noEmit                 # must print nothing
docker compose config --quiet
cd poller && pytest tests/                       # and: cd backend && pytest tests/
```

CI runs the same checks. Add or update tests for behaviour you change, and add an entry to `TASK_LOG.md`.

Update [`CHANGELOG.md`](CHANGELOG.md) in every pull request. Add a concise entry under **Unreleased** that explains the effect for users or operators. A release-preparation PR instead moves the entries being released into their version section. Use Added, Changed, Fixed, or another fitting category; maintenance-only changes can use Maintenance. Include upgrade steps or compatibility changes when needed. For automated dependency PRs, a maintainer adds the entry before merging. Resolve concurrent changelog edits by keeping the entries from both changes.

## Cutting a release

1. Choose a version and review everything under **Unreleased** against the changes actually merged into `main`. Move the shipped entries into a dated version section and leave a fresh **Unreleased** section for future work. Commit and merge that changelog update.
2. Verify that the exact release commit on `main` has passed the Tests workflow. Push a `vMAJOR.MINOR.PATCH` tag pointing to that commit. The tag triggers the image workflow; an ordinary push to `main` does not publish images.
3. Verify the image workflow succeeded and the four full-version image tags are available. Publish the GitHub release using the matching changelog section as release notes. Note any migration or rollback steps.
4. Deploy separately when ready, pinning the intended release or commit tag and keeping a known-good rollback point. Publishing images does not update a running installation.

Use 0.x versions while the project is pre-1.0. Increase the patch version for compatible fixes and the minor version for larger feature sets or compatibility changes; explain breaking changes explicitly.

## Conventions

- Frontend: TypeScript strict, Tailwind tokens only, follow the design system in `docs/design/vertex-design-system.html`.
- Python: async throughout; configuration via `config.py` (Pydantic Settings) and `.env.example`.
- Pin new dependencies to exact versions and audit them (`npm audit`, `pip-audit`).
- Full agent/contributor rules, including map-layer and design-system rules, are in [`CLAUDE.md`](CLAUDE.md).

## Region packs

Local data sources (traffic, outages, and so on) live in region packs under `regions/`. Copy `regions/_template/`, describe your sources in `pack.yml`, and run `make pack-check`. The format and the plan for declarative providers are in `docs/architecture/region-packs.md`.

## Keep it private

Never commit secrets, personal paths (`/home/<you>/…`), hostnames, LAN IPs, or real home/receiver coordinates, and check screenshots before including them. Details are in the *Privacy & Repository Hygiene* section of `CLAUDE.md`.
