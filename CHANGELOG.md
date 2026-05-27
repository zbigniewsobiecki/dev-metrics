# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Docs (spec 006 plan 3 — docs-and-example)

- **`docs/metrics.md` — `flow_efficiency` entry rewritten.** Now documents the computed scalar formula, five-category gate breakdown, `valueExcludingExternalBlocker` companion ratio, the `statusCategoryKey` fallback when `flow.columnRoles` is empty, and the `unclassifiedStatuses` honesty surface. Cross-links to `configuration.md` and `anti-patterns.md`.
- **`docs/configuration.md` — new `flow.columnRoles` section.** Documents the `match` shape (exact `name`, regex `namePattern` with `(?flags)` inline support, optional `board` scope), the four `role` values, and the five `gateKind` values with typical meaning + example status names in a table.
- **`docs/anti-patterns.md` — new section + dated audit entry.** Reinforces that flow efficiency is a work-item metric and never a per-engineer one; the aggregation is always project × window. Records that spec 006's code paths expose no per-reviewer or per-author slicing.
- **`docs/architecture.md` — new "Shared status-history primitive" section.** Documents `parseStatusTransitions` / `walkStatusHistory` as the shared primitive used by both CFD and `flow_efficiency`, plus the `classifier.ts` pipeline feeding flow-efficiency.
- **`dev-metrics.config.example.yaml` — demonstrates all five gate causes** using generic regex patterns that match common Jira workflow conventions (`code review|in review|cr$`, `qa|testing|verification`, `ready to release|awaiting deploy|accepted`, `on.?hold|blocked|waiting on (client|vendor|partner)`). Zero customer-specific status names.
- **`README.md` tagline updated** — mentions flow efficiency with per-cause gate breakdown alongside the other supported metrics.

### Added (spec 006 plan 2 — classifier-and-compute)

- **`flow_efficiency` now returns a computed scalar ratio** instead of the `null` v1 placeholder. For each Jira issue resolved in the window, the computation walks its status-change history, classifies each segment via the operator's `flow.columnRoles` rules (with fallback to Jira's `statusCategoryKey`), and accumulates active vs gate seconds.
- **Five-category gate breakdown.** Output now carries `gateBreakdown: Array<{kind, seconds, ratio}>` covering all five `gateKind` values (`code-review`, `qa`, `deploy`, `external-blocker`, `other`). Every category appears in every successful response, zero-filled as needed, so downstream charts render consistently.
- **Internal-only companion ratio.** New `valueExcludingExternalBlocker` strips `external-blocker` seconds from both numerator and denominator, so teams can distinguish "we're slow" from "we're blocked" without re-querying.
- **Unclassified-status surfacing.** `unclassifiedStatuses: Array<{statusName, seconds}>` lists any status with non-zero dwell that matched no rule and had no `statusCategoryKey`, with a `reason` string that names how many are missing.
- **Graceful no-config fallback.** When `flow.columnRoles` is empty, the classifier falls back entirely to `statusCategoryKey` (`done→terminal`, `new→backlog`, `indeterminate→active-work`, `null→unknown`). The `reason` string points the operator at the config to unlock the breakdown.
- **New pure classifier module (`src/metrics/classifier.ts`).** First-match-wins over `flow.columnRoles`; supports `(?flags)` inline regex syntax in `namePattern`; board-scoped entries match only when `boardName` matches; malformed regex is ignored per rule rather than crashing the metric.
- **Backward compatibility preserved.** The existing `value | prereqOk | reason` fields of `flowEfficiency` keep their current names, types, and semantics — every new field is additive.
- **23 new tests** — 12 unit tests on the classifier (first-match-wins, exact-vs-regex precedence, board scoping, all four fallback paths, case-insensitive regex, malformed-regex tolerance, null status name) and 11 integration tests on `computeFlow.flowEfficiency` against a real SQLite tmpdir DB (active-only, gate-only, mixed, external-blocker isolation, backlog exclusion, no-config fallback, unclassified surfacing, gate-sum invariant, determinism, existing-fields preservation, five-category invariant).
- **`runFlow(db, scope, cfg?)` signature** — optional `Config` third parameter, threaded through `src/query/handlers.ts`, `src/server/app.ts`, and `src/cli/query/commands/dispatch.ts`. All existing callers updated in the same commit.

### Changed (spec 006 plan 1 — schema-and-walker)

