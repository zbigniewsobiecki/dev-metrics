# Sync semantics

## Commands

```bash
dev-metrics sync                                       # both sources
dev-metrics sync --source github                       # GitHub only
dev-metrics sync --source jira                         # Jira only
dev-metrics sync --from 2026-04-11 --to 2026-04-18     # closed window
dev-metrics sync --from 2026-04-11                     # open-ended upper bound (= now)
dev-metrics sync --repos owner/a,owner/b               # scope override
dev-metrics sync --jira-projects ABC,XYZ               # scope override
dev-metrics sync --full-resync --from 2026-04-11       # ignore watermark, but still bounded by --from
dev-metrics sync --prune-before 2026-04-11             # maintenance: delete older rows, exit
```

`--from` and `--to` accept either `YYYY-MM-DD` (start-of-day / end-of-day UTC) or full ISO 8601.

## Time-window semantics

The CLI builds a single `TimeWindow` `{ from, to, fullResync }` and passes it to every ingestor. The window is enforced **everywhere** — PRs, review comments, issue comments, commits, workflow runs, deployments, Jira issues, Jira worklogs.

**Effective lower bound for an incremental fetch:**

| `--full-resync` | `--from` | watermark | effective `since` |
|---|---|---|---|
| true  | set    | (any)  | `--from` |
| true  | unset  | (any)  | unbounded |
| false | unset  | unset  | unbounded — see "first-run default" below |
| false | unset  | set    | watermark |
| false | set    | unset  | `--from` |
| false | set    | set    | **MAX(`--from`, watermark)** — the more restrictive bound wins |

**First-run default:** if `--from` is omitted **and** the database has zero `sync_watermarks` rows, the CLI defaults `--from` to **1 year ago** so the first run is bounded. A log line at info reports the effective default.

**Upper bound (`--to`):** every ingestor checks `withinWindow` per row; pageful endpoints that support a server-side upper bound use it (`/commits?until=`, `/actions/runs?created=>=A..<=B`).

## Per-resource time field

Each ingestor filters on the field documented below. Pick `--from`/`--to` accordingly.

| Resource | Field used to filter | Notes |
|---|---|---|
| GitHub PRs | `pr.updated_at` | sorted desc; break on lower bound |
| GitHub review comments | `comment.updated_at` | repo-wide `since=` + sorted asc; break on upper bound |
| GitHub issue comments | `comment.updated_at` | same as above |
| GitHub commits (default branch) | `commit.committer.date` (**not authored date**) | rebased commits authored long ago can show as recent |
| GitHub workflow runs | `run.created_at` | server-side `created` accepts a closed range |
| GitHub deployments | `deployment.created_at` | API has no `since`; client-side break on lower bound |
| GitHub deployment statuses | (per-deployment) | refetched for every kept deployment |
| GitHub check runs / statuses | (per-PR head SHA) | scoped naturally; not time-filtered |
| Jira issues | `issue.updated` | JQL `updated >= ... AND updated <= ...` |
| Jira changelog | (per harvested issue) | naturally bounded by the issue set |
| Jira comments | (per harvested issue) | naturally bounded |
| Jira worklogs | `worklog.updated` (or `created`) | instance-wide `since=` epoch + client-side `to` filter |

## Watermarks

Watermarks live in the `sync_watermarks` table, keyed by `(resource_kind, scope_key)`:

| resource_kind | scope_key | what it tracks |
|---|---|---|
| `gh_prs` | `owner/repo` | newest PR `updated_at` seen |
| `gh_review_comments` | `owner/repo` | newest review-comment `updated_at` |
| `gh_issue_comments` | `owner/repo` | newest issue-comment `updated_at` |
| `gh_commits` | `owner/repo@branch` | newest default-branch commit `committed_at` |
| `gh_workflow_runs` | `owner/repo` | newest workflow run `created_at` |
| `gh_deployments` | `owner/repo` | newest deployment `created_at` |
| `jira_issues` | `PROJECTKEY` | newest issue `updated` |

`--full-resync` ignores the watermark for the sync; `--from` is still respected as the floor.

## Why does Jira pull more than the window requested?

When you run `dev-metrics sync --from 2026-04-10`, Jira fetches:

1. **Issues** with `updated >= 2026-04-10` — bounded by the window.
2. **Full changelog history** for every one of those touched issues — *not* bounded.
3. **Full comment thread** for every touched issue (capped at 500 issues per run) — *not* bounded.

This is intentional. Cycle time, time-in-status, reopen rate, lead time, and SPACE-style flow metrics all need to know **when each status transition happened** — even if the transition was years before the window. If we only stored changelog entries from inside the window, the metric layer would silently report wrong cycle times for any issue that started before `--from`.

