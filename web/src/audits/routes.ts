/*
 * Canonical list of the app's auditable routes. Imported by each audit suite
 * (cross-theme, anti-pattern, routes audit) so adding a new route is a
 * one-place change.
 */

export const AUDITED_ROUTES: ReadonlyArray<{ path: string; label: string }> = [
  { path: '/', label: 'Overview' },
  { path: '/pr-cycle', label: 'PR Cycle' },
  { path: '/flow', label: 'Flow' },
  { path: '/review-health', label: 'Review Health' },
  { path: '/quality', label: 'Quality' },
  { path: '/outliers', label: 'Outliers' },
  { path: '/bottlenecks', label: 'Bottlenecks' },
  { path: '/hotspots', label: 'Hotspots' },
  { path: '/pipelines', label: 'Pipelines' },
  { path: '/sprints', label: 'Sprints' },
  { path: '/user-mapping', label: 'Identity' },
];
