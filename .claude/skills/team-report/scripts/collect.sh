#!/usr/bin/env bash
# team-report / collect.sh
#
# Fans out the dev-metrics CLI queries needed for a team performance report.
# Runs ~24 CLI invocations in parallel against the local SQLite DB (no `serve`
# required) and captures each JSON response to a workspace directory under
# /tmp/.
#
# Usage:
#   bash collect.sh <TEAM> <FROM> [TO]
#
# Arguments:
#   TEAM  — team id as configured in dev-metrics.config.yaml
#   FROM  — window start, either ISO8601 (`2026-03-01`) or relative (`30d`,
#           `2w`, `3m`).
#   TO    — window end, optional; defaults to now (the CLI's own default).
#
# Outputs:
#   Writes to $workspace. Prints one line on stdout:
#       workspace=/tmp/dev-metrics-report-<team>-<iso>
#   Skill downstream reads every file in that directory.
#
# Design notes:
#   - One JSON file per metric group under the workspace root.
#   - Trend JSONs under workspace/trends/.
#   - Any CLI failure writes to $workspace/errors.log but does NOT abort — a
#     single broken metric shouldn't torpedo the whole report.
#   - Parallelism via backgrounding + `wait`. Keeps the script small + portable;
#     no xargs -P subshell quoting gymnastics.

set -uo pipefail

TEAM="${1:?usage: collect.sh <TEAM> <FROM> [TO]}"
FROM="${2:?usage: collect.sh <TEAM> <FROM> [TO]}"
TO="${3:-}"

# Resolve the project root from this script's location so the script works
# whether invoked from repo root, from the skill dir, or via absolute path.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"

TIMESTAMP="$(date -u +"%Y-%m-%dT%H-%M-%SZ")"
WORKSPACE="/tmp/dev-metrics-report-${TEAM}-${TIMESTAMP}"
mkdir -p "$WORKSPACE/trends"
ERRORS="$WORKSPACE/errors.log"
: > "$ERRORS"

# Base flags shared by every scoped query. --json forces the JSON envelope
# regardless of TTY; --team + --from + optional --to scope the compute.
base_flags=(--team "$TEAM" --from "$FROM" --json)
if [ -n "$TO" ]; then
  base_flags+=(--to "$TO")
fi

# Helper: run a single CLI invocation in the background, capture stdout on
# success, append stderr to errors.log on failure. First positional is the
# output file (relative to workspace); the rest are forwarded to `dev-metrics`.
run() {
  local out_rel="$1"; shift
  local out_abs="$WORKSPACE/$out_rel"
  {
    if ! (cd "$REPO_ROOT" && pnpm --silent dev-metrics "$@" > "$out_abs" 2>>"$ERRORS"); then
      echo "--- FAILED: dev-metrics $* (-> $out_rel) ---" >> "$ERRORS"
    fi
  } &
}

# ─── scope first so downstream steps can sanity-check the DB ────────────
run scope.json scope "${base_flags[@]}"

# ─── metric groups (one CLI call per route, matches the CLI's dispatch) ─
run dora.json              get dora              "${base_flags[@]}"
run pr-cycle.json          get pr-cycle          "${base_flags[@]}"
run flow.json              get flow              "${base_flags[@]}"
run review-health.json     get review-health     "${base_flags[@]}"
run quality.json           get quality           "${base_flags[@]}"
run outliers.json          get outliers          "${base_flags[@]}"
run bottlenecks.json       get bottlenecks       "${base_flags[@]}"
run hotspots.json          get hotspots          "${base_flags[@]}"
run pipelines.json         get pipelines         "${base_flags[@]}"
run sprints.json           get sprints           "${base_flags[@]}"
run review-iterations.json get review-iterations "${base_flags[@]}"
run force-push.json        get force-push        "${base_flags[@]}"
run cycle-time-by-type.json get cycle-time-by-type "${base_flags[@]}"

# ─── 12-week trends for metrics that support it ──────────────────────────
trend_args=(--weeks 12 --json --team "$TEAM" --from "$FROM")
if [ -n "$TO" ]; then
  trend_args+=(--to "$TO")
fi

run trends/pr_cycle_pickup_p85.json  trend pr_cycle_pickup  --percentile p85 "${trend_args[@]}"
run trends/pr_cycle_review_p85.json  trend pr_cycle_review  --percentile p85 "${trend_args[@]}"
run trends/pr_cycle_merge_p85.json   trend pr_cycle_merge   --percentile p85 "${trend_args[@]}"
run trends/pr_cycle_coding_p85.json  trend pr_cycle_coding  --percentile p85 "${trend_args[@]}"
run trends/dora_lt_p85.json          trend dora_lt          --percentile p85 "${trend_args[@]}"
run trends/dora_mttr_p85.json        trend dora_mttr        --percentile p85 "${trend_args[@]}"
run trends/flow_throughput.json      trend flow_throughput                  "${trend_args[@]}"
run trends/ci_pass_rate.json         trend ci_pass_rate                     "${trend_args[@]}"
run trends/pr_review_iterations_p85.json trend pr_review_iterations --percentile p85 "${trend_args[@]}"

# ─── boards for the CFD / time-in-status prereq context ──────────────────
run boards.json boards --json

# Wait for all backgrounded CLI calls to finish. Each runs in parallel, bounded
# only by the OS; in practice pnpm + tsx startup is the dominant cost so this
# finishes in ~20–40s for a typical local SQLite DB.
wait

# Record the resolved scope + an invocation receipt so the report is
# reproducible by inspection.
cat > "$WORKSPACE/invocation.json" <<EOF
{
  "team":      "$TEAM",
  "from":      "$FROM",
  "to":        "${TO:-(default: now)}",
  "timestamp": "$TIMESTAMP",
  "repo_root": "$REPO_ROOT"
}
EOF

echo "workspace=$WORKSPACE"
if [ -s "$ERRORS" ]; then
  echo "errors_present=true" >&2
else
  echo "errors_present=false" >&2
fi