- **`ColumnRoleEntrySchema` gained an optional `gateKind` field.** New `GateKindSchema` enum — `code-review | qa | deploy | external-blocker | other`. Only accepted on `role: 'gate'` entries (`.refine`-enforced). Existing configs parse unchanged; no runtime behaviour change yet — the field is consumed in spec 006 plan 2.
- **Shared per-issue status-history primitives.** New `src/metrics/status-history.ts` exports `parseStatusTransitions(rows)` and `walkStatusHistory({ initialStatus, issueCreated, closeAt, changelogRows })`. Both are pure functions. `parseStatusTransitions` filters to `field=status` changelog items and sorts chronologically; `walkStatusHistory` wraps it into duration-aware segments (entered/left pairs) suitable for dwell-time accounting.
- **`computeCfd` refactored to call the shared parser.** Zero behaviour change — the existing CFD test suite is the acceptance gate and still passes.
- **23 new unit tests** across `src/config/schema.test.ts` (+12 `gateKind` accept/refine cases) and `src/metrics/status-history.test.ts` (15 cases covering parsing, walking, sorting, no-op collapses, malformed input, in-flight issues).

### Added (spec 005 plan 3 — dev-status)

- **Opt-in Atlassian dev-status API corroborator.** New `jira.devStatusLinking: boolean` config key (default `false`). When enabled, after the standard Jira sync the orchestrator queries `/rest/dev-status/latest/issue/detail` per synced issue for both `dataType=branch` and `dataType=pullrequest`. Any branch whose `lastCommit.id` matches a local `gh_commits.sha` — and any PR whose URL maps to a local `gh_pull_requests` — produces a corroborating link row with `source='dev_status_api'` and `confidence='strong'`.
- **Local-source rows are never touched.** The `writeLinksForPr` / `writeLinksForCommit` store functions were sharpened so a dev-status-only write preserves existing local-extraction rows (branch/title/body/commit_msg/commit_footer) and never flips their `isPrimary` flags. Dev-status rows never win the primary flag — primary selection is scoped to local sources.
- **`JiraClient.requestDevStatus<T>()`** — new method targeting the `/rest/dev-status/latest` base path (non-standard Atlassian internal API). Shares the existing Basic-auth, retry, and concurrency infrastructure. Returns `null` on 404 instead of throwing — a 404 means the issue has no development data linked, which is a normal "nothing to corroborate" signal.
- **Silent-on-empty / silent-on-404.** On tenants where the Atlassian GitHub app isn't emitting PR events (common for mirrored repos) or isn't installed at all, the feature writes zero rows, logs a summary, and does not raise. Failures bubble to a warning in the orchestrator; the main sync continues.
- **~15 new tests** across client (URL, auth, 404, 401), ingest pass (corroboration, null-404, empty, PR-URL mapping, no-overwrite of local rows, idempotency, cross-repo URL skip), config schema (default/accept/reject), and an end-to-end integration test at `tests/integration/sync-dev-status-linking.test.ts`.

### Added (spec 005 plan 2 — ingest-query)

- **Live link extraction at sync time.** Every synced PR now runs the extractor over its branch ref, title, body, and commit messages with the live `jira_projects` allowlist; matches land in `jira_issue_pr_links` and `jira_issue_commit_links` with per-row `source`, `confidence`, `context_snippet`, and `extracted_at`. One row per PR is marked `is_primary=1` via the deterministic ladder (branch > title > body > commit_footer > commit_msg) with numeric-aware tie-break on the key string.
- **`dev-metrics links` query command.** `--issue <key>` shows linked PRs + commits for a Jira issue; `--pr <id>` shows linked issues for a PR with the primary row marked; `--stats` emits aggregate counts by confidence / source / project. `--min-confidence {strong|medium|weak}` defaults to `medium`. Standard envelope; JSON-piped-friendly.
- **Drill-through integration.** `dev-metrics issue <key>` and `dev-metrics pr <id>` now include a "linked PRs / commits / issues" section in both JSON (`links.{prs,commits,issues}`) and table mode, with the primary edge marked. HTTP drill-through routes inherit the same extension via the shared `loadIssueDetail` / `loadPullRequestDetail` — byte-equality test between CLI JSON and HTTP body continues to pass.
- **`dev-metrics maintenance relink`** rebuilds every link from stored `raw_json` without contacting GitHub or Jira. Idempotent — repeated runs produce byte-identical rows. `--dry-run` previews.
- **`dev-metrics maintenance cleanup-orphan-links`** removes link rows whose project prefix is no longer in `jira_projects` (after a Jira project is removed from sync config). `--dry-run` previews counts; non-dry-run deletes scoped to orphan prefixes only.
- **Stale-local cleanup semantics.** Re-ingesting or re-linking a PR deletes local-source rows whose `(issueKey, source)` pair is not re-emitted; rows written with `source='dev_status_api'` (plan 005/3) are never touched.
- **Anti-pattern guardrail extended.** `src/cli/query/register.test.ts` denylist walk now covers the new `links` subtree; a secondary assertion rejects any future `--by-author` / `--by-user` / `--by-engineer` / `--group-by` option on the `links` command. `links --stats` aggregates by confidence/source/project only — no per-author schema.
- **~30 new tests** across allowlist loader, store (idempotent upserts + primary flip), PR / commit ingest wiring, drill-through link rendering, `links` command (including min-confidence filtering, stats envelope, and mutual-exclusion validation), maintenance commands (relink + cleanup + dry-run), and a new end-to-end integration test at `tests/integration/sync-linking.test.ts` covering the mixed-fixture sync, idempotency on repeat, and retroactive linking after adding a new Jira project.

