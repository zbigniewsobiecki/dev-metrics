# Architecture

```
    ┌──────────────┐       ┌──────────────┐
    │  GitHub API  │       │  Jira Cloud  │
    └──────┬───────┘       └──────┬───────┘
           │                      │
           ▼                      ▼
    ┌──────────────────────────────────┐
    │  dev-metrics sync                │
    │  (Octokit + jira.js + watermarks)│
    └──────────────┬───────────────────┘
                   ▼
         ┌───────────────────┐
         │   SQLite (local)  │   normalized + raw_json
         └─────────┬─────────┘
                   ▼
         ┌───────────────────┐
         │  Metrics engine   │   DORA, flow, PR cycle, …
         └─────────┬─────────┘
                   ▼
         ┌───────────────────┐
         │  Hono HTTP server │   /api/metrics/*
         └─────────┬─────────┘
                   ▼
         ┌───────────────────┐
         │  React dashboard  │
         └───────────────────┘
```

## Data flow

1. **Sync** — CLI orchestrates incremental fetches per watermark. Octokit handles GitHub (REST + GraphQL hybrid, ETag conditional requests, throttling). `jira.js` handles Jira via the new `/search/jql` endpoint with `nextPageToken` pagination.
2. **Storage** — SQLite with drizzle ORM. Every row in every resource table has a `raw_json` column alongside normalized fields so we can re-derive data later without re-fetching.
3. **Metrics** — pure-SQL + TypeScript computation layer. Every metric carries its definition, formula, CHAOSS ID, prerequisites, and proxy source alongside the value.
4. **Server** — Hono HTTP app exposes `/api/metrics/*` endpoints with filter query params (timeframe, repo, jira project, team, bot-inclusion, business-hours).
5. **UI** — React + Vite SPA consumes the API. All filter state in URL query params. Every metric surface shows its metadata alongside the number.

## Schema

See [`src/db/schema.ts`](../src/db/schema.ts). Tables are prefixed:

- `gh_*` — GitHub resources
- `jira_*` — Jira resources (includes the stitching junction tables `jira_issue_pr_links` and `jira_issue_commit_links` from spec 005)
- shared: `users`, `teams`, `team_members`, `user_mapping`, `sync_watermarks`, `http_cache`

## Shared status-history primitive (spec 006)

Two metrics reconstruct per-issue Jira status history from `jira_issue_changelog` — CFD (spec 001 plan 5) for point-in-time column counts, and `flow_efficiency` (spec 006) for dwell-time accounting. Both go through the same pure-function primitive in `src/metrics/status-history.ts`:

- `parseStatusTransitions(rows)` — filters `items_json` to `field=status`, parses each transition's `from`/`to` (ids) and `fromString`/`toString` (names), sorts chronologically, and silently skips malformed rows. CFD consumes transition IDs; flow-efficiency consumes names.
- `walkStatusHistory({ initialStatus, issueCreated, closeAt, changelogRows })` — wraps the parser into duration-aware segments (entered/left pairs) suitable for dwell-time accumulation. Used by flow-efficiency.

The `flow_efficiency` computation then classifies each segment via `src/metrics/classifier.ts` against the operator's `flow.columnRoles` config (first-match-wins, with a `statusCategoryKey` fallback when rules miss). Roles are `active-work | gate | backlog | terminal`; `gate` entries carry an optional `gateKind` that drives the five-category breakdown in the output.

## Jira ↔ GitHub stitching (spec 005)

A link-extraction step sits between ingest and the query layer. For every synced PR, the extractor scans the branch ref, title, body, and associated commit messages for Jira-key-shaped tokens; for every synced commit, it scans the commit message (with Git-trailer detection for commit bodies). Matches only become links when their project-key prefix is present in the live `jira_projects` allowlist — this is the single largest false-positive defence. Links carry per-row `source` (branch / title / body / commit_msg / commit_footer / dev_status_api), `confidence` ({strong, medium, weak}, demoted for mixed-case matches and context-stripped when the token is inside a code fence or URL), and a `context_snippet` so every edge is explainable. A deterministic primary-issue heuristic marks exactly one PR link as primary. Links are written to `jira_issue_pr_links` and `jira_issue_commit_links`; schema + pure extractor land in plan 005/1, ingest wiring + CLI surfaces in plan 005/2, opt-in Atlassian dev-status corroboration in plan 005/3.

