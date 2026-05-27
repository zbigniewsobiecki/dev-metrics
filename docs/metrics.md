# Metric definitions

Every metric this tool exposes carries its definition, formula, CHAOSS identifier (where one exists), prerequisite requirements, and any proxy source that was used to compute it. The UI renders these alongside every number. This document is the canonical source of truth.

## DORA Four Keys

### Deployment Frequency (`dora_df`)
  `Example:` `dev-metrics get dora_df --from 30d`
- **Definition:** How often successful production deployments occur for a given scope.
- **Formula:** `count(deploy_events where source resolved successfully) / interval`
- **Deploy signal** (cascading fallbacks per-repo, configurable):
  1. GitHub Deployments API (`deployment_status.state=success`)
  2. Merges to default branch
  3. Release tags matching a configurable regex
- The UI shows which source was used.

### Lead Time for Changes (`dora_lt`)
  `Example:` `dev-metrics get dora_lt --from 30d`
- **Definition:** Time from first commit of a change to production deploy.
- **Formula:** `deploy_ts - min(pr_commits.authored_at)` — attributed per PR.
- Reports **median, P75, P85, P95** — never a lone mean.

### Change Failure Rate (`dora_cfr`)
  `Example:` `dev-metrics get dora_cfr --from 30d`
- **Definition:** Fraction of deployments that cause a failure.
- **Formula:** `deploys_with_failure / total_deploys`
- **v1 failure signal:** PR titles starting with `Revert ` (a conservative proxy). Incident-tool integrations (PagerDuty, Jira incidents) are v2.

### Mean Time to Restore (`dora_mttr`)
  `Example:` `dev-metrics get dora_mttr --from 30d`
- **Definition:** Time from a failed deploy to the next successful restore deploy.
- **Formula:** `restore_ts - failure_ts` per incident.
- **Reports:** median + P75/P85/P95. *Do not use the arithmetic mean* — MTTR distributions are severely right-skewed.

## PR Cycle Time Breakdown (LinearB / GitPrime canon)

### Coding Time (`pr_cycle_coding`)
  `Example:` `dev-metrics get pr_cycle_coding --from 30d`
- `pr.created_at - min(pr_commits.authored_at)` — time spent developing the change locally before opening the PR.

### Pickup Time (`pr_cycle_pickup`)
  `Example:` `dev-metrics get pr_cycle_pickup --from 30d`
- `min(review.submitted_at where user != author) - max(pr.created_at, ready_for_review_ts)` — the single most actionable PR metric.
- Business-hours-aware when team config supplies `timezone` + `workingHours`.

### Review Time (`pr_cycle_review`)
  `Example:` `dev-metrics get pr_cycle_review --from 30d`
- `max(review.submitted_at where state=APPROVED) - min(review.submitted_at)`.

### Merge Time (`pr_cycle_merge`)
  `Example:` `dev-metrics get pr_cycle_merge --from 30d`
- `pr.merged_at - max(review.submitted_at where state=APPROVED)`.

All four distributions report `{ n, min, p50, p75, p85, p95, max }` — no `mean` field anywhere.

## Flow Framework Metrics (Kersten / Vacanti)

### Throughput (`flow_throughput`)
  `Example:` `dev-metrics get flow_throughput --from 30d`
- Count of issues entering `statusCategory = done` per week.

### Work-in-Progress (`flow_wip`)
  `Example:` `dev-metrics get flow_wip --from 30d`
- Count of issues in `statusCategory = indeterminate` at time `t`, sampled across the window.

### Flow Efficiency (`flow_efficiency`)
  `Example:` `dev-metrics get flow_efficiency --from 30d`
