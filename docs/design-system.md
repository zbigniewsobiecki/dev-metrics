# Design system

Visual-language reference for the dev-metrics web UI. Every frontend change should compose with the tokens and conventions in this document — consistency is load-bearing for the editorial, honesty-first aesthetic the product aims for.

Spec context: [`docs/specs/003-frontend-visual-excellence.md`](specs/003-frontend-visual-excellence.md).

---

## Overview

The UI is **editorial**, not dense. Generous whitespace, disciplined typography, restrained colour, subtle motion. The visual peer set is [DX](https://getdx.com), [Linear](https://linear.app), and [Vercel](https://vercel.com/geist) — products where the typography and the spacing carry as much voice as the data does. The explicit anti-reference is Grafana: gauge-heavy, timeseries-spammy, zero stance on percentile honesty or prerequisite visibility. We are deliberately the opposite shape.

**Honesty is load-bearing.** The sample-size badge (red / amber / green), the prerequisite-warning card, the SPACE-dimension chips, and the "No engineer leaderboards. No lone means." footer line are design-voice elements. Their visual weight is the visual representation of the anti-pattern stance. See [anti-patterns.md](anti-patterns.md).

---

## Tokens

Tokens live in `web/src/styles/tokens.css`. All colour tokens are expressed in [OKLCH](https://oklch.net/) — perceptually uniform, so lightness and chroma stay balanced when flipping between light and dark themes, and the six-entry chart palette reads consistently across the hue wheel.

**Naming convention:** `--color-{role}[-{variant}]`. No hex values anywhere in component CSS; every colour goes through a token.

| Token | Role |
|---|---|
| `--color-surface` | Page background |
| `--color-surface-raised` | Cards, chart wrappers, filter bar |
| `--color-surface-sunken` | Inputs, formula blocks, tags |
| `--color-text` | Primary body text |
| `--color-text-muted` | Secondary labels, axis ticks |
| `--color-text-subtle` | Tertiary placeholder text |
| `--color-brand` | Primary accent (CTAs, links, big numbers) |
| `--color-brand-subtle` | Soft brand background (chips, highlights) |
| `--color-good` | Success / positive status |
| `--color-warn` | Warning / caution status |
| `--color-warn-surface` | Warning background |
| `--color-bad` | Error / bad status |
| `--color-bad-surface` | Error background |
| `--color-border` | Default 1px borders |
| `--color-border-strong` | Emphasised borders, hover |
| `--color-focus` | Focus-visible ring |
| `--color-overlay` | Modal / popover scrim |
| `--chart-1` through `--chart-6` | Chart palette — spaced evenly across the hue wheel |

Light and dark values are tuned independently for WCAG AA body-text contrast against their respective surfaces. The chart palette has different lightness / chroma values in dark theme so series read cleanly on a dark background.

---

## Typography

Two families only: **Inter** (sans) for UI, **JetBrains Mono** (mono) for numbers, SHAs, metric IDs, formulas. Both self-hosted via `@fontsource/*` packages with `font-display: swap`. Hierarchy is created by weight and size, never by introducing a third family.

**Size scale (5 steps + hero):**

| Token | Size | Typical use |
|---|---|---|
| `--font-size-xs` | 11px | Tags, axis ticks, metric meta |
| `--font-size-sm` | 12px | Captions, definitions |
| `--font-size-md` | 13px | Body default |
| `--font-size-lg` | 16px | Brand wordmark, section headers |
| `--font-size-xl` | 20px | Page titles |
| `--font-size-hero` | 36px | Big-number metric displays |

**Weights:** `--font-weight-regular` (400), `--font-weight-medium` (500), `--font-weight-bold` (700).

**Line heights:** `--line-height-tight` (1.2) for headings, `--line-height-normal` (1.4) for body, `--line-height-relaxed` (1.6) for long prose in definitions.

**Numerics:** every rendered number uses tabular figures so vertical columns of numbers align. Apply the `.num` utility class (or the `.mono` class for mixed code / figure strings) — it sets `font-family: var(--font-mono)` and `font-variant-numeric: tabular-nums`.

---

## Theme

Themes switch via a `data-theme` attribute on `<html>`. The CSS cascade:

1. `:root` — light defaults.
2. `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` — dark defaults for users who haven't explicitly chosen a theme.
3. `[data-theme="dark"]` — explicit dark choice (user-toggled or bootstrap-resolved).
4. `[data-theme="light"]` — explicit light choice (user-toggled away from a dark default).

**FOUC prevention.** `web/src/theme/bootstrap.ts::initTheme()` is called synchronously from `main.tsx` before React mounts. It reads `localStorage.getItem('dev-metrics-theme')`, resolves `'system'` against `matchMedia('(prefers-color-scheme: dark)')`, and stamps `<html data-theme="…">` so the first paint is already theme-correct.

**React state.** `ThemeProvider` (in `web/src/theme/ThemeProvider.tsx`) owns runtime state. `useTheme()` returns `{ theme, resolved, setTheme }` where `theme` is the user's choice (`'system' | 'light' | 'dark'`) and `resolved` is the current palette (`'light' | 'dark'`). When `theme === 'system'`, the provider listens to the media query and re-resolves on OS changes.

**User toggle.** `ThemeToggle` cycles `system → light → dark → system`. Persists to localStorage under `dev-metrics-theme`. Accessible label reflects the current state and announces the next state.

---

## Motion

Motion is subtle by default. Four duration steps (`--motion-duration-instant/fast/normal/slow` = 0/100/150/250ms) and two easing curves (`--motion-ease-out`, `--motion-ease-in-out`). Typical usage:

- Hover colour transitions — `fast` (100ms)
- Default UI transitions — `normal` (150ms)
- Chart reveal, layout — `slow` (250ms)
- State flips — `instant`

**Reduced motion.** A global `@media (prefers-reduced-motion: reduce)` rule in `web/src/styles/motion.css` forces all `transition-duration` and `animation-duration` to `0ms`. Essential state changes still happen — just instantly.

**What NOT to animate.** Numbers never animate (no odometer counters). Charts reveal once on mount with a single fade-in — no per-bar stagger, no entrance animation on filter change.

---

## Focus

`:focus-visible` is the only focus indicator. It renders a 2px outline in `--color-focus` with a 2px offset, rounded corners. Pointer clicks do not trigger it (modern browsers suppress `:focus-visible` for pointer focus); keyboard navigation does.

Every interactive element is keyboard-reachable. Tab order is logical top-to-bottom, left-to-right: brand → theme toggle → nav → filters → main content → footer.

---

## Charts

Every chart in the app composes from a small wrapper layer over Recharts in `web/src/charts/`. The wrapper layer is hand-rolled; we do not depend on `shadcn/ui` as an npm package but we do follow the same pattern (CSS variable tokens, thin container primitives, `accessibilityLayer`-ready composition).

**Primitives:**

- `Chart` — thin `ResponsiveContainer` wrapper that applies the one-shot fade-in reveal to its wrapper `<div>`. Default height 240; override with `height` prop.
- `ChartTooltip` — custom Recharts `content` renderer. Renders label + rows (`swatch · name · value · optional percentile tag`) + optional `n = N` footer. Formats values via the adaptive-unit formatter in `util/formatDuration`. Returns null when inactive or payload is empty.
- `ChartLegend` — styled legend payload renderer with token-driven swatches.
- `ChartXAxis` / `ChartYAxis` / `ChartGrid` — token-driven axis + gridline defaults. Ticks use `--font-mono` + `--font-size-xs` + `--color-text-muted`; gridlines use `--color-border` with dashed `3 3` stroke and 0.4 opacity.
- `ChartGradient` — emits `<defs><linearGradient>` bound to a palette token. Consume via `fill="url(#${id})"` on `<Area>` / `<Bar>`.
- `chartPalette.ts` — JS-side bridge for Recharts props that need a resolved string (fills, strokes). Exposes `readChartColor(name)` and `chartColorByIndex(i)` with wrap-around over the six-entry palette. Caches per-theme.
- `useChartReveal()` — hook returning `{ style }` for the fade-in. 200-250ms fade-in once on mount. `prefers-reduced-motion` disables it.

**Conventions:**

- Every chart uses `var(--chart-N)` tokens through `chartColorByIndex(i)` — never hard-code a hex.
- Area and bar charts use a subtle gradient fill (`ChartGradient`). Line charts use a 2px stroke at full token value.
- Every `<Tooltip content={<ChartTooltip />} />` configured with `unit` + optional `showN`/`n`.
- Composition always sits inside `<Chart>` so the reveal is consistent.

---

## Components

Shared component palette in `web/src/components/`. Every component consumes design tokens; no raw hex.

**Metric surfaces:**

- `MetricCard` — the unit of the dashboard grid. Header carries title + optional `TrendSparkline` + badge row (`SpaceBadge`, CHAOSS tag, proxy tag, `NBadge`). Body holds the primary visualisation. Footer shows definition and optional formula. `meta.prereq.ok === false` replaces the body with `<PrereqWarning>`. `meta.sampleN` adds a `data-severity` attribute to the card root; the CSS accent strip keys off it so small-N is visually inescapable at the chrome level.
- `NBadge` — sample-size pill. Red (n<30), amber (30-100), green (≥100). Exposes `data-severity` for the MetricCard accent strip. Hover-help references `docs/anti-patterns.md#honest-small-sample-reporting`.
- `SpaceBadge` — SPACE dimension letters (S/P/A/C/E) grouped in a single chip; each letter has a `data-dimension` attribute and hover-revealed name + one-sentence definition.
- `Boxplot` — skew-honest min/P50/P75/P85/P95/max with emphasised median + P85 ticks. Token-driven stroke and fill; tick labels in `--font-mono`; adaptive-unit formatting per tick.
- `TrendSparkline` — 12-week inline sparkline.

**State surfaces:**

- `PrereqWarning` — first-class "Not computable" card. Icon + strong headline + optional source chip + reason + optional docs link. Replaces the former inline yellow div wherever a prerequisite fails.
- `EmptyState` — actionable empty state with shared card chrome. Icon + headline + reason + optional docs link + optional CTA. `docsHref` renders with `rel="noreferrer noopener"`.
- `ErrorCard` — on-brand error surface. Error icon + title (default "Something went wrong") + message + optional `onRetry` callback → retry button.
- `Skeleton` family — `SkeletonLine`, `SkeletonBlock`, `SkeletonCard`, `SkeletonChart`, `SkeletonTable`. Dimensions match the final layout they stand in for, so no layout shift occurs when real data replaces them. Shimmer keyframe uses `--color-surface-sunken` → `--color-border` → `--color-surface-sunken`; reduced-motion disables the shimmer via the global rule.

**Design voice:**

- `Footer` — the anti-leaderboard declaration ("No engineer leaderboards. No lone means.") in `--font-mono`, muted colour, subtle top border. First-class design element, not afterthought. Links to `docs/anti-patterns.md` via `title` attribute.
- `icons/` — hand-rolled inline SVG icons. `currentColor` on stroke/fill so callsites control the hue via tokens. Set: `InfoIcon`, `WarningIcon`, `ErrorIcon`, `DocsIcon`, `ExternalLinkIcon`, `RefreshIcon`, `BrandMark`.

**Conventions:**

- Every failed prerequisite renders `<PrereqWarning>` — never re-implement inline.
- Every empty surface renders `<EmptyState>` — never bare text.
- Every query error renders `<ErrorCard>` with `onRetry={refetch}` when `useQuery` exposes it.
- Every loading state renders a shape-matching `Skeleton*` — never a bare `"Loading…"` string.

---

## Controls

The chrome around the content: sidebar navigation, FilterBar composition, scope chip row. Hand-rolled primitives (no Radix dep) with `role="menu"` / `role="listbox"` / `role="radiogroup"` semantics and full keyboard support. This matches the spec's narrow-Radix intent in practice without the jsdom/Radix test friction we hit during implementation.

**Navigation:**

- `Sidebar` (`web/src/components/Sidebar.tsx`) — collapsible vertical nav with icon + label per route. Active route marked via `aria-current="page"`; collapsed state persists in `localStorage.dev-metrics-sidebar-collapsed`. Scales to 11+ routes without the horizontal wrap the old top bar suffered at laptop widths. Collapses to icons-only on narrow viewports via CSS media query (below 720px) and via the manual toggle.

**FilterBar composition (`FilterBar.tsx`):**

- `DateRangePicker` — preset-driven (7 / 30 / 90 days) plus Custom mode with `<input type="date">` fields. Hand-rolled dropdown (button + absolute-positioned menu with `role="menu"` + `role="menuitem"` children). Click-outside and Escape close the menu. Preset helpers live in `state/filters.ts` (`last7Days`, `last30Days`, `last90Days`).
- `MultiSelectPopover` — searchable multi-select popover. `role="listbox"` with `aria-multiselectable`; per-option buttons with `role="option"` + `aria-selected`. Built-in `Select all` and `Clear` actions. Options supplied as a plain string array; used for both repos and Jira projects with the same API. Trigger label shows selection count or "All".
- `SegmentedControl<T>` — generic two-or-more-option mutually-exclusive selector. `role="radiogroup"` with `role="radio"` buttons; arrow keys cycle selection. Replaces checkbox-style toggles for `includeBots` and `businessHours`.

**Scope summary:**

- `ScopeChipRow` (`ScopeChipRow.tsx`) — replaces the former one-line `ScopeSummaryHeader` sentence. Seven compact chips: window, PRs, issues, workflow runs, repos, Jira projects, optional team. Each chip carries a `data-chip` attribute for DOM introspection. Loading state uses `SkeletonLine` chips (no layout shift); error state uses `ErrorCard` with a retry that re-invokes the underlying `/api/scope-summary` query.

**URL-durable filter state:**

- `state/filters.ts` owns filter state in the URL query string via `useSearchParams` (react-router). Every `update()` call writes through to the URL, which means reload preserves scope and any URL is a shareable view. `filtersToQuery()` maps filter state to the API query-string shape (appends `T00:00:00Z` / `T23:59:59Z` to the `from`/`to` day strings so the API gets full ISO timestamps).

**Backend support:**

- `/api/scope/options` — read-only UI-plumbing enumeration endpoint. Returns `{ data: { repos: string[], jiraProjects: string[] } }` sourced from `DISTINCT` queries over `gh_repositories.full_name` and `jira_projects.key`. Ignores the filter scope (always returns the full ingested set). Same shape/role as the existing `/api/boards` endpoint.

**Conventions:**

- Filter changes always route through `useFilters()` `update()`. Never write directly to react-router search params from components — keeps the URL round-trip logic centralised.
- Multi-select popovers accept an empty array (`value={[]}`) to mean "no selection = all" and write `undefined` back to filters (absence of the URL param) so reload doesn't serialize an empty list.
- Every popover component handles Escape and outside-click close. Test helpers don't need a user-event library; native `fireEvent.click` is sufficient.

---

## Integration

Every page now composes from the primitive, component, and control layers above. This section covers the conventions for wiring a new page (or updating an existing one) without breaking the design language, and the audit suites that run in CI to catch regressions.

**Page-wiring conventions:**

- Loading states **must** render shape-matching `Skeleton*` primitives — `SkeletonCard` inside a `.metric-grid`, `SkeletonChart` for charts, `SkeletonTable` for tables, `SkeletonLine` for small inline headers. Never render a bare `"Loading…"` string; the `antiPattern.audit` regex-scans for it.
- Error states **must** render `<ErrorCard>` with `onRetry={() => refetch()}` so the user can recover without a hard reload. Never render `<div className="error">`.
- Empty states (zero data after a successful query) **must** render `<EmptyState>` with a headline, reason, and `docsHref`. Never render a silent page.
- Failed-prerequisite states inside a chart wrapper **must** render `<PrereqWarning>` with the failure reason; `MetricCard` handles this automatically when `meta.prereq.ok === false`.
- Charts wire through `<Chart>` (wrapper), `<ChartXAxis>` / `<ChartYAxis>` / `<ChartGrid>` (axes), `<Tooltip content={<ChartTooltip unit="…" />} />`, `<Legend content={<ChartLegend />} />`, and `<ChartGradient id="…" tokenName="chart-N" />` for area fills. Chart palette colours come from `useChartPalette()` or `chartColorByIndex(i)` — never a hard-coded hex array.
- Numeric columns in tables use the `.num` utility; identifiers (SHAs, metric IDs, formulas) use the `.mono` utility or `<code>`.

**Audit suites (`web/src/audits/`):**

- `styles.audit.test.ts` — scans every CSS file under `web/src` (except `tokens.css`) for raw hex colour literals. Fails CI on any new hex. Tokens are the single source of truth for colour.
- `antiPattern.audit.test.ts` — source scan for banned patterns: bare `"Loading…"` in pages, `className="error"` in pages, leaderboard markers (`data-role="leaderboard"`, `rank:N`), and a `Boxplot` that accidentally grew a `.mean` field. The anti-pattern stance lives in CI, not just in `docs/anti-patterns.md`.
- `routes.audit.test.tsx` — every route from `audits/routes.ts` mounts without console errors and produces a Sidebar landmark. Tripwire for broken routing or import regressions.
- `crossTheme.audit.test.tsx` — every route renders under both `[data-theme="light"]` and `[data-theme="dark"]`. 22 test cases (11 routes × 2 themes).
- `a11y.audit.test.tsx` — hand-rolled structural a11y smoke. Every interactive element on every route has an accessible name (aria-label, title, or visible text); every route exposes a Primary navigation landmark. **Note:** we deliberately do NOT install `axe-core` as a dev dep (plan 4 divergence); the hand-rolled audit plus the global focus-visible ring and reduced-motion rule cover the spec's WCAG AA intent for CI. Full WCAG AA is verified manually with DevTools + screen reader on the production preview build.
- `perf.audit.test.tsx` — render-time tripwire with a 2000ms per-route ceiling. Catches catastrophic regressions (infinite loops, unbounded re-renders). The real FCP ≤ 1s budget is verified manually against `vite preview` with Lighthouse.

**Adding a new page:**

1. Create `web/src/pages/NewPage.tsx`. Wire `isLoading` → skeleton, `error || !data` → `<ErrorCard onRetry={() => refetch()} />`, empty data → `<EmptyState>`.
2. Add the route to `App.tsx` AND to `audits/routes.ts` so the audit suites pick it up automatically.
3. Add a Sidebar nav entry in `components/Sidebar.tsx` with an icon.
4. Add a fixture response to `audits/fixtures.ts` for every new endpoint the page calls.
5. Run `pnpm --filter @dev-metrics/web test` — audit suites should pass without changes.
