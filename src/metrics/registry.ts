/**
 * SPACE dimension letters (Forsgren et al., ACM Queue 2021):
 *   S — Satisfaction (developer well-being)
 *   P — Performance (outcomes)
 *   A — Activity (counts of actions)
 *   C — Communication & collaboration
 *   E — Efficiency & flow
 *
 * Every metric is tagged with the dimension(s) it serves. The UI renders these
 * as small badges on each metric card to reinforce the multidimensional stance
 * the platform inherits from the SPACE framework — and to discourage readers
 * from collapsing the dashboard into "the one number".
 */
export type SpaceDimension = 'S' | 'P' | 'A' | 'C' | 'E';

export interface MetricMeta {
  id: string;
  name: string;
  definition: string;
  formula: string;
  unit: 'seconds' | 'count' | 'ratio' | 'percent' | 'score';
  chaossId?: string;
  prerequisites: string[];
  distribution?: 'median-p85' | 'median-p95' | 'none';
  space: SpaceDimension[];
  notes?: string;
}

export const METRICS: Record<string, MetricMeta> = {
  dora_df: {
    id: 'dora_df',
    name: 'Deployment Frequency',
    definition: 'How often successful production deployments occur for a given scope.',
    formula: 'count(deploy_events where source resolved successfully) / interval',
    unit: 'count',
    prerequisites: ['deploy-signal-available'],
    space: ['P', 'E'],
    notes:
      'Uses cascading deploy signal: Deployments API → default-branch merges → tagged releases.',
  },
  dora_lt: {
    id: 'dora_lt',
    name: 'Lead Time for Changes',
    definition: 'Time from first commit of a change to production deploy.',
    formula: 'deploy_ts - first_commit_authored_at (per PR)',
    unit: 'seconds',
    prerequisites: ['deploy-signal-available'],
    distribution: 'median-p85',
    space: ['E'],
  },
  dora_cfr: {
    id: 'dora_cfr',
    name: 'Change Failure Rate',
    definition:
      'Fraction of deployments that result in a failure (rollback, revert, or failed status).',
    formula: 'deploys_with_failure / total_deploys',
    unit: 'ratio',
    prerequisites: ['deploy-signal-available'],
    space: ['P'],
  },
  dora_mttr: {
    id: 'dora_mttr',
    name: 'Mean Time to Restore',
    definition:
      'Time from a failed deploy to the next successful restore deploy (or revert merge).',
    formula: 'restore_ts - failure_ts (per incident)',
    unit: 'seconds',
    prerequisites: ['deploy-signal-available'],
    distribution: 'median-p85',
    space: ['E'],
    notes:
      'Despite the name, report median + percentiles; means are misleading on MTTR distributions.',
  },
  pr_cycle_coding: {
    id: 'pr_cycle_coding',
    name: 'PR Cycle — Coding Time',
    definition: 'Time from the first commit on a PR to when the PR is opened.',
    formula: 'pr.created_at - min(pr_commits.authored_at)',
    unit: 'seconds',
    chaossId: 'change-request-review-duration',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E'],
  },
  pr_cycle_pickup: {
    id: 'pr_cycle_pickup',
    name: 'PR Cycle — Pickup Time',
    definition: 'Time from PR opened (or ready-for-review) to the first non-author review.',
    formula:
      'min(review.submitted_at where user != author) - max(pr.created_at, ready_for_review_ts)',
    unit: 'seconds',
    chaossId: 'change-request-review-duration',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E', 'C'],
    notes:
      'The single most actionable PR metric. Business-hours-aware when team config is present.',
  },
  pr_cycle_review: {
    id: 'pr_cycle_review',
    name: 'PR Cycle — Review Time',
    definition: 'Time from first review to approval.',
    formula: 'max(review.submitted_at where state=APPROVED) - min(review.submitted_at)',
    unit: 'seconds',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E', 'C'],
  },
  pr_cycle_merge: {
    id: 'pr_cycle_merge',
    name: 'PR Cycle — Merge Time',
    definition: 'Time from approval to merge.',
    formula: 'pr.merged_at - max(review.submitted_at where state=APPROVED)',
    unit: 'seconds',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E'],
  },
  flow_throughput: {
    id: 'flow_throughput',
    name: 'Flow Throughput',
    definition: 'Issues transitioning to the Done status category per week.',
    formula: 'count(issues entering statusCategory=done in week)',
    unit: 'count',
    prerequisites: [],
    space: ['A', 'E'],
  },
  flow_wip: {
    id: 'flow_wip',
    name: 'Flow Work-in-Progress',
    definition: 'Count of issues in an in-progress status at a given time.',
    formula: 'count(issues with statusCategory=indeterminate at time t)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  flow_efficiency: {
    id: 'flow_efficiency',
    name: 'Flow Efficiency',
    definition: 'Share of flow time spent in active rather than waiting states.',
    formula: 'sum(active_time) / sum(active_time + waiting_time)',
    unit: 'ratio',
    prerequisites: ['workflow-has-waiting-states'],
    space: ['E'],
  },
  flow_distribution: {
    id: 'flow_distribution',
    name: 'Flow Distribution',
    definition: 'Share of capacity across work types (feature / defect / debt / risk).',
    formula: 'count(issues of type X) / total_issues, per week',
    unit: 'ratio',
    prerequisites: ['work-type-mapping'],
    space: ['A'],
  },
  review_coverage: {
    id: 'review_coverage',
    name: 'Review Coverage',
    definition: 'Fraction of merged PRs that received at least one review from a non-author.',
    formula: 'prs_with_1+_nonauthor_review / total_merged_prs',
    unit: 'ratio',
    prerequisites: [],
    space: ['C', 'E'],
  },
  review_depth_comments: {
    id: 'review_depth_comments',
    name: 'Review Depth — Comments',
    definition: 'Distribution of review comment counts per PR.',
    formula: 'count(review_comments + issue_comments by non-author) per PR',
    unit: 'count',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['C', 'E'],
  },
  review_depth_reviewers: {
    id: 'review_depth_reviewers',
    name: 'Review Depth — Reviewers',
    definition: 'Distribution of distinct reviewer count per PR.',
    formula: 'count(distinct reviewers) per PR',
    unit: 'count',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['C'],
  },
  review_requested_changes_rate: {
    id: 'review_requested_changes_rate',
    name: 'Requested Changes Rate',
    definition: 'Fraction of PRs where at least one review requested changes.',
    formula: 'prs_with_any_CHANGES_REQUESTED / total_prs',
    unit: 'ratio',
    prerequisites: [],
    space: ['C'],
  },
  reopen_rate: {
    id: 'reopen_rate',
    name: 'Issue Reopen Rate',
    definition: 'Fraction of closed issues that were reopened at least once.',
    formula: 'reopened_issues / total_closed_issues',
    unit: 'ratio',
    prerequisites: [],
    space: ['P'],
  },
  revert_rate: {
    id: 'revert_rate',
    name: 'Revert Rate',
    definition: 'Fraction of merged PRs that were subsequently reverted.',
    formula: 'merged_prs_followed_by_revert / total_merged_prs',
    unit: 'ratio',
    prerequisites: [],
    space: ['P'],
  },
  outlier_pr_size: {
    id: 'outlier_pr_size',
    name: 'Outlier — PR Size',
    definition: 'PRs with additions+deletions above the cohort P95.',
    formula: 'additions + deletions > P95(cohort)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  outlier_pr_age: {
    id: 'outlier_pr_age',
    name: 'Outlier — PR Age',
    definition: 'Open PRs with time-since-last-update exceeding the cohort cycle-time P95.',
    formula: 'now - pr.updated_at > P95(merged_cohort_cycle_time)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  outlier_ticket_cycle: {
    id: 'outlier_ticket_cycle',
    name: 'Outlier — Ticket Cycle Time',
    definition: 'Tickets whose cycle time exceeds cohort P95 for their issue type.',
    formula: 'cycle_time > P95(issuetype_cohort)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  outlier_ticket_hops: {
    id: 'outlier_ticket_hops',
    name: 'Outlier — Status Hops',
    definition:
      'Tickets whose number of status transitions exceeds the P95 of their issuetype cohort — surfaces "ping-pong" tickets bouncing between states.',
    formula: 'transitions > P95(issuetype_cohort_transitions)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  bottleneck_stale_pr: {
    id: 'bottleneck_stale_pr',
    name: 'Bottleneck — Stale PRs',
    definition: 'Open PRs with no activity for N days (default 7).',
    formula: 'state=open AND now - updated_at > N days',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  bottleneck_aging_ticket: {
    id: 'bottleneck_aging_ticket',
    name: 'Bottleneck — Aging Tickets',
    definition: 'Tickets spending more time in their current column than historical P85.',
    formula: 'time_in_current_status > P85(column_historical)',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
  },
  bottleneck_reviewer_load: {
    id: 'bottleneck_reviewer_load',
    name: 'Bottleneck — Reviewer Load',
    definition: 'Open review requests per reviewer (operational triage, NOT performance).',
    formula: 'count(requested_reviewers where pr.state=open) per reviewer',
    unit: 'count',
    prerequisites: [],
    space: ['E'],
    notes: 'For triage only. Never use for performance evaluation (per Accelerate/SPACE).',
  },
  hotspot_churn_complexity: {
    id: 'hotspot_churn_complexity',
    name: 'Hotspot — Churn × Complexity',
    definition: 'Files with high commit churn AND high complexity proxy.',
    formula: 'churn × (avg additions+deletions per touch)',
    unit: 'score',
    prerequisites: [],
    space: ['A'],
  },

  // ─── spec 002 additions ──────────────────────────────────────────────────

  flow_cfd: {
    id: 'flow_cfd',
    name: 'Cumulative Flow Diagram',
    definition:
      'Stacked-area visualisation of issue counts in each board column over time. Parallel bands signal stable flow; widening bands signal bottlenecks; narrowing bands signal underutilisation.',
    formula:
      'for each day d in window, for each board column c: count(issues whose status-as-of-d ∈ c.statusIds)',
    unit: 'count',
    prerequisites: ['board-column-config-ingested'],
    space: ['E'],
  },
  flow_time_in_status: {
    id: 'flow_time_in_status',
    name: 'Time in Status',
    definition:
      'Distribution of dwell time per Jira board column — how long issues sit in each status before moving.',
    formula:
      'for each transition into column c: leave_ts - enter_ts (open-truncated to scope.to). Distribution per column.',
    unit: 'seconds',
    prerequisites: ['board-column-config-ingested'],
    distribution: 'median-p85',
    space: ['E'],
  },
  flow_cycle_time_by_type: {
    id: 'flow_cycle_time_by_type',
    name: 'Cycle Time by Issue Type',
    definition:
      'Cycle-time distribution computed independently for each top-N issue type (Story, Bug, Task, etc.). Replaces the aggregated cycle-time figure because issue-type cohorts have inherently different shapes.',
    formula:
      'per issuetype t: distribution(resolutiondate - created for issues with type=t and resolutiondate in window)',
    unit: 'seconds',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E'],
  },
  ci_pass_rate: {
    id: 'ci_pass_rate',
    name: 'CI Pass Rate',
    definition: 'Fraction of GitHub Actions workflow runs that completed with conclusion=success.',
    formula: 'success_runs / total_runs',
    unit: 'ratio',
    prerequisites: [],
    space: ['P', 'E'],
  },
  ci_duration: {
    id: 'ci_duration',
    name: 'CI Duration',
    definition: 'Distribution of workflow run wall-clock duration.',
    formula: 'updated_at - run_started_at per workflow run with both timestamps populated',
    unit: 'seconds',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E'],
  },
  ci_flaky_shas: {
    id: 'ci_flaky_shas',
    name: 'CI Flaky SHAs',
    definition:
      'Commit SHAs that produced both success and failure conclusions across re-run attempts — the operationally cheap signal for test flakiness.',
    formula:
      'distinct head_sha where count(distinct conclusion across run_attempts) >= 2 AND conclusions include both success and failure',
    unit: 'count',
    prerequisites: [],
    space: ['P', 'E'],
  },
  sprint_say_do_ratio: {
    id: 'sprint_say_do_ratio',
    name: 'Sprint Say-Do Ratio',
    definition:
      'For each closed sprint, the fraction of issues committed at sprint start that were completed by sprint end. Healthy planning is ≥70% (Atlassian / industry benchmark); <60% indicates poor planning or scope churn.',
    formula:
      'completed-at-end / committed-at-start, clamped to [0,1]. "Committed-at-start" = issues whose Sprint changelog assigned them to the sprint before sprint.startDate.',
    unit: 'ratio',
    prerequisites: ['sprint-changelog-history-available'],
    space: ['P'],
  },
  sprint_scope_change: {
    id: 'sprint_scope_change',
    name: 'Sprint Scope Change',
    definition:
      'Decomposition of mid-sprint scope changes into added work, removed work, and re-estimated work. Diagnoses whether scope instability comes from unplanned work, deliberate adjustments, or estimation drift.',
    formula:
      'added = issues joined to sprint after startDate; removed = issues removed from sprint after startDate; reEstimated = issues whose Story Points changed mid-sprint',
    unit: 'count',
    prerequisites: ['sprint-changelog-history-available'],
    space: ['P'],
  },
  pr_review_iterations: {
    id: 'pr_review_iterations',
    name: 'PR Review Iterations',
    definition:
      'Distribution of CHANGES_REQUESTED → resubmission cycles per merged PR. Direct, observable form of LinearB\'s "PR Maturity": surfaces PRs that bounce through many review rounds.',
    formula:
      'per merged PR: count(CHANGES_REQUESTED reviews followed by another non-author review)',
    unit: 'count',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['C', 'E'],
  },
  pr_force_push_count: {
    id: 'pr_force_push_count',
    name: 'PR Force-Push Count',
    definition:
      'Distribution of head_ref_force_pushed timeline events per PR. Indicates rebase pain or re-work intensity.',
    formula: 'per PR in scope: count(gh_timeline_events.event = "head_ref_force_pushed")',
    unit: 'count',
    prerequisites: [],
    distribution: 'median-p85',
    space: ['E'],
  },
};

export function getMetric(id: string): MetricMeta | undefined {
  return METRICS[id];
}