Counter-examples (where this surprises operators):
- A 3-year-old ticket with one comment last week → we pull the entire 3-year comment thread.
- An old ticket reopened today → we pull all the historical status transitions to compute "previously closed at, then reopened at".

If you only want to bound DB size after the fact, run `--prune-before <date>` (below).

The CLI progress UX makes this explicit:
```
▶ Jira changelog ACME (full history for 2,355 touched issues)
▶ Jira comments ACME (full thread for 500 touched issues)
```

## Timestamp normalization

Every timestamp written to SQLite is canonical UTC ISO-8601 (`YYYY-MM-DDTHH:MM:SS.sssZ`). This keeps lex-comparisons safe for `--prune-before`, watermarks, and the metric SQL. Atlassian's `/changelog/bulkfetch` returns `created` as a numeric epoch-ms; Jira's other endpoints return strings with `+HHMM` offsets; we normalize all of them at ingest.

If you have a database from before this normalization landed (rows with `+0200` offsets or numeric epoch-ms in `jira_issue_changelog.created`), run:

```bash
dev-metrics maintenance normalize-timestamps
```

It walks every Jira timestamp column, rewrites non-canonical values, and reports per-column counts.

## Pruning over-fetched history

If a previous version (or an unbounded first run) populated rows older than you want, run:

```bash
dev-metrics sync --prune-before 2026-04-11
```

This deletes rows older than the cutoff from `gh_commits`, `gh_workflow_runs`, `gh_review_comments`, `gh_issue_comments`, `gh_deployments`, `gh_deployment_statuses`, `jira_issues` (and cascading children), `jira_issue_changelog`, `jira_comments`, `jira_worklogs`. Watermarks are reset so the next regular sync re-pulls anything from cutoff onward (still bounded by `--from`/window).

Alternative full reset: `rm dev-metrics.db && dev-metrics init`.

## GitHub

**Strategy:** REST-first with Octokit's paginate iterator. For each repo:

1. Upsert repository metadata.
2. List PRs sorted by `updated_at DESC`, break when a PR's `updated_at <= watermark`.
3. For each PR touched this run, fetch detail (additions/deletions/changed_files/commits), reviews, timeline events.
4. Repo-wide `since`-paginated fetches for review comments and issue comments.
5. Default-branch commits via `/commits?sha=<branch>&since=<watermark>`.
6. Workflow runs via `/actions/runs?created=>=<watermark>`.
7. Deployments + statuses (unbounded list; idempotent upsert).
8. Check runs + legacy statuses for the SHA of each recently-touched PR (bounded to 50 per run).

**Rate-limit respect:** Octokit throttling plugin handles primary + secondary limits. On a 429 with `Retry-After: N`, the plugin waits N seconds before retrying (up to 2 retries).

**Idempotency:** Every insert uses `ON CONFLICT DO UPDATE` or `DO NOTHING`; re-runs bump watermarks but produce no duplicate rows.

## Jira

**Strategy:** new `/rest/api/3/search/jql` endpoint (the legacy `/search` was retired October 2025) using two-phase fetch:

1. **Field discovery** (once per sync) — `/rest/api/3/field` populates `jira_fields`; Story Points, Sprint, Epic Link resolvers cached.
2. **Worklog incremental** (instance-wide, once) — `/rest/api/3/worklog/updated?since=` → IDs → `POST /worklog/list` (batched 1000) → `/worklog/deleted?since=` removes locally.
3. **Per project:**
   - `/rest/api/3/project/<KEY>` → metadata, versions, components.
   - `/rest/agile/1.0/board?projectKeyOrId=<KEY>` → boards; `/board/<id>/configuration` → column→status mapping.
   - `/board/<id>/sprint?state=future,active,closed` → sprints.
   - `POST /rest/api/3/search/jql` with `jql: "project = KEY AND updated >= watermark ORDER BY updated ASC"`, `fields: ["updated"]`, cursor via `nextPageToken`. → issue IDs.
   - `POST /rest/api/3/issue/bulkfetch` batches of 100 with `fields: ["*all"]`, `expand: ["names"]` → issue hydration.
   - `POST /rest/api/3/changelog/bulkfetch` batches of 1000 → append-only changelog history.
   - Per-issue `/issue/<id>/comment` (bounded to 500 per sync) → comments.

**Eventual consistency (JSIS):** watermarks are bumped to the MAX(updated) seen in the DB; the next run's JQL uses `>= watermark` to absorb second-granularity collisions and the JSIS write→read window.