- **Definition:** For each Jira issue resolved in the window, the fraction of its delivery-flow time spent in **active** work (developer hands on the keyboard) versus **gate** time (queued for a reviewer, for QA, for a release window, or blocked externally). Backlog time and time after resolution are excluded — the metric measures the in-flight portion of the item's life.
- **Formula:** `activeSeconds / (activeSeconds + gateSeconds)` aggregated across resolved issues in the window. Reported as a scalar ratio between 0 and 1.
- **Gate-cause breakdown.** Output carries `gateBreakdown` — an array keyed by five fixed `gateKind` categories: `code-review`, `qa`, `deploy`, `external-blocker`, `other`. Every category appears in every successful response (zero-filled if unused) so downstream renderers draw stable charts. Each entry carries `seconds` and `ratio` (share of `gateSeconds`).
- **Internal-only companion ratio.** `valueExcludingExternalBlocker` strips `external-blocker` seconds from both numerator and denominator so teams can distinguish "we're slow" from "we're blocked". Both figures ship — the operator picks which to cite.
- **Configuration.** Status → role / gate-kind mapping lives in `flow.columnRoles` in `dev-metrics.config.yaml`. See [configuration.md](configuration.md#flow-columnroles) and the annotated example in [`dev-metrics.config.example.yaml`](../dev-metrics.config.example.yaml) for the shape. The config file is per-repo and gitignored; the upstream repo ships only generic regex patterns, never specific customer status names.
- **Fallback when unconfigured.** With empty `flow.columnRoles`, classification falls back to Jira's coarse `statusCategoryKey`: `done → terminal`, `new → backlog`, `indeterminate → active-work`, null → `unknown`. A crude-but-non-null scalar still ships; `reason` names the fallback and prompts the operator to configure for meaningful gate breakdowns.
- **Unclassified-status surfacing.** Statuses with non-zero dwell time that match no rule and have no `statusCategoryKey` appear in `unclassifiedStatuses` alongside a `reason` hint naming how many statuses the operator's config is missing. No silent defaulting — honesty over helpfulness.
- **Prerequisite:** Jira changelog must be populated (default sync already covers this). Per-issue status-history is reconstructed by walking `jira_issue_changelog` via the shared `walkStatusHistory` primitive (spec 006 plan 1), which the CFD metric also uses.
- **Anti-pattern:** never reported per engineer. Flow efficiency is a property of the work item and the workflow-plus-capacity system, not of an individual. See [anti-patterns.md](anti-patterns.md#flow-efficiency-is-a-work-item-metric).

### Flow Distribution (`flow_distribution`)
  `Example:` `dev-metrics get flow_distribution --from 30d`
- Feature / Defect / Debt / Risk ratio, computed from issue type name via a configurable mapping.

### Cycle Time Distribution
- Issue `resolutiondate - created` per work item; reported as a distribution, never a lone mean.

### Little's Law sanity badge
- `avg(WIP) ≈ avg(throughput) × avg(cycleTime)`. A divergence beyond 50% surfaces a yellow warning — usually signals a measurement problem (stale tickets, wrong status category mapping).

## Review Health

### Coverage (`review_coverage`)
  `Example:` `dev-metrics get review_coverage --from 30d`
- Fraction of merged PRs with ≥1 non-author review.

### Depth (paired with Coverage — never shown alone)
- Distribution of **comments per PR** (review + issue comments).
- Distribution of **distinct reviewers per PR**.

### Requested Changes Rate (`review_requested_changes_rate`)
  `Example:` `dev-metrics get review_requested_changes_rate --from 30d`
- Fraction of merged PRs with at least one `CHANGES_REQUESTED` state.

## Quality

### Reopen Rate (`reopen_rate`)
  `Example:` `dev-metrics get reopen_rate --from 30d`
- Fraction of closed Jira issues whose changelog contains a status transition out of a `done` category.

### Revert Rate (`revert_rate`)
  `Example:` `dev-metrics get revert_rate --from 30d`
- Fraction of merged PRs subsequently (or themselves) titled `Revert ...`.

## Outliers

### PR Size (`outlier_pr_size`)
  `Example:` `dev-metrics get outlier_pr_size --from 30d`
- PRs whose `additions + deletions > P95` of the cohort.

### PR Age (`outlier_pr_age`)
  `Example:` `dev-metrics get outlier_pr_age --from 30d`
- Open PRs with last activity older than 14 days (defaults; tunable in v2).

### Ticket Cycle (`outlier_ticket_cycle`)
  `Example:` `dev-metrics get outlier_ticket_cycle --from 30d`
- Closed tickets whose cycle time exceeds P95 of their issue type's cohort.

### Status Hops (`outlier_ticket_hops`)
  `Example:` `dev-metrics get outlier_ticket_hops --from 30d`
- Tickets whose status-transition count exceeds P95 of the cohort (v2).

## Bottlenecks

### Stale PRs (`bottleneck_stale_pr`)
  `Example:` `dev-metrics get bottleneck_stale_pr --from 30d`
- Open PRs with no activity for N days (default 7).

### Aging Tickets (`bottleneck_aging_ticket`)
  `Example:` `dev-metrics get bottleneck_aging_ticket --from 30d`
- Tickets spending more time in their current column than historical P85 (v2).

### Reviewer Load (`bottleneck_reviewer_load`)
  `Example:` `dev-metrics get bottleneck_reviewer_load --from 30d`
- Open review requests per reviewer.
- **Operational triage only.** Never use for performance evaluation — see [anti-patterns.md](anti-patterns.md).

## Hotspots (`hotspot_churn_complexity`)

- v1: commits in the scope × avg additions+deletions per commit (repo-level).
- v2: per-file churn × complexity proxy requires opt-in per-commit file-stats ingestion (rate-limit cost).

## SPACE Framework Tagging

Every metric in the registry carries a `space[]` field listing one or more SPACE dimensions (Forsgren et al., ACM Queue 2021):

- **S** — Satisfaction (developer well-being)
- **P** — Performance (outcomes)
- **A** — Activity (counts of actions)
- **C** — Communication & collaboration
- **E** — Efficiency & flow

The UI renders these as small badges on each metric card to reinforce the multidimensional stance — and to discourage readers from collapsing the dashboard into "the one number."

## CFD + Time-in-Status (Vacanti / Kanban)

### Cumulative Flow Diagram (`flow_cfd`)
  `Example:` `dev-metrics get flow_cfd --from 30d`
- Stacked-area visualisation of issue counts in each board column over time.
- **Prerequisite:** the board has its column configuration ingested (`jira_board_columns` populated). UI shows a clear warning when missing.
- Per-board (not project-rolled-up) — boards have different column configs and aggregating obscures.
- Reads parallel bands as stable flow; widening bands signal bottlenecks; narrowing bands signal underutilisation.

### Time in Status (`flow_time_in_status`)
  `Example:` `dev-metrics get flow_time_in_status --from 30d`
- Distribution of dwell time per board column. Boxplot per column.
- Open dwells are window-truncated rather than dropped — long-blocked tickets stay visible.
- Same prerequisite as CFD.

### Cycle Time by Issue Type (`flow_cycle_time_by_type`)
  `Example:` `dev-metrics get flow_cycle_time_by_type --from 30d`
- Cycle-time distribution per top-N issue type (default 5). Replaces the aggregate cycle-time figure on Flow because issue-type cohorts (Bug vs Story vs Task) have inherently different shapes.

## CI / Pipelines (DORA-adjacent)

### CI Pass Rate (`ci_pass_rate`)
  `Example:` `dev-metrics get ci_pass_rate --from 30d`
- `success_runs / (success_runs + failure_runs + cancelled_runs)`.
- Excludes `skipped` and other non-conclusive states from the denominator.

### CI Duration (`ci_duration`)
  `Example:` `dev-metrics get ci_duration --from 30d`
- Distribution of `updated_at - run_started_at` per workflow run with both timestamps.
- Reported as percentiles. Median + P85.

### CI Flaky SHAs (`ci_flaky_shas`)
  `Example:` `dev-metrics get ci_flaky_shas --from 30d`
- SHAs that produced both `success` and `failure` conclusions across re-run attempts. Operationally cheap signal for test flakiness.

## Sprints (Scrum / say-do)

### Sprint Say-Do Ratio (`sprint_say_do_ratio`)
  `Example:` `dev-metrics get sprint_say_do_ratio --from 30d`
- For each closed sprint: `completed-at-end / committed-at-start` (clamped to [0,1]).
- "Committed-at-start" = issues whose Sprint changelog assigned them to the sprint before sprint.startDate.
- **Prerequisite:** the Sprint-field changelog history must be retained (it is by default).
- Industry benchmark: ≥70% indicates healthy planning; <60% indicates poor planning or scope churn.
- Summary uses **median**, not mean.

### Sprint Scope Change (`sprint_scope_change`)
  `Example:` `dev-metrics get sprint_scope_change --from 30d`
- Decomposition of mid-sprint scope changes into `added`, `removed`, and `reEstimated` work.
- `added` = issues joined the sprint after startDate.
- `removed` = issues left the sprint after startDate.
- `reEstimated` = issues whose Story Points changed mid-sprint.

## PR Review Iterations + Force-Push

### PR Review Iterations (`pr_review_iterations`)
  `Example:` `dev-metrics get pr_review_iterations --from 30d`
- Distribution of CHANGES_REQUESTED → resubmission cycles per merged PR.
- Direct, observable form of LinearB's "PR Maturity": surfaces PRs that bounced through many review rounds.

### PR Force-Push Count (`pr_force_push_count`)
  `Example:` `dev-metrics get pr_force_push_count --from 30d`
- Distribution of `head_ref_force_pushed` timeline events per merged PR. Indicates rebase pain or re-work intensity.
- Surfaced as a supplementary indicator on the PR Cycle page next to Pickup Time.

## Status-Hop Outliers (`outlier_ticket_hops`)

- Tickets whose number of status transitions exceeds the P95 of their issuetype cohort. Surfaces "ping-pong" tickets bouncing between states.
- Cohorts with fewer than 5 issues are skipped (P95 unreliable at small N).

## Trends

Every distributional metric can be queried as a 12-week (or N-week, configurable) trend via:

```
GET /api/metrics/trend?metric=<id>&weeks=12&percentile=p50
```

Trends are computed **on-demand** by re-running each metric over rolling weekly windows. There is no snapshot table and no scheduled aggregator job. The query layer is fast enough at the local-DB scale we target.

## Distribution shape

Every distributional metric uses the same envelope:
```json
{ "n": 42, "min": 120, "p50": 540, "p75": 1200, "p85": 2100, "p95": 4800, "max": 7200 }
```
There is deliberately **no `mean` field**. Cycle times, PR sizes, review times, and MTTR are all right-skewed log-normal-ish — arithmetic means mislead. If you feel an urge to add one, read *Accelerate* first, then don't.
