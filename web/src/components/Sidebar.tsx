import { type ReactNode, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BrandMark } from './icons';

/*
 * Sidebar navigation. Replaces the horizontal nav-bar that wrapped on
 * laptop widths. Collapsible (state persists in localStorage). Active route
 * marked with aria-current="page" via NavLink's className callback.
 *
 * Icons are hand-rolled small SVGs — no icon dep; currentColor so the token
 * palette drives the hue.
 */

const STORAGE_KEY = 'dev-metrics-sidebar-collapsed';

interface Route {
  to: string;
  label: string;
  icon: ReactNode;
}

function ChartIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3 3v18h18" />
      <path d="M7 14l4-4 4 4 5-5" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
function FlowIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 7h10M4 12h16M4 17h7" />
    </svg>
  );
}
function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 2l8 3v7c0 5-3.5 9-8 10-4.5-1-8-5-8-10V5z" />
    </svg>
  );
}
function AlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}
function BlockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}
function FireIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M12 2c2 4-1 6 0 8 1 2 4-1 4 4a4 4 0 1 1-8 0c0-2 1-3 2-4 2-2 0-4 2-8z" />
    </svg>
  );
}
function CogIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1c0 .6.3 1.2 1 1.5a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}
function BoxesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M2 7l10-5 10 5-10 5-10-5z" />
      <path d="M2 17l10 5 10-5M2 12l10 5 10-5" />
    </svg>
  );
}
function UsersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
    </svg>
  );
}

const ROUTES: Route[] = [
  { to: '/', label: 'Overview', icon: <ChartIcon /> },
  { to: '/pr-cycle', label: 'PR Cycle', icon: <ClockIcon /> },
  { to: '/flow', label: 'Flow', icon: <FlowIcon /> },
  { to: '/review-health', label: 'Review Health', icon: <EyeIcon /> },
  { to: '/quality', label: 'Quality', icon: <ShieldIcon /> },
  { to: '/outliers', label: 'Outliers', icon: <AlertIcon /> },
  { to: '/bottlenecks', label: 'Bottlenecks', icon: <BlockIcon /> },
  { to: '/hotspots', label: 'Hotspots', icon: <FireIcon /> },
  { to: '/pipelines', label: 'Pipelines', icon: <CogIcon /> },
  { to: '/sprints', label: 'Sprints', icon: <BoxesIcon /> },
  { to: '/user-mapping', label: 'Identity', icon: <UsersIcon /> },
];

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState<boolean>(() => readCollapsed());
  const location = useLocation();

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? 'true' : 'false');
    } catch {
      /* ignore */
    }
  }, [collapsed]);

  return (
    <aside className="sidebar" data-collapsed={collapsed ? 'true' : undefined}>
      <div className="sidebar__brand">
        <BrandMark size={18} />
        <span className="sidebar__brand-label">dev-metrics</span>
      </div>
      <nav className="sidebar__nav" aria-label="Primary">
        <ul className="sidebar__list">
          {ROUTES.map((r) => (
            <li key={r.to} className="sidebar__item">
              <NavLink
                to={{ pathname: r.to, search: location.search }}
                end={r.to === '/'}
                className={({ isActive }) =>
                  `sidebar__link${isActive ? ' sidebar__link--active' : ''}`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="sidebar__link-icon" aria-hidden>
                      {r.icon}
                    </span>
                    <span className="sidebar__link-label">{r.label}</span>
                    {isActive && (
                      <span
                        className="sidebar__link-indicator"
                        aria-hidden
                        data-active="true"
                      />
                    )}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <button
        type="button"
        className="sidebar__collapse"
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        onClick={() => setCollapsed((c) => !c)}
      >
        {collapsed ? '›' : '‹'}
      </button>
    </aside>
  );
}
