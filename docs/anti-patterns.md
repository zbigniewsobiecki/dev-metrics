# Anti-patterns this tool refuses to support

This isn't a list of things we haven't gotten around to. It's a list of things this tool **deliberately does not do**, backed by literature.

## No individual-engineer performance rankings

**What:** There is no view in this UI that sorts, ranks, or scores engineers by any performance metric. The API does not expose per-engineer aggregates for performance metrics. The config schema has no "owner" concept for ranking.

**Why:** Both *Accelerate* (Forsgren/Humble/Kim, 2018) and *The SPACE of Developer Productivity* (Forsgren et al., ACM Queue 2021) are emphatic on this point. Individual dashboards:

1. **Invert incentives** — engineers game the measure (commit-count inflation, avoiding hard problems, avoiding mentoring or review).
2. **Confound context** — different engineers work on different things; aggregating per-person obliterates the context that makes the number meaningful.
3. **Break trust** — once a team knows the number is watched, psychological safety degrades; code review becomes adversarial.
4. **Fail validity** — no single number captures productivity (SPACE's core insight). Multi-dimensional measurement is required.

**Exception:** operational-triage views (e.g., "who has 5 open review requests blocking them") are filterable by assignee. These are clearly labeled with `OperationalTriageBanner` in the UI and carry a `uiHint: 'operational-triage'` flag in the API payload. They exist to answer "who is blocked right now?" — not to rank.

## No lone arithmetic means for distributional metrics

**What:** `Distribution` objects throughout the codebase contain `{ n, min, p50, p75, p85, p95, max }`. There is no `mean` field. The UI has no component that renders a mean for a distributional metric.

**Why:** Cycle times, PR sizes, review response times, and MTTR are right-skewed log-normal distributions. A single outlier (one 6-month-old PR) can double the arithmetic mean while leaving the median unchanged. Reporting a mean on a right-skewed distribution is a rhetorical tactic, not a measurement.

Vacanti's *Actionable Agile Metrics for Predictability* (2015) is the canonical reference; the point recurs in every serious flow-metrics text.

## No proxies without disclosure

**What:** When a metric uses a proxy (e.g., "Deploy signal: default-branch merges because no Deployments API events exist"), the UI renders a `ProxyBadge` next to the number. The API payload includes `meta.proxy` so downstream consumers can't miss it.

**Why:** Metrics are only as honest as their provenance. "Our DORA Lead Time is 4 hours" is meaningful only if you know what counted as a deploy.

## No metric when its prerequisites are unmet

**What:** If a Jira board has no "waiting" columns, Flow Efficiency renders a `PrereqWarning`, not a fabricated number. If a repo has zero deploy events by any strategy, DORA metrics render as N/A for that repo.

**Why:** Showing a confidently-wrong number is strictly worse than showing a gap. A gap prompts investigation; a wrong number gets quoted in a leadership deck.

## No mixing aggregated team data with individual data in the same view

**What:** Pages that render team-level aggregates do not have per-person drill columns. The User Identity Curation page is a separate tool for mapping GitHub ↔ Jira accounts — not a performance review.

**Why:** Visual proximity suggests semantic relationship. If a team's cycle time appears next to a per-engineer commit count, readers will draw inferences the data doesn't support.

## Reference reading

- Nicole Forsgren, Jez Humble, Gene Kim — *Accelerate: The Science of Lean Software and DevOps* (2018).
- Forsgren, Storey, Maddila, Zimmermann, Houck, Butler — *The SPACE of Developer Productivity* (ACM Queue, 2021). https://queue.acm.org/detail.cfm?id=3454124
- Daniel Vacanti — *Actionable Agile Metrics for Predictability* (2015).
- Mik Kersten — *Project to Product* (2018).

## Honest small-sample reporting

**What:** Every distributional metric card carries a colour-coded `n=` badge: red below 30, amber between 30 and 100, green at 100 or above. The threshold is rendered prominently next to the metric so the reader can't miss it. We do *not* render bootstrap confidence intervals on percentiles.

**Why:** Cycle-time, MTTR, and PR-size distributions are right-skewed log-normal-ish. At small N, the upper percentiles (P85/P95) are dominated by a few samples and have low confidence — but the chart looks the same as it does at N=1,000. The colour-coded badge captures that honesty signal at vastly less implementation cost than full bootstrap CIs (basic percentile CIs are too narrow at n<50 anyway, per the standard reference: Wikipedia, *Bootstrapping (statistics)*; Vacanti's *Actionable Agile Metrics for Predictability*, 2015).

The badge is designed for one-glance interpretation: red is "treat as directional only," amber is "useful but watch the tails," green is "trust the percentiles."


## Visual honesty

**What:** The design system treats the honesty signals — the `n` badge severity, the `PrereqWarning` card, the `SpaceBadge` chip, the `Footer` declaration — as first-class design voice. Their visual weight is deliberately high and increases (not decreases) with the visual refresh. A card whose sample size is below 30 carries a red accent strip on the card chrome itself, not just a faded badge glyph. A failed prerequisite replaces the card body with a bordered, icon-anchored warning card, not an inconspicuous yellow div.

**Why:** Grafana-shaped dashboards look objective at a glance but hide prerequisites, sample-size caveats, and proxy disclosures in muted subtext — or omit them entirely. Readers carry forward the confident-looking numbers and lose the context that told them to be careful. Our stance is the opposite: the parts of the metric that convey uncertainty or prerequisites are rendered with as much or more visual weight than the number itself. This is a design decision, not just a content decision. The visual layer is where the anti-pattern stance either lives or dies.

Concretely: the `MetricCard` component adds `data-severity="bad"|"warn"|"good"` on the card element based on the `NBadge` threshold. The CSS accent strip keys off this attribute so the whole card edge recolours. `PrereqWarning` ships with a warning icon, a strong "Not computable" headline, optional source chip, the reason, and an optional docs link — a visually assertive card, not a whisper. `Footer` renders the "No engineer leaderboards. No lone means." declaration in `--font-mono` with subtle-but-deliberate typography on every page.

## Flow efficiency is a work-item metric

**What:** `flow_efficiency` and its per-cause gate breakdown (`code-review`, `qa`, `deploy`, `external-blocker`, `other`) measure the flow of *work items* through the workflow. There is no report, query, or UI surface in this tool that attributes waiting time to an individual engineer — not even when the engineer is the reviewer a given ticket is waiting on. The metric is emitted per project / window, never per reviewer, assignee, or author.

**Why:** Waiting time is a property of the workflow-plus-capacity system, not of any one person. A reviewer sitting on a PR for 18 days isn't necessarily slow — they may be part-time, doing deep-work elsewhere, or buried under a queue nobody else is picking up. Splitting gate time per reviewer would encourage metrics-gaming (drive-by approvals), misattribution (the individual bears the weight of a structural choice), and false confidence (fixing the loudest individual's numbers doesn't fix the system). The honest conversation is about the system: staffing, capacity, external blockers, process. The metric supports *that* conversation.

**Enforcement:** `computeFlow` aggregates across all in-window resolved issues. There is no per-reviewer or per-author slicing code path in `src/metrics/flow.ts`, `src/metrics/classifier.ts`, or `src/metrics/status-history.ts`. No CLI flag or API field exposes such a view.

## Audit log

- **2026-04-21 — spec 006 (flow-efficiency-config-driven):** `flow_efficiency` promoted from `null` placeholder to computed metric with a five-category gate-cause breakdown. Zero per-engineer attribution in any code path; the aggregation is always project × window. The `flow.columnRoles` config surface takes status names and role mappings but no person identifiers. The `unclassifiedStatuses` honesty surface names *statuses*, not engineers. No new CLI flag, API field, or UI card attributes waiting time to a person.
- **2026-04-18 — spec 002 (web-insights-and-ux):** anti-pattern audit ran clean. No `mean(` calls in `src/` or `web/src/`; the only `avg(...)` SQL is the `avgAdd` complexity proxy in `hotspots.ts:39` (not a distributional user-facing metric). No new view exposes a per-engineer ranking; the `perUser` references in `jira/ingest/users.ts` are internal per-user fallback fetches, not rendering. Every new metric (CFD, time-in-status, sprints, pipelines, review-iterations, force-push, cycle-by-type, status-hops) declares its prereqs and renders prereq warnings before showing a number. Bottlenecks reviewer-load remains operational-triage-only with `OperationalTriageBanner` in place.
- **2026-04-19 — spec 005/2 (jira-github-stitching ingest-query):** Jira ↔ GitHub link surfaces shipped with zero per-engineer verbs and zero grouping by author. The new `dev-metrics links` subcommand (`--issue`, `--pr`, `--stats`) exposes link metadata attached to work units (issues, PRs, commits) — never to individuals. `src/cli/query/register.test.ts` denylist walk extended over the new subtree; a second assertion rejects any future `--by-author` / `--by-engineer` / `--by-user` / `--group-by` option on the `links` command. `links --stats` aggregates by `confidence`, `source`, and `project` only — no per-author breakdown in the schema or output.
- **2026-04-18 — spec 004 (cli-query):** query CLI shipped with **zero** per-engineer leaderboard verbs and **zero** ranking flags. Enforcement is code, not just policy: `src/cli/query/register.test.ts` walks the full commander tree and asserts no subcommand or option matches the denylist (`--engineer`, `--by-user`, `--by-author`, `--rank`, `--ranked`, `--per-engineer`, `--leaderboard`, and subcommand names `leaderboard` / `rank` / `ranking`). Adding any of those in a future change fails CI. Reviewer-load remains web-only behind the operational-triage banner; the CLI does not expose it as a standalone noun. Every metric fetched via `dev-metrics get <metric>` retains its sample-size n-badge (🟢/🟡/🔴 in a Unicode-capable TTY, `OK`/`!`/`!!` otherwise) and prereq warnings surface on stderr so pipes never lose the honesty signal.