### Added (spec 005 plan 1 — foundation)
- **Jira ↔ GitHub link schema.** Two new junction tables — `jira_issue_pr_links` and `jira_issue_commit_links` — carry `issue_key` (soft-FK text), hard FK to `gh_pull_requests.id` / `gh_commits.sha` with cascade delete, plus `source`, `confidence`, `context_snippet`, and `extracted_at`. PR links also carry `is_primary`. Composite PK `(issue_key, target_id, source)` makes upserts idempotent and lets multiple sources co-exist for the same edge. Indexes on both sides of the join for cheap bidirectional lookups.
- **Pure extractor library** (`src/stitching/`). Given a Jira-project allowlist and a signal source (branch ref / title / body / commit message / commit trailer line), returns every allowlist-passing link plus a structured rejection log. Guarantees: project-key allowlist is mandatory (false positives like `UTF-8`, `RFC-2119`, `CVE-*`, `node-20` are rejected by construction); keys inside code fences, inline backticks, and URLs are rejected with per-reason attribution; mixed-case / lowercase matches are demoted one confidence tier; `SUPERACME-1` is not matched as `ACME-1` via left-flank discipline; output is byte-identical across runs.
- **Primary-issue heuristic.** Deterministic picker with priority ladder branch > title > body > commit_footer > commit_msg > dev_status_api, tie-broken by count (for commit-only cases) then numeric-aware ascending on the key string — `A-9` beats `A-10`, not the naïve-lex `A-10` < `A-9`.
- **53 new unit tests** covering allowlist, case demotion, source tiers, context exclusion, word boundaries, multi-key, footer detection, determinism, and primary-heuristic edge cases.
- Schema + extractor ship **dormant**: no code reads or writes the new tables yet. Plan 005/2 wires both into the sync path and CLI surfaces.