**Idempotency:** all inserts are `ON CONFLICT DO UPDATE`/`DO NOTHING`. Sprint custom-field parsing handles both legacy toString blobs and modern objects.

## Link extraction (Jira ↔ GitHub stitching)

After each PR and commit is upserted, the sync runs a pure extractor over the PR's branch ref / title / body / commit messages and persists matches to `jira_issue_pr_links` and `jira_issue_commit_links`. The extractor:

- loads the **allowlist** of project-key prefixes from `jira_projects` once per sync run (no match produces a link unless its prefix is a synced project — this is the primary false-positive defence);
- strips code fences, inline backticks, and URLs from PR / commit bodies before matching so keys inside snippets or hyperlinks are rejected with explicit `reason='inside_code_block'` / `'inside_url'` diagnostics;
- respects word boundaries (`SUPERACME-1` is not matched as `ACME-1`) and demotes mixed-case or lowercase matches one confidence tier;
- detects Git-trailer lines (`Refs:`, `Closes:`, `Fixes:`, `Jira:`, `Issue:` at the tail of a commit body after a blank line) and tags those as `source='commit_footer'` at strong confidence;
- writes one row per `(issue_key, target_id, source)` and marks exactly one PR-side row as `is_primary=1` via the deterministic priority ladder branch > title > body > commit_footer > commit_msg > dev_status_api with numeric-aware tie-break on the key.

**Idempotency:** every link write is an `ON CONFLICT DO UPDATE` on the `(issue_key, target_id, source)` PK; stale local-source rows whose `(issueKey, source)` pair no longer appears in the new extraction result are deleted scoped to the PR / commit, leaving any `source='dev_status_api'` rows untouched.

**Escape hatches:**

- `dev-metrics maintenance relink` rebuilds every link from stored `raw_json` without contacting GitHub or Jira. Idempotent; safe to run any time.
- `dev-metrics maintenance cleanup-orphan-links` removes link rows whose project prefix is no longer in `jira_projects` (run this after removing a project from the sync config). `--dry-run` previews counts.

Adding a new Jira project to sync config and running `dev-metrics sync` automatically re-extracts links for that project's keys across previously-synced PRs / commits — no manual step needed for the common case.

## Expected duration

| Scope | Approximate duration |
|---|---|
| Small: 2 repos, 3 months history | ~1 min |
| Typical: 5 repos + 3 Jira projects, 1 year history | ~10 min |
| Large: 10 repos + 5 Jira projects, 1 year history | ~30 min (within spec budget) |

Incremental re-runs are usually under 2 minutes.

## Partial failure

If a single ingestor throws (e.g. Deployments API returns 500), its watermark is NOT bumped — the next run retries automatically. Other ingestors continue in the same run. The CLI returns exit code 1 and prints a summary of errors.

## Watermark scope-key shapes

The `sync_watermarks` table is keyed by `(resource_kind, scope_key)`. Different resources use different scope-key shapes, and using the wrong shape silently fragments your watermarks. Reference table (kept in sync with `src/{github,jira}/ingest/*`):

| `resource_kind` | `scope_key` shape | Notes |
|---|---|---|
| `gh_prs` | `owner/repo` | Repo-scoped; PRs span branches. |
| `gh_review_comments` | `owner/repo` | Repo-wide listing endpoint. |
| `gh_issue_comments` | `owner/repo` | Repo-wide listing endpoint. |
| `gh_commits` | `owner/repo@branch` | Branch-scoped; default branch only today. |
| `gh_workflow_runs` | `owner/repo` | Repo-wide. |
| `gh_deployments` | `owner/repo` | Repo-wide. |
| `jira_issues` | `<project key>` (e.g. `ACME`) | Per-project JQL window. |

There is no `WatermarkScope` value object — each shape is genuinely different (commits are branch-scoped, PRs aren't), and an abstraction would just hide the variance. When adding a new ingestor, add a row above and grep `readWatermark`/`bumpWatermark` in your file to confirm consistency.

## Sprint say-do depends on Sprint changelog history

The `sprint_say_do_ratio` metric reconstructs each sprint's "committed at start" set by walking the `Sprint`-field changelog entries and finding which issues belonged to the sprint at `sprint.startDate`. This requires the **full per-issue Sprint changelog history** to be available — which it is, per the existing changelog-history retention policy described above. If you run `dev-metrics sync --prune-before <date>`, sprints whose `Sprint` changelog entries fall before `<date>` will lose their "committed at start" reconstruction; the say-do row renders `—` with a hover-explanation rather than a wrong number.