## Plan pipeline

This platform was designed via `/z:specify` → `/z:plan` → `/z:implement`:

- Spec: [`docs/specs/001-sdlc-metrics-platform.md`](specs/001-sdlc-metrics-platform.md)
- Plans: [`docs/plans/001-sdlc-metrics-platform/`](plans/001-sdlc-metrics-platform/)

## Two entry points: HTTP + CLI

Spec 004 added a first-class query CLI (`dev-metrics get`, `list`, `trend`, `pr`, `issue`, `scope`, `boards`, `catalog`). Both the HTTP routes and the CLI commands are **thin adapters over the same shared query-handler layer** in `src/query/handlers.ts`. That module exposes one `run*` function per route (e.g. `runDora`, `runPrCycle`) and one `load*` function per drill-through (`loadPullRequestDetail`, `loadIssueDetail`). Each returns an envelope of shape `{ data, meta? }` with the meta block composed via `envelopeFor` from `src/query/envelope.ts` (which adds `sampleN` + `space` + proxy + prereq).

- HTTP routes (`src/server/app.ts`) parse query params via the zod `FilterSchema` in `src/query/filter-schema.ts`, call the matching `run*` / `load*`, and wrap the result in `c.json(...)`.
- CLI commands (`src/cli/query/commands/*`) parse flags via `parseCliFilters` (same schema + env-var overrides), call the same `run*` / `load*`, and format the envelope for stdout via `formatTable` / `formatJson` / `formatCsv`.

The payoff is that the CLI and the HTTP API cannot drift: changing a sub-metric's `sampleN` source or a meta envelope's shape takes effect in both surfaces from the same commit. Spec 004 AC #8 ("byte-identical envelope") is anchored by an integration test in `src/cli/query/commands/get.test.ts` that asserts the CLI's `dev-metrics get dora --json` output parses to the same object as the HTTP `/api/metrics/dora` response body against a seeded DB.

The CLI opens the SQLite DB directly (same path the server opens), so `serve` does NOT need to be running for queries — a deliberate ergonomic choice for automation / cron / scripting contexts.

## Trends — computed on-demand

The trend API (`GET /api/metrics/trend?metric=<id>&weeks=12&percentile=p50`) computes weekly historical buckets by re-running each metric's compute function over rolling 7-day windows. There is **no snapshot table** and no scheduled aggregator job (rationale: spec 002 strategic decision #2). The query layer is fast enough at the local-DB scale we target (≤10 repos × 1 year, ≤5 Jira projects × 1 year). Persisting snapshots would add a "what's the source of truth" question we do not need to answer; on-demand keeps the model simple and avoids drift between the snapshot and the live data.

## Frontend — theme system and design tokens

The web layer (`web/src/`) uses a semantic design-token system defined in [OKLCH](https://oklch.net/) colour space. Tokens live in `web/src/styles/tokens.css` and expose surfaces, text, brand, status, borders, focus, overlay, and a six-entry chart palette. Components consume tokens via `var(--color-…)` references; no component hard-codes a hex value.

Themes are switched by a `data-theme` attribute on `<html>`. `:root` defines the light palette; `[data-theme="dark"]` overrides for dark; `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` catches users who haven't explicitly chosen a theme. An inline bootstrap (`web/src/theme/bootstrap.ts`) runs in `main.tsx` **before** React mounts — it reads the stored preference, resolves the system preference, and stamps `data-theme` on `<html>` so the first paint is already theme-correct (no FOUC).

A `ThemeProvider` inside the React tree keeps state in sync with localStorage and with the `prefers-color-scheme` media query (for users on `system` mode). The `ThemeToggle` component in the app header cycles `system → light → dark → system`.

The design-system reference is [`docs/design-system.md`](design-system.md) — tokens, typography scale, motion tokens, focus ring, and the chart / component / controls guidelines that later plans layer on top of this foundation.