### Added (spec 004 plan 3 — cli-commands)
- **Query CLI.** Eight new `dev-metrics` subcommands — `get`, `list`, `trend`, `pr`, `issue`, `scope`, `boards`, `catalog` — ship user value for the 004 spec. No more `curl` + `jq` for terminal queries, and `serve` does **not** need to be running (the CLI reads directly from SQLite via the shared handlers extracted in plan 1).
- `dev-metrics get <metric>` accepts any group slug (`dora`, `pr-cycle`, `flow`, `review-health`, `quality`, `outliers`, `bottlenecks`, `hotspots`, `pipelines`, `sprints`, `review-iterations`, `force-push`, `cycle-time-by-type`, `cfd`, `time-in-status`) or any registry metric id; unknown ids fall through to a helpful error pointing at `dev-metrics list`.
- `dev-metrics list` prints a 4-column catalog (id, category, SPACE, definition) of every metric. `list --verbose` adds formula + prereqs + proxy disclosures.
- `dev-metrics <metric> --help` surfaces the metric's definition, formula, prerequisites, proxy disclosure, SPACE dimensions, and an example invocation.
- `dev-metrics trend <metric> [--percentile p50|p75|p85|p95] [--weeks N]` emits week-start + value rows for metrics that support on-demand trend computation.
- `dev-metrics pr <id>` / `dev-metrics issue <key>` drill-through commands emit JSON byte-identical to `/api/pulls/:id` / `/api/issues/:key` (integration-tested).
- Filter flags `-f/--from`, `-t/--to`, `--repos`, `--jira-projects`, `--team`, `--include-bots`, `--business-hours`, `--board-id` match the server's filter schema 1:1 (same zod schema, same coercion rules). `--from` defaults to 30 days ago; `--to` defaults to now; `DEV_METRICS_*` env vars override defaults; explicit flags beat env.
- TTY-aware output default: pretty coloured table when `stdout.isTTY`, JSON envelope when piped. `--json` / `--table` / `--csv` explicit overrides.
- Exit codes: `0` success, `1` unexpected, `2` misuse (unknown metric / bad flag), `3` prereq missing (e.g. no board for CFD), `4` DB not initialised (parallel to `serve`'s refuse-to-start).
- **Anti-pattern guardrail.** `src/cli/query/register.test.ts` walks the full commander tree and asserts no subcommand or option matches the leaderboard denylist (`--engineer`, `--by-user`, `--by-author`, `--rank`, `--ranked`, `--per-engineer`, `--leaderboard`, subcommand names `leaderboard`/`rank`/`ranking`). Adding any forbidden flag fails CI — enforcement is code, not just policy.
- 38 new unit + integration tests; AC #8 byte-equality anchored by a test that parses both CLI JSON and HTTP body and asserts `toEqual`.
- **Docs**: README gains a "Query CLI" section with worked examples; `docs/metrics.md` each metric entry gains an `dev-metrics get <id> --from 30d` example line; `docs/architecture.md` adds a "Two entry points: HTTP + CLI" subsection explaining the shared handler layer; `docs/anti-patterns.md` audit log gains a 2026-04-18 entry confirming the CLI ships with zero leaderboard verbs.

### Added (spec 004 plan 2 — cli-core)
- New `src/cli/query/*` primitives the CLI commands (plan 3) will compose — all dormant until plan 3 wires commander.
  - `formatters/duration.ts` — formats seconds to `d/h/m/s` (two largest non-zero units; `—` for null).
  - `formatters/n-badge.ts` — sample-size badge: `🔴` / `🟡` / `🟢` (Unicode) or `!!` / `!` / `OK` (ASCII fallback); colour via `chalk` when caller opts in.
  - `formatters/space-badge.ts` — SPACE-dimension letters rendered as `S·P·A·C·E`.
  - `formatters/json.ts` — `JSON.stringify(envelope, null, 2)`, centralised so indentation / key-order rules can evolve in one place.
  - `formatters/table.ts` — dispatcher over `distribution` / `dora` / `list` / `trend` shapes using `cli-table3`; prereq warnings go to the caller's `stderrSink` so stdout stays clean for pipes.
  - `formatters/csv.ts` — hand-rolled RFC-4180 CSV writer for `distribution` / `trend` / `list` rows.
  - `output-target.ts` — `detectFormat` / `shouldUseColor` / `shouldUseUnicode` encode the TTY-aware defaulting and locale detection.
  - `filters.ts` — `parseCliFilters(opts, env)` with precedence flag > env > default, producing the same `MetricScope` shape the server parser returns; env vars: `DEV_METRICS_{FROM,TO,REPOS,JIRA_PROJECTS,TEAM,INCLUDE_BOTS,BUSINESS_HOURS,BOARD_ID}`.
  - `date-dsl.ts` — `parseRelativeDate('30d' | '2w' | '3m' | '2y' | ISO8601)` with UTC-aware arithmetic (no DST drift across month boundaries).
  - `exit-codes.ts` — `ExitCode` enum (`Success=0`, `UnexpectedError=1`, `Misuse=2`, `PrereqMissing=3`, `NotInitialized=4`).
- Two new runtime dependencies: `chalk@^5.6` (ANSI colour) and `cli-table3@^0.6` (table rendering).
- 67 new unit tests covering every primitive in isolation.

### Changed (spec 004 plan 1 — handlers)
- Extracted the HTTP envelope-assembly logic out of `src/server/app.ts` into a new shared `src/query/` module: `envelope.ts` (the `envelopeFor` helper + `MetricEnvelope` type), `filter-schema.ts` (the zod `FilterSchema` moved from the server), and `handlers.ts` (one `run*` function per metric route plus `load*` functions for the drill-through routes).
- `src/server/app.ts` is now a thin adapter layer (556 → 291 lines). Every HTTP route either parses query params then delegates to a `src/query/` handler, or handles pure-HTTP glue (static UI, `/api/scope/options`, user-mapping PATCH). No inline envelope composition.
- Zero user-visible change. All 19 existing `src/server/app.test.ts` integration tests pass unchanged — that is the refactor-invariance proof.
- This plan is load-bearing for spec-004 AC #8 ("no duplication, byte-identical envelope"). Plan 3's CLI consumers will reuse the same `run*`/`load*` handlers, guaranteeing the CLI + HTTP always produce identical envelopes.

### Added (spec 003 plan 4 — integration)
- Every page (13 routes) now wires through the plan-2 primitives: `SkeletonCard`/`SkeletonChart`/`SkeletonTable` in loading states, `ErrorCard` with retry in error states, redesigned `EmptyState` with icon + docs link on empty data.
- Flow page fully rewired to the chart primitive wrapper layer: `Chart` + `ChartTooltip` + `ChartLegend` + `ChartXAxis`/`ChartYAxis`/`ChartGrid` + `ChartGradient`; hard-coded `COLORS` array replaced with `useChartPalette()`.
- `TrendSparkline` switched from `currentColor` to `var(--color-brand)` for explicit token-driven colour.
- `NotSynced` page redesigned to use the `EmptyState` pattern.
- Five audit suites in `web/src/audits/` running in CI:
  - `styles.audit.test.ts` — scans every CSS file for raw hex (tokens-only enforcement).
  - `antiPattern.audit.test.tsx` — banned-pattern source scan (bare `"Loading…"`, `className="error"`, leaderboard markers, lone mean on distributions).
  - `routes.audit.test.tsx` — every route from `audits/routes.ts` mounts without console errors.
  - `crossTheme.audit.test.tsx` — every route renders under both light and dark (22 cases).
  - `a11y.audit.test.tsx` — hand-rolled structural a11y smoke (accessible names on every interactive element, nav landmarks).
  - `perf.audit.test.tsx` — render-time tripwire against catastrophic regressions.
- Shared test fixtures at `audits/fixtures.ts` and a canonical route list at `audits/routes.ts`.
- `docs/design-system.md` closing Integration section covering page-wiring conventions, audit policy, and the guide for adding a new page.
- `README.md` — new Frontend section pointing to `docs/design-system.md`.

### Added (spec 003 plan 3 — controls)
- Sidebar navigation (`web/src/components/Sidebar.tsx`) — collapsible vertical nav with icon + label per route; active route marked with `aria-current="page"`; collapsed state persists in localStorage; responsive collapse on narrow viewports. Replaces the horizontal `.nav` bar that wrapped on laptop widths.
- Redesigned `FilterBar` — composed from a new `DateRangePicker` (7 / 30 / 90 days + Custom presets), two `MultiSelectPopover` controls (searchable multi-select with `Select all` / `Clear`) for repos and Jira projects, and two `SegmentedControl` toggles (radiogroup + arrow keys) for `includeBots` and `businessHours`. The former comma-separated text inputs are gone.
- `ScopeChipRow` (`ScopeChipRow.tsx`) — replaces the former one-line `ScopeSummaryHeader` with seven compact chips (window, PRs, issues, workflow runs, repos, projects, team). Loading renders skeleton chips; error renders `ErrorCard` with retry.
- URL-durable filter state round-trip: `state/filters.ts` adds date preset helpers (`last7Days`, `last30Days`, `last90Days`) and a full test suite asserting that every filter change writes through to the URL query string and round-trips cleanly on reload.
- `/api/scope/options` — new read-only UI-plumbing endpoint returning `{ repos, jiraProjects }` sourced from the ingested `gh_repositories` and `jira_projects` tables. Backs the multi-select popovers. Same shape/role as the existing `/api/boards` endpoint. Endpoint tests cover empty DB, distinct + sorted output, filter-scope independence, and response shape.
- `web/src/api/scopeOptions.ts` — typed `useScopeOptions()` hook feeding the FilterBar popovers.
- App shell rewrite (`App.tsx`) — grid layout (sidebar + main column). Horizontal nav removed; `ScopeSummaryHeader` deleted entirely. Every pre-existing route remains reachable at its existing path.
- New CSS layers: `styles/layout.css` (shell grid + sidebar chrome) and `styles/controls.css` (DateRangePicker, MultiSelectPopover, SegmentedControl, ScopeChipRow styling); both imported from `styles.css`; tokens only (no raw hex).
- `docs/design-system.md` appended with the Controls section.

### Added (spec 003 plan 2 — primitives)
- Chart primitive wrapper layer (`web/src/charts/`): `Chart` (ResponsiveContainer + reveal), `ChartTooltip` (adaptive-unit values + percentile tag + optional n), `ChartLegend`, `ChartXAxis`/`ChartYAxis`/`ChartGrid` (token-driven ticks + dashed gridlines), `ChartGradient` (linearGradient helper bound to `--chart-*` tokens), `chartPalette` (JS-side token bridge with theme-aware caching), `useChartReveal` (one-shot 200-250ms fade-in; reduced-motion disables).
- `PrereqWarning` component extracted and redesigned — warning icon, strong "Not computable" headline, optional source chip, reason, optional docs link. `MetricCard` consumes it on prereq failure, replacing the former inline yellow div.
- `ErrorCard` component — on-brand error surface with error icon, title, message, and optional retry button.
- `Skeleton` family — `SkeletonLine`, `SkeletonBlock`, `SkeletonCard`, `SkeletonChart`, `SkeletonTable`. Shape-matching placeholders that prevent layout shift; token-driven shimmer keyframe; reduced-motion disables animation.
- `Footer` component — the "No engineer leaderboards. No lone means." declaration extracted into its own module with mono-typographic design voice; now first-class chrome not an afterthought.
- `BrandMark` inline SVG glyph + icon library (`components/icons/`): `InfoIcon`, `WarningIcon`, `ErrorIcon`, `DocsIcon`, `ExternalLinkIcon`, `RefreshIcon`, `BrandMark`.
- `MetricCard` polish: `data-severity` attribute on the card element derived from `NBadge` threshold; CSS accent strip on the card's left edge colours by severity so small-N is visually inescapable.
- `NBadge` upgrade to coloured severity pills with `data-severity` attribute for MetricCard's accent strip selector.
- `SpaceBadge` polish: `data-dimension` attributes per letter for token-driven styling; single grouped chip for multiple dimensions.
- `EmptyState` redesign: `InfoIcon` + headline + reason + docs link + optional CTA; shares `.empty-state--card` chrome with MetricCard; docs link renders with `rel="noreferrer noopener"`.
- `Boxplot` retheming: every stroke / fill references a token (`--color-text-muted`, `--color-brand`, `--color-text`, `--color-text-subtle`); no more `currentColor` opacity blending; tick labels render in `--font-mono`.
- New CSS: `styles/charts.css` (tooltip / legend styling), `styles/skeleton.css` (shimmer keyframe + skeleton chrome). Both imported from `styles.css`.
- `docs/design-system.md` appended with full "Charts" and "Components" sections.
- `docs/anti-patterns.md` appended with a "Visual honesty" section explaining why the visual layer carries the anti-pattern stance.

### Added (spec 003 plan 1 — foundation)
- OKLCH semantic design tokens (`web/src/styles/tokens.css`) — surfaces, text, brand, status, borders, focus, overlay, and a six-entry chart palette. Light and dark palettes both first-class; `prefers-color-scheme` respected on first visit; manual `data-theme` override persists in localStorage.
- Self-hosted typography (Inter + JetBrains Mono) via `@fontsource/*` packages with `font-display: swap`; 5-step size scale plus hero size, 3 weights, 3 line-heights, `.num` tabular-numerics utility.
- Motion token scale (`web/src/styles/motion.css`) with global `prefers-reduced-motion: reduce` behaviour that disables transitions and animations for users who opt out.
- Minimal CSS reset (`web/src/styles/reset.css`) with a `:focus-visible` ring using `--color-focus`.
- `ThemeProvider` + `useTheme` hook (`web/src/theme/ThemeProvider.tsx`); `ThemeToggle` button in the app header (`web/src/theme/ThemeToggle.tsx`); inline FOUC-prevention bootstrap in `main.tsx` that resolves the theme before React mounts.
- `docs/design-system.md` — new design-language reference (tokens, typography, theme, motion, focus; placeholders for charts / components / controls / integration appended by later plans).
- `docs/architecture.md` — frontend theme-system section added.
- Application-wide colour migration: `web/src/styles.css` now derives every colour from a semantic token; the nine legacy hex variables (`--bg`, `--panel`, `--accent`, etc.) are gone.

### Added (spec 002 plan 3 — pages)
- New top-level pages: `Pipelines` (CI/CD health — pass/failure/cancelled stacked counts, duration boxplot, flaky-SHA list with drill-through to GitHub commit URLs) and `Sprints` (median say-do summary card + historical sprint table with committed/completed/ratio + scope-change decomposition; rows whose Sprint changelog history is incomplete render "—" with hover-explanation; ratio cells colour-code red/amber/green by industry benchmark thresholds).
- Flow page enhancements: Cumulative Flow Diagram (stacked-area chart with board selector; prereq warning when no board column config); per-column Time-in-Status boxplot grid; Cycle-Time small multiples per top-N issue type (replaces the previous aggregate cycle-time card).
- Outliers page: status-hop fifth category (was "deferred to v2"); rows drill through to issue detail.
- Review Health page: new "Review Iterations" card showing CHANGES_REQUESTED → resubmission cycles per merged PR; renders NBadge + SpaceBadge + TrendSparkline.
- PR Cycle page: new "Force-Push Count" panel beside Pickup Time, with hover-help "rebase pain / re-work".
- Overview page: per-repo rows are now drill-through links into `/pr-cycle` filtered by that single repo.
- App shell: nav links + routes for `/pipelines` and `/sprints`.
- New `/api/boards` endpoint (small backfill to plan 1) listing ingested Jira boards for the Flow page's board selector.
- Anti-pattern audit ran clean (logged in `docs/anti-patterns.md`).
- README refreshed with the new principles and feature list.

### Added (spec 002 plan 2 — shared UI)
- New components: `Boxplot` (replaces `DistributionBar` everywhere — skew-honest min/P50/P75/P85/P95/max with median + P85 emphasised), `NBadge` (sample-size with red/amber/green threshold), `SpaceBadge` (SPACE-dimension letters with hover-revealed name + definition), `TrendSparkline` (12-week inline trend reading the new `/api/metrics/trend` endpoint), `ScopeSummaryHeader` (one-line scope summary below the filter controls), `EmptyState` (actionable empty-state with reason + docs link + optional CTA).
- Cross-cutting `DistributionBar` → `Boxplot` swap on Overview, PR Cycle, Flow, Review Health. `DistributionBar.tsx` deleted.
- Trend sparklines wired on PR Cycle (coding/pickup/review/merge), Overview (LT/MTTR), Review Health (depth comments).
- Per-page empty-state messages on Overview (no deploys), PR Cycle (no merged PRs), Flow (no Jira activity), Review Health (no merged PRs).
- `MetricCard` hosts NBadge + SpaceBadge + optional TrendSparkline; `MetricCardMeta` extended with `space?: SpaceDimension[]`.
- Web test infra wired: `web/package.json` adds `test` script; root `pnpm test` chains both server + web suites; vitest cleanup hook + jest-dom matchers explicit-import.
- New section in `docs/anti-patterns.md`: "Honest small-sample reporting" — explains the n-badge thresholds and rationale for skipping bootstrap CIs.
- `envelopeFor` in app.ts now includes `space` in every meta envelope (small backfill to plan 1 needed by plan 2).

### Added (spec 002 plan 1 — backend)
- 10 new metric compute modules: `cfd`, `time-in-status`, `ci-pipelines`, `sprints`, `review-iterations`, `force-push`, `cycle-time-by-type`, `scope-summary` + a generic `trend` helper. Status-hop outliers wired into the existing `outliers` module (`OutliersResult.ticketHops` is no longer empty).
- 9 new HTTP routes: `/api/metrics/cfd?boardId=`, `/api/metrics/time-in-status?boardId=`, `/api/metrics/pipelines`, `/api/metrics/sprints`, `/api/metrics/review-iterations`, `/api/metrics/force-push`, `/api/metrics/cycle-time-by-type`, `/api/metrics/trend?metric=&weeks=&percentile=`, `/api/scope-summary`.
- `MetricMeta` extended with a `space` field (SPACE-dimension letters S/P/A/C/E); every existing entry annotated; 11 new metric meta entries added.
- `MetricScope` accepts an optional `boardId` query param for CFD + time-in-status.
- Trend endpoint dispatches by metric id to the appropriate compute function and percentile selector — trends are computed on-demand, no snapshot table.
- Sprint say-do reuses `parse-sprint-field.ts` to parse comma-separated Sprint changelog ID lists into Sets.
- 57 new tests; existing API endpoints unchanged (additive only).

## [0.5.0] — web dashboard

### Added
- Vite + React + TypeScript SPA under `web/` building to `dist/web/`.
- TanStack Query for API data fetching; Recharts for time-series and bar charts.
- Pages: Overview (DORA four keys), PR Cycle, Flow, Review Health, Quality, Outliers (tabbed), Bottlenecks, Hotspots, User Mapping, PR detail, Issue detail, NotSynced gate.
- Components: `FilterBar` (URL-backed state), `MetricCard` (renders definition + CHAOSS ID + proxy badge + sample N + prereq warning), `DistributionBar` (P50/P75/P85/P95 — no `mean`), `OperationalTriageBanner`.
- **No page exposes a ranked-by-engineer metric view.** Reviewer-load is filterable by engineer only under the OperationalTriageBanner.
- Dark theme by default.
- SPA fallback served by plan 4's HTTP server; `/` → built `index.html`; `/api/*` → server routes.

### Build wiring
- `pnpm build` at repo root now builds both the Node bundle and the web SPA.
- `pnpm typecheck` covers both tsconfigs.

## [0.4.0] — metrics engine + HTTP server

### Added
- 26-metric CHAOSS-aligned registry with definition, formula, prerequisites, and proxy documentation for each.
- DORA four keys (DF, LT, CFR, MTTR) with cascading deploy-signal resolver (Deployments API → default-branch merges → release tags) and per-repo proxy disclosure.
- PR cycle time breakdown (coding / pickup / review / merge) with P50/P85/P95 percentiles, bot filtering, draft-aware pickup, and review attribution.
- Flow metrics (throughput, WIP over time, flow efficiency with prereq check, flow distribution by work type, Little's Law sanity check).
- Review health (coverage + depth paired — never one without the other) plus requested-changes rate.
- Quality metrics (reopen rate via changelog, revert rate via PR title).
- Outlier detection (PR size / age / ticket cycle).
- Bottleneck detection (stale PRs, reviewer load with operational-triage banner).
- Hotspot scoring (repo-level churn × complexity proxy).
- User-identity auto-match on lowercased email.
- Concurrent sync orchestrator running GitHub and Jira in parallel + post-sync auto-match.
- Hono HTTP server at `localhost:4711` with `/api/metrics/*`, `/api/pulls/:id`, `/api/issues/:key`, `/api/user-mapping`, `/api/health`.
- `Distribution` type deliberately omits `mean` — library-level enforcement of "medians + percentiles only".
- Server refuses to start if `sync_watermarks` is empty, directing the user to `sync` first.
- `docs/metrics.md` + `docs/anti-patterns.md` published as canonical references.

## [0.3.0] — Jira ingestion

### Added
- `JiraClient` wrapper: Basic Auth, bounded concurrency (8), 429 retry with `Retry-After` honor, 5xx exponential backoff.
- Jira credential validation on `init` (`/myself`).
- Custom-field discovery via `/field`; resolvers for Story Points, Sprint, Epic Link.
- Two-phase issue ingestion: `/search/jql` ID harvest → `/issue/bulkfetch` hydrate.
- Bulk changelog fetch via `/changelog/bulkfetch` (up to 1000 issue IDs per request).
- Comments ingestion per issue; ADF bodies stored as JSON.
- Worklog instance-wide incremental via `/worklog/updated` + `/worklog/list` + `/worklog/deleted`.
- Projects, components, versions, boards, board configurations, sprints.
- Sprint field defensive parser (legacy toString + modern object shapes).
- `dev-metrics sync --source jira --jira-projects ABC,XYZ` end-to-end.

## [0.2.0] — GitHub ingestion

### Added
- Octokit client factory with throttling, retry, and paginate-graphql plugins.
- GitHub credential validation on `init` (`/user` call; scope warnings).
- Watermark-based incremental sync per (resource, repo) with `--full-resync` override.
- Ingestion modules: repositories, pull requests (list + detail), reviews per PR, review comments (repo-wide since), issue comments (repo-wide since), timeline events, default-branch commits with parents, workflow runs, deployments + statuses, check runs + legacy statuses.
- `dev-metrics sync --source github --repos owner/a,owner/b --from <date>` end-to-end working.
- Bot identification (`[bot]` suffix → `type='Bot'`).

## [0.1.0] — foundation (scaffolding, schema, CLI shell)

### Added
- TypeScript toolchain (Node 22+, strict mode), Biome, Vitest.
- SQLite schema (drizzle) with all tables for GitHub + Jira + shared resources.
- CLI shell with `init`, `sync`, `serve` subcommands.
- YAML config loader with Zod validation and env-var expansion.
- OS-keychain credential storage via `@napi-rs/keyring`.
- Structured logger (pino) and progress reporter.
- Business-hours / timezone date helpers (wall-clock path; full DST impl deferred to plan 4).
- CI workflow (GitHub Actions) running typecheck + lint + test on Node 22.
- Initial documentation scaffolds: README, architecture, configuration, example config.
