# Metric interpretation reference

Threshold bands and synthesis heuristics for the team-report skill. Sourced from DORA State-of-DevOps reports, LinearB's 2024 benchmarks, the Flow Framework (Mik Kersten), and the SPACE framework. Use these as **reference points**, not hard laws — team context (regulated industry? greenfield vs. legacy? embedded vs. SaaS?) matters.

> **How to read this:** 🟢 green = high performer, 🟡 amber = middle of the pack, 🔴 red = elite rebuilding or genuinely stuck. Never report a band without the underlying number + `n` + trend.

---

## DORA four keys

The DORA quartet is the most widely-benchmarked set. Elite/High/Medium/Low bands per the 2023 State of DevOps report.

### `dora_df` — Deployment Frequency

| Band | Cadence | Notes |
|---|---|---|
| 🟢 Elite   | On-demand / multiple per day | SaaS with continuous deploy. |
| 🟢 High    | Daily → weekly               | Healthy CD pipeline. |
| 🟡 Medium  | Weekly → monthly             | Typical enterprise. |
| 🔴 Low     | < monthly                    | Batched deploys, heavy manual gate. |

**Gotchas:** DF measures **frequency**, not speed. A team deploying tiny changes frequently looks better here than a team deploying carefully-batched releases — but both can be healthy. Pair with Change Failure Rate: DF without CFR is noise.

### `dora_lt` — Lead Time for Changes (commit → deploy)

Report P50 + P85. P95 in the appendix. Never a lone mean.

| Band | P50 threshold |
|---|---|
| 🟢 Elite  | < 1 day |
| 🟢 High   | 1–7 days |
| 🟡 Medium | 1–4 weeks |
| 🔴 Low    | > 1 month |

**Gotchas:** LT can look bad because of long-lived feature branches that aren't actually slow work — they're unmerged WIP. Check flow throughput + cycle-time-by-type to disambiguate.

### `dora_cfr` — Change Failure Rate

| Band | Threshold |
|---|---|
| 🟢 Elite/High | 0–15% |
| 🟡 Medium     | 16–30% |
| 🔴 Low        | > 30% |

**Proxy disclosure:** our CFR uses PR titles starting with `Revert ` as the failure signal (a conservative proxy). If a team doesn't follow that convention, CFR reads artificially low — note this in the report rather than trusting the number blindly.

### `dora_mttr` — Mean Time to Restore

Report P50 + P85. Never a lone mean (MTTR distributions are severely right-skewed; mean is misleading).

| Band | P50 threshold |
|---|---|
| 🟢 Elite  | < 1 hour |
| 🟢 High   | < 1 day |
| 🟡 Medium | 1–7 days |
| 🔴 Low    | > 1 week |

---

## PR cycle time (LinearB canon)

LinearB's 2024 benchmarks for P50 are the dominant reference. We report P50/P85/P95 per stage.

### `pr_cycle_coding` — PR creation ← first commit

| Band | P50 | P85 |
|---|---|---|
| 🟢 | < 1 day   | < 3 days |
| 🟡 | 1–3 days  | 3–7 days |
| 🔴 | > 3 days  | > 7 days |

Long coding time usually means long-lived feature branches — same failure mode as high DORA LT.

### `pr_cycle_pickup` — PR opened → first non-author review ⭐

**The single most actionable metric.** Pickup time is a pure signal of reviewer-availability friction; it doesn't depend on PR quality or reviewer depth.

| Band | P50 | P85 |
|---|---|---|
| 🟢 Elite  | < 4 hours (business-hours) | < 1 day |
| 🟢 High   | < 1 day  | < 2 days |
| 🟡 Medium | 1–2 days | 2–5 days |
| 🔴 Low    | > 2 days | > 5 days |

**Remedies (when red):**
- Dedicated review time block on the team calendar.
- CODEOWNERS rotation / round-robin assignment.
- "Review before starting new work" team norm.
- Review-on-Slack-notification SLA.

### `pr_cycle_review` — first review → approval

| Band | P50 | P85 |
|---|---|---|
| 🟢 | < 4 hours | < 1 day |
| 🟡 | 4h–1d     | 1–3 days |
| 🔴 | > 1 day   | > 3 days |

Slow review time can mean: tests are slow (reviewer waits for CI), PRs are too large to review in one pass, or reviewers context-switch heavily. Check PR size outliers + CI duration to disambiguate.

### `pr_cycle_merge` — approval → merge

| Band | P50 |
|---|---|
| 🟢 | < 30 minutes |
| 🟡 | 30m–2h |
| 🔴 | > 2h |

Usually dominated by auto-merge queue depth or manual merge gates. A red band here with green everywhere else = fix the merge queue.

---

## Flow & delivery

### `flow_throughput` — items resolved per week

No industry-standard threshold (wildly team-size-dependent). Look at:
- **Stability of throughput** (low CoV = predictable, high CoV = spiky) — often a better signal than raw count.
- **12-week trend** — is it growing, flat, or declining? Declining is a yellow flag regardless of absolute level.

### `flow_efficiency` — active time / wait time

| Band | Threshold |
|---|---|
| 🟢 | > 40% |
| 🟡 | 15–40% |
| 🔴 | < 15% |

**Prereq:** requires configured "waiting" states on the Jira board. If `prereq.ok === false`, do not compute or report a band — just note the config gap.

### `sprint_say_do_ratio` — completed / committed

