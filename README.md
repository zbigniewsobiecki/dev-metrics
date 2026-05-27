# dev-metrics

Local-first SDLC metrics platform. Ingest raw data from **GitHub** and **Jira** into a local SQLite database, then serve a dashboard with the metrics that actually inform team decisions — DORA four keys, flow metrics + Cumulative Flow Diagram, **flow efficiency with per-cause gate breakdown** (code-review / QA / deploy / external-blocker), PR cycle time breakdown, review health + iteration count, sprint say-do ratio, CI/CD pipelines health, outliers (including status-hop "ping-pong" tickets), bottlenecks, hotspots.

## Principles

- **Team-level aggregation.** No engineer leaderboards. Ever. (See [`docs/anti-patterns.md`](docs/anti-patterns.md).)
- **Medians + percentiles, never lone means.** All distributional metrics report P50/P75/P85/P95 in skew-honest boxplots.
- **Honest small-sample reporting.** Every distributional card carries a colour-coded `n=` badge: red <30, amber 30–100, green ≥100. No bootstrap CIs because the badge captures the honesty signal at 1% of the cost.
- **SPACE-framework framing.** Every metric is tagged with which SPACE dimension(s) it serves (Satisfaction / Performance / Activity / Communication / Efficiency) — reinforces the multidimensional stance and discourages collapsing the dashboard into "the one number."
- **Definitions alongside data.** Every metric surfaces its definition, formula, CHAOSS ID, sample size, SPACE dimensions, and proxy disclosure.
- **Prerequisites validated.** If a metric can't be computed honestly (e.g., workflow lacks waiting states for flow efficiency, or a Jira board has no column configuration for CFD), the UI shows a warning — not a wrong number.
- **Trends inline.** 12-week trend sparklines live on every distributional metric card. No standalone `/trends` page; trend lives next to the snapshot.
- **Actionable empty-states.** Where a metric has no data, the UI surfaces the likely cause (config, sync window, deploy strategy) with a docs link — never an empty card.
- **Raw JSON preserved.** Every API response is stored alongside normalized columns so fields can be re-derived without re-fetching.

## Quickstart

```bash
pnpm install
pnpm dev-metrics init           # interactive credential setup
pnpm dev-metrics sync --from 2025-01-01 \
  --repos owner/repo1,owner/repo2 \
  --jira-projects ABC,XYZ
pnpm dev-metrics serve          # open http://localhost:4711
```

## Query CLI

For terminal + automation use there's a first-class query CLI. No URL-assembly, no `curl`, no `jq` — and `serve` does **not** need to be running (the CLI reads directly from SQLite via the same shared handlers the HTTP routes use).

```bash
# Discover every metric (id, category, SPACE, one-liner)
pnpm dev-metrics list

# DORA for the last month, filtered to a team
pnpm dev-metrics get dora --from 30d --team platform

# PR cycle time breakdown, piped through jq externally if you want
pnpm dev-metrics get pr-cycle --from 30d --team platform --json | jq .data

# 12-week trend of PR pickup P85
pnpm dev-metrics trend pr_cycle_pickup --percentile p85 --weeks 12

# Drill-through
pnpm dev-metrics pr 12345
pnpm dev-metrics issue ACME-123

# Scope + boards + catalog — same shape as the HTTP routes
pnpm dev-metrics scope --from 30d
pnpm dev-metrics boards
pnpm dev-metrics catalog
```

Defaults: `--from` is **30 days ago**, `--to` is **now**. Env vars `DEV_METRICS_FROM`, `DEV_METRICS_TO`, `DEV_METRICS_REPOS`, `DEV_METRICS_JIRA_PROJECTS`, `DEV_METRICS_TEAM` override defaults; explicit flags beat env. Output is a human table in a TTY, JSON envelope when piped; `--json` / `--table` / `--csv` are explicit overrides.

Exit codes: `0` success, `1` unexpected error, `2` misuse (unknown metric, bad flag), `3` prereq missing (e.g. no board configured for CFD), `4` DB not initialised (run `dev-metrics sync` first).

`dev-metrics get <metric> --help` surfaces the metric's definition, formula, prerequisites, proxy disclosure, SPACE dimensions, and an example invocation.

## Linked work (Jira ↔ GitHub stitching)

