# Configuration

All configuration lives in `dev-metrics.config.yaml` at the project root. Copy `dev-metrics.config.example.yaml` as your starting point.

Credentials are stored separately in the OS keychain via `dev-metrics init` — never committed.

## Schema

### `github`

```yaml
github:
  repos:
    - owner/repo1
    - owner/repo2
```

- `repos` — list of `owner/repo` strings. Required when `--source github` is used.

### `jira`

```yaml
jira:
  baseUrl: https://your-domain.atlassian.net
  projects:
    - ABC
    - XYZ
  devStatusLinking: false  # spec 005/3 — opt-in Atlassian dev-status corroborator
```

- `baseUrl` — Atlassian Cloud base URL (no trailing slash).
- `projects` — list of project keys.
- `devStatusLinking` — when `true`, after the standard Jira sync completes, query Atlassian's internal `/rest/dev-status/latest/issue/detail` endpoint for each synced issue in the window. Any branch whose `lastCommit.id` matches a local `gh_commits.sha`, or any PR whose URL maps to a local `gh_pull_requests`, gets a corroborating link row with `source='dev_status_api'` and `confidence='strong'`. Local-extraction rows (branch/title/body/commit_msg/commit_footer) are never touched — dev-status rows co-exist. Cost: two API calls per issue in the window (one for `dataType=branch`, one for `dataType=pullrequest`). Default: `false`. **Note:** on tenants where the Atlassian GitHub app doesn't emit PR events (common for mirrored repos), the `pullRequests` array comes back empty — the feature is silent, not an error. On tenants where the app is not installed at all, the endpoint returns 404 per issue; again silent.

### `teams`

```yaml
teams:
  - name: platform
    timezone: Europe/Warsaw
    workingDays: [1, 2, 3, 4, 5]    # 0=Sun, 6=Sat
    workingHours: [9, 17]
    holidays: ["2026-12-25"]
    members:
      - githubLogin: alice
        jiraAccountId: 5b10ac8d82e05b22cc7d4ef5
        email: alice@example.com
    githubTeams:
      - owner/platform-team
    jiraGroups:
      - platform-engineers
```

- `name` — team identifier. Used as a filter in the UI.
- `timezone` — IANA name. Defaults to `Etc/UTC`.
- `workingDays` — array of ISO weekday numbers (0=Sun, 1=Mon, …, 6=Sat).
- `workingHours` — `[startHour, endHour]` in 24h format.
- `holidays` — array of `YYYY-MM-DD` strings, treated as non-working days.
- `members` — manual roster. Each entry can have any subset of `{githubLogin, jiraAccountId, email}`. Members listed here always count as team members regardless of GitHub Teams / Jira groups membership.
- `githubTeams` — list of `org/team-slug`. Expanded during sync.
- `jiraGroups` — list of Jira group names. Expanded during sync.

### `deploy`

Deploy-signal strategy per repository. Cascading fallbacks apply if no data matches: `deployments-api` → `default-branch-merges` → `release-tags`.

```yaml
deploy:
  - repo: owner/repo1
    strategy: deployments-api
  - repo: owner/repo2
    strategy: release-tags
    releaseTagPattern: "^v[0-9]+\\.[0-9]+\\.[0-9]+$"
```

- `strategy`:
  - `deployments-api` — use GitHub Deployments API with `deployment_status.state=success`.
  - `default-branch-merges` — every merge to the repo's default branch is a deploy.
  - `release-tags` — matches tags via `releaseTagPattern` (regex).

### `filters`

```yaml
filters:
  excludeBots: true
  botPatterns:
    - "^dependabot(\\[bot\\])?$"
    - "^renovate(\\[bot\\])?$"
```

- `excludeBots` — default `true`. When true, PRs/commits from bot accounts are excluded from human aggregations by default. UI has a toggle to include.
- `botPatterns` — extra regex patterns to treat as bots in addition to accounts where `user.type = "Bot"`.

### `flow.columnRoles`

Classifies Jira statuses into roles that drive the `flow_efficiency` metric (see [metrics.md — Flow Efficiency](metrics.md#flow-efficiency-flow_efficiency)). Without any entries, classification falls back to Jira's coarse `statusCategory`, yielding a crude-but-non-null scalar plus a `reason` hint telling you to configure.

```yaml
flow:
  columnRoles:
    - match: { namePattern: "(?i)(code review|in review|cr$)" }
      role: gate
      gateKind: code-review
      rationale: "Waiting for a human code reviewer"
    - match: { namePattern: "(?i)(qa|testing|verification)" }
      role: gate
      gateKind: qa
    - match: { namePattern: "(?i)(on.?hold|blocked|waiting on (client|vendor|partner))" }
      role: gate
      gateKind: external-blocker
```

- `match.name` — exact status name match (takes precedence over `namePattern` when both specified).
- `match.namePattern` — regex, supports `(?flags)` inline (e.g. `(?i)` for case-insensitive).
- `match.board` — optional board name to scope the rule; rule only fires when the caller's `boardName` matches.
- `role` — one of `active-work | gate | backlog | terminal`. Required.
- `gateKind` — **only valid on `role: gate` entries** (`.refine`-enforced). One of:

  | `gateKind` | Typical meaning | Example status names |
  |---|---|---|
  | `code-review` | Waiting for a reviewer | `Code Review`, `In Review`, `CR` |
  | `qa` | Waiting for QA to test or finish testing | `QA`, `In Test`, `QA Staging`, `Verification` |
  | `deploy` | Ready to ship, waiting on release window or deploy automation | `Ready to release`, `Awaiting deploy`, `Accepted` |
  | `external-blocker` | Waiting on a 3rd party — store review, client sign-off, vendor API, legal | `ON-HOLD`, `Blocked`, `Waiting on client` |
  | `other` | Gate that doesn't fit the four causes above (default when `gateKind` is omitted on a `gate` entry) | `Awaiting release notes` |

- `rationale` — free-text note explaining why the rule exists. Useful as in-repo documentation when classifications are non-obvious. Has no effect on computation.

**Rule ordering.** First-match-wins. Put more specific rules (exact `name` matches, narrower regexes) first; generic regexes last.

**Fallback.** Statuses matching no rule fall back to the `statusCategory` heuristic: `done → terminal`, `new → backlog`, `indeterminate → active-work`, null → `unknown`. When a status with non-zero dwell matches no rule and has no `statusCategory` (both would be `unknown`), the metric surfaces the status name in `unclassifiedStatuses` with a hint in `reason` — never silently defaulted.

**Project-specific configs.** `dev-metrics.config.yaml` is gitignored; put your customer-specific status names there. The committed `dev-metrics.config.example.yaml` ships only generic regex patterns that match common Jira workflow conventions.

## Environment variable expansion

Any string leaf may contain `${VAR}` placeholders that are expanded from `process.env` at config-load time:

```yaml
jira:
  baseUrl: ${JIRA_URL}
```

Unset variables produce a readable error.