| Band | Median ratio |
|---|---|
| 🟢 | 80–95% (consistently, across ≥6 sprints) |
| 🟡 | 60–80% |
| 🔴 | < 60% |

**> 100% is also a yellow flag:** either planning was too conservative or work-in-scope grew mid-sprint. The `scope_change` decomposition (add/remove/carryover) tells you which.

### `ci_pass_rate`

| Band | Threshold |
|---|---|
| 🟢 | > 90% first-try pass |
| 🟡 | 70–90% |
| 🔴 | < 70% (flakiness or breakage epidemic) |

**Flaky SHAs:** a commit SHA appearing with both success and failure runs is a classic flaky-test signal. Report the top-N flaky SHAs with commit URLs (the CLI provides them).

### `ci_duration`

| Band | P50 | P85 |
|---|---|---|
| 🟢 | < 5 min  | < 10 min |
| 🟡 | 5–15 min | 10–30 min |
| 🔴 | > 15 min | > 30 min |

CI duration compounds: slow CI → reviewer waits → pickup time grows → sprint velocity drops. Often the highest-ROI fix.

---

## Review health

### `review_coverage` (paired)

| Band | Threshold |
|---|---|
| 🟢 | > 90% of merged PRs reviewed |
| 🟡 | 70–90% |
| 🔴 | < 70% |

**Never report without depth.** High coverage + low depth = rubber-stamp culture. That is NOT a green signal.

### `review_depth_comments` (paired)

| Band | P50 comments/PR |
|---|---|
| 🟢 | ≥ 3 |
| 🟡 | 1–2 |
| 🔴 | < 1 (rubber-stamp) |

### `pr_review_iterations` — CHANGES_REQUESTED → resubmission cycles

| Band | P50 |
|---|---|
| 🟢 | 0–1 |
| 🟡 | 2 |
| 🔴 | ≥ 3 (excessive back-and-forth — PRs likely too big or spec unclear) |

---

## Quality

### `reopen_rate`

| Band | Threshold |
|---|---|
| 🟢 | < 5% |
| 🟡 | 5–10% |
| 🔴 | > 10% |

### `revert_rate`

| Band | Threshold |
|---|---|
| 🟢 | < 5% |
| 🟡 | 5–10% |
| 🔴 | > 10% |

**Revert rate trending up is a severe signal** — it means changes are shipping broken and being rolled back. Correlate with CFR.

---

## Outliers

### `outlier_pr_size`
- Threshold: PRs with ≥ 1000 additions+deletions. List top 10 with PR URL for drill-through.

### `outlier_pr_age`
- Threshold: PRs open > 14 days with no merge. Top 10 with URL.

### `outlier_ticket_cycle`
- Threshold: issues with cycle time > P95 of the type's distribution. Top 10 with Jira link.

### `outlier_ticket_hops` — **ping-pong tickets** ⭐
- Threshold: issues with ≥ 10 status transitions in the window. This is often the most revealing outlier — signals unclear DoD, thrashing between QA and dev, or missing spec.
- Call out the top 3 by hop count; list the key + count.

---

## Cross-metric patterns to look for

The skill's real value is synthesis. These are the common cascades:

### The "CI reliability → delivery" cascade
Low CI pass rate (< 70%) AND high PR pickup time (P85 > 3d) AND low sprint say-do (< 60%) together → CI flakiness is making reviewers avoid the queue; reviewers avoiding the queue stalls delivery; stalled delivery tanks sprint completion. **Fix order:** CI stability first, then pickup, then sprint planning. Don't reshuffle sprints before the CI is green.

### The "QA gate thrash" pattern
High `ticket_hops` outliers AND high sprint scope change AND high bug proportion in flow distribution → tickets are bouncing between QA and dev, QA cycle is eating planned capacity, devs are context-switching between new work and bug fires. **Fix order:** consolidate QA gate, establish DoD checklist, protect planning window.

### The "rubber-stamp review" pattern
High review coverage (> 90%) AND low review depth (< 1 comment/PR) AND high revert rate (> 10%) → reviews are happening but not catching issues. **Fix:** pair programming for high-risk changes, mandatory tests before approval, consider review randomization so specialists don't bottleneck.

### The "big-PR merge queue" pattern
High PR size outliers AND high review time (P85 > 3d) AND high merge time (P85 > 2h) → PRs are too big to review in one pass; reviewers batch context; merge queue backs up. **Fix:** PR size SLA (ship < 400 LOC changes), feature-flag-based partial merges.

### The "long-lived feature branch" pattern
High coding time (P85 > 7d) AND high DORA LT (P85 > 7d) AND healthy review/merge times → branches are sitting unmerged, not slow work. **Fix:** trunk-based development, feature flags, shorter branches.

---

## Writing synthesis in the report

When you find one of these patterns, say so **explicitly** in the bottleneck list. Example:

> **1. CI reliability is the upstream bottleneck, not sprint planning.** CI pass rate is 66% (🔴, n=218 runs over 17 days), PR pickup P85 is 9.8d (🔴), sprint say-do ratio has a median of 14% across 22 sprints. The pattern matches the "CI reliability → delivery" cascade: flaky CI makes reviewers avoid the queue, the queue stalls, sprint completion drops. **What to try first:** triage the top 10 flaky SHAs (see Appendix), stabilise CI, *then* revisit sprint sizing. Expected impact: unblocking pickup time alone typically returns 30-50% of lost cycle time.

Specific numbers + pattern name + fix-ordering + expected impact. That's the format.