Every synced PR and commit is scanned for Jira-key references (branch ref, PR title, PR body, commit messages + Git trailers). Matches are persisted to `jira_issue_pr_links` / `jira_issue_commit_links` with **per-row provenance** — each row records its `source` (branch / title / body / commit_msg / commit_footer), `confidence` tier (`strong` / `medium` / `weak`), and the matched `context_snippet`. Links only land if the key's project prefix is present in `jira_projects` — the allowlist is the main false-positive defence against tokens like `UTF-8`, `RFC-2119`, or `CVE-2023-1234`.

```bash
# What ships this ticket?
pnpm dev-metrics links --issue ACME-6683

# What tickets does this PR reference?
pnpm dev-metrics links --pr 3891

# Only medium-or-better links (default), or loosen to see debug-tier rows
pnpm dev-metrics links --issue ACME-6683 --min-confidence weak

# Aggregates: counts by confidence / source / project
pnpm dev-metrics links --stats

# Rebuild every link from stored raw_json (no GitHub/Jira calls)
pnpm dev-metrics maintenance relink

# After removing a Jira project from config, drop its orphaned links
pnpm dev-metrics maintenance cleanup-orphan-links --dry-run
pnpm dev-metrics maintenance cleanup-orphan-links
```

The `issue <key>` and `pr <id>` drill-through commands include a "linked PRs / commits / issues" section — the primary issue for a PR is marked explicitly. Confidence tiers: matches inside code fences or URLs are rejected outright; lowercase / mixed-case keys (`Acme-1234`) match but are demoted one tier to signal a broken convention.

**Optional: Atlassian dev-status corroboration.** Set `jira.devStatusLinking: true` in config to have sync query Atlassian's dev-status API per issue and write corroborating `source=dev_status_api` / `confidence=strong` rows — see [`docs/configuration.md`](docs/configuration.md) for caveats (silent on empty / 404 tenants; costs ~2 API calls per synced issue).

## Commands

| Command | Purpose |
|---|---|
| `dev-metrics init` | Write example config, create SQLite DB, prompt for credentials, validate |
| `dev-metrics sync` | Pull GitHub + Jira data incrementally |
| `dev-metrics sync --source github` | GitHub only |
| `dev-metrics sync --source jira` | Jira only |
| `dev-metrics sync --full-resync` | Ignore watermarks, re-fetch everything |
| `dev-metrics serve` | Start local HTTP + web UI |
| `dev-metrics list` | List every available metric (id, category, SPACE, definition) |
| `dev-metrics get <metric>` | Fetch a single metric (or metric group) from the local SQLite DB |
| `dev-metrics trend <metric>` | 12-week on-demand trend for metrics that support it |
| `dev-metrics pr <id>` / `issue <key>` | Drill-through PR / issue detail |
| `dev-metrics scope` / `boards` / `catalog` | Meta commands matching `/api/scope-summary` / `/api/boards` / `/api/metrics/catalog` |

## Frontend

The dashboard is an editorial, honesty-first React + TypeScript app. Key conventions:

- **OKLCH design tokens** with first-class light and dark themes; `prefers-color-scheme` default, manual toggle in the header, persisted in localStorage.
- **Chart primitive layer** over Recharts: every chart shares tooltip, legend, axis, gradient, and fade-in reveal behaviour. Six-entry palette defined in tokens.
- **Editorial typography**: Inter (sans) + JetBrains Mono (mono), self-hosted via `@fontsource`; 5-step size scale; tabular numerics via `.num`.
- **Keyboard-first controls**: collapsible sidebar navigation, date-range picker with presets, searchable multi-select popovers, segmented toggles.
- **Honesty as design voice**: small-N colour-coded accent strip on every card, `PrereqWarning` replacing faded yellow boxes, footer declaration always present.
- **CI-enforced patterns**: skeleton loading, `ErrorCard` with retry, redesigned `EmptyState` — all audited against regressions in `web/src/audits/`.

See [`docs/design-system.md`](docs/design-system.md) for the full reference (tokens, typography, charts, components, controls, integration conventions).

## Documentation

- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Metric definitions](docs/metrics.md)
- [Configuration](docs/configuration.md)
- [API authentication](docs/api-auth.md)
- [Sync semantics](docs/sync.md)
- [Anti-patterns this tool refuses to support](docs/anti-patterns.md)

## Why not DevLake?

[Apache DevLake](https://github.com/apache/incubator-devlake) is broader (30+ connectors) and battle-tested. If you want enterprise breadth with Docker + MySQL + Grafana, use it. This tool exists for the local-first, single-user, TypeScript-native, SQLite-portable case where DevLake is overkill.

## License

MIT
