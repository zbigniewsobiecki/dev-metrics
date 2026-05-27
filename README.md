# dev-metrics

[![CI](https://github.com/zbigniewsobiecki/dev-metrics/actions/workflows/ci.yml/badge.svg)](https://github.com/zbigniewsobiecki/dev-metrics/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](https://nodejs.org/)

> **Local-first SDLC metrics. Pull GitHub + Jira into a single SQLite file, serve an honest dashboard and a first-class query CLI.**

A single TypeScript binary that ingests your team's data, computes DORA, flow efficiency (with per-cause gate breakdown), PR cycle, review health, sprint say-do, CI health, outliers, and bottlenecks — and **refuses to do the things engineering dashboards usually get wrong**: no individual leaderboards, no lone arithmetic means dressed as verdicts, no fake confidence intervals on tiny samples.

I built it because every commercial option either demanded I host a Kubernetes cluster, reported a single mean and pretended it was the truth, or ranked engineers against each other. None of those are tools I want pointed at a team I care about.

---

## ⚡ Quickstart

```bash
pnpm install
pnpm dev-metrics init           # interactive credential setup, writes example config
pnpm dev-metrics sync --from 2025-01-01 \
  --repos owner/repo1,owner/repo2 \
  --jira-projects ABC,XYZ
pnpm dev-metrics serve          # open http://localhost:4711
```

Credentials live in the OS keychain, not in config. Everything else is one editable YAML file ([`dev-metrics.config.example.yaml`](./dev-metrics.config.example.yaml)) — repos, Jira projects, teams, holidays, deploy strategies, flow-status classification.

---

## 🎯 What makes it different

- **Local-first.** One SQLite file. No services to deploy, no Postgres + Redis + Docker compose, no cloud bills. Your data never leaves your laptop.
- **Distributional, not central-tendency.** Every cycle-time metric ships as **P50 / P75 / P85 / P95** in skew-honest boxplots. There is no `mean` field on `Distribution` objects, and no UI component that would render one.
- **Honest small-sample reporting.** Every distributional card carries a colour-coded `n=` badge: red <30, amber 30–100, green ≥100. No bootstrap CIs — the badge captures the honesty signal at 1% of the cost.
- **SPACE-tagged everywhere.** Every metric is labelled with the SPACE dimensions it serves (Satisfaction / Performance / Activity / Communication / Efficiency). Discourages the temptation to collapse the dashboard into "the one number."
- **Prerequisite-validated.** If a metric can't be computed honestly (no Jira board configured for CFD, no deploy signal wired up, sample too small for flow efficiency), the UI surfaces a warning — not a wrong number with a confident colour.
- **Config-driven flow efficiency.** Active vs waiting time per resolved Jira issue, with a per-cause gate breakdown — code review, QA, deploy/release window, external blocker — classified through a regex config so the same binary works across any Jira workflow.
- **Refuses to support engineer leaderboards.** See [`docs/anti-patterns.md`](./docs/anti-patterns.md). Aggregation is team-level only. There is no view that ranks individual engineers, and no API route that returns per-engineer aggregates for performance metrics.

---

## 🔎 Query CLI

For terminal + automation use there's a first-class query CLI that reads SQLite directly. No URL-assembly, no `curl`, no `jq` — and `serve` does **not** need to be running.

```bash
pnpm dev-metrics list                                          # every metric (id, SPACE, one-liner)
pnpm dev-metrics get dora --from 30d --team platform           # DORA for the last month
pnpm dev-metrics get pr-cycle --from 30d --json | jq .data     # pipe-friendly JSON envelope
pnpm dev-metrics trend pr_cycle_pickup --percentile p85 --weeks 12
pnpm dev-metrics pr 12345                                      # drill-through
pnpm dev-metrics issue ACME-123                                # drill-through
pnpm dev-metrics scope --from 30d                              # what's actually in the DB
```

`dev-metrics get <metric> --help` surfaces the metric's definition, formula, prerequisites, proxy disclosure, SPACE dimensions, and a worked example. Output auto-switches between human-readable table (TTY) and JSON envelope (piped); `--json` / `--csv` / `--table` force the choice.

Exit codes are scripting-friendly: `0` ok, `1` unexpected error, `2` misuse, `3` prerequisite missing, `4` DB not initialised.

---

## 🔗 Jira ↔ GitHub stitching

Every synced PR and commit is scanned for Jira-key references in the branch ref, PR title, PR body, commit messages, and Git trailers. Matches are persisted with **per-row provenance** — each link records its source, confidence tier, and the matched context snippet. The Jira-project allowlist is the false-positive defence against tokens like `UTF-8`, `RFC-2119`, or `CVE-2023-1234`.

```bash
pnpm dev-metrics links --issue ACME-6683       # what ships this ticket?
pnpm dev-metrics links --pr 3891               # which tickets does this PR reference?
pnpm dev-metrics links --stats                 # aggregates by confidence / source / project
pnpm dev-metrics maintenance relink            # rebuild every link from raw_json, no API calls
```

Optional: set `jira.devStatusLinking: true` in config to corroborate links against Atlassian's dev-status API. Details in [`docs/configuration.md`](./docs/configuration.md).

---

## 🎨 Frontend

The dashboard is an editorial, honesty-first React + TypeScript app:

- **OKLCH design tokens**, first-class light and dark themes, `prefers-color-scheme` default with a manual toggle.
- **Chart primitive layer** over Recharts — every chart shares tooltip, legend, axis, gradient, and reveal behaviour.
- **Editorial typography**: Inter + JetBrains Mono, self-hosted via `@fontsource`; tabular numerics via `.num`.
- **Keyboard-first controls**: collapsible nav, date-range picker with presets, searchable multi-select popovers, segmented toggles.
- **Honesty as design voice**: small-N accent strip on every card, `PrereqWarning` replacing faded yellow boxes, footer declaration always present.

See [`docs/design-system.md`](./docs/design-system.md) for the full reference.

---

## 📚 Documentation

- [Architecture](./docs/architecture.md) — services, data flow, where state lives
- [Metric definitions](./docs/metrics.md) — every metric's formula, proxy, CHAOSS ID, SPACE tag
- [Configuration](./docs/configuration.md) — the YAML, deploy strategies, flow classification
- [Design system](./docs/design-system.md) — tokens, typography, charts, components, audits
- [API authentication](./docs/api-auth.md)
- [Sync semantics](./docs/sync.md) — incremental fetch, watermarks, idempotency
- [Anti-patterns this tool refuses to support](./docs/anti-patterns.md)

---

## ❓ Why not DevLake?

[Apache DevLake](https://github.com/apache/incubator-devlake) is broader (30+ connectors) and battle-tested. If you want enterprise breadth with Docker + MySQL + Grafana, use it. dev-metrics exists for the local-first, single-user, TypeScript-native, SQLite-portable case where DevLake is overkill — and where the honesty signals (n-badges, distributional reporting, refused anti-patterns) matter more than connector count.

---

## 🤝 Contributing

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm lint
```

PRs welcome. The codebase follows a spec-driven flow — see [`docs/specs/`](./docs/specs/) and [`docs/plans/`](./docs/plans/) for the conventions and to understand how a feature lands end-to-end.

## 📄 License

MIT — see [LICENSE](./LICENSE).
