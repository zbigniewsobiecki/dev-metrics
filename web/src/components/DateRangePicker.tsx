import { useEffect, useRef, useState } from 'react';

interface Props {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
}

/*
 * Date-range control with 7 / 30 / 90-day presets + a custom mode.
 * Hand-rolled dropdown — we need simple click-to-toggle semantics and
 * a menuitem list; Radix DropdownMenu's event model fights jsdom's
 * pointer simulation. Native button + absolute-positioned menu is plenty.
 */

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function rangeDaysAgo(days: number): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - days);
  return { from: isoDay(from), to: isoDay(to) };
}

export default function DateRangePicker({ from, to, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  function applyPreset(days: number) {
    onChange(rangeDaysAgo(days));
    setCustomOpen(false);
    setOpen(false);
  }

  return (
    <div ref={ref} className="date-range-picker">
      <button
        type="button"
        className="date-range-picker__trigger"
        aria-label="Date range"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="date-range-picker__label">
          {from} → {to}
        </span>
      </button>
      {open && (
        <div className="date-range-picker__menu" role="menu">
          <button
            type="button"
            role="menuitem"
            className="date-range-picker__item"
            onClick={() => applyPreset(7)}
          >
            Last 7 days
          </button>
          <button
            type="button"
            role="menuitem"
            className="date-range-picker__item"
            onClick={() => applyPreset(30)}
          >
            Last 30 days
          </button>
          <button
            type="button"
            role="menuitem"
            className="date-range-picker__item"
            onClick={() => applyPreset(90)}
          >
            Last 90 days
          </button>
          <div className="date-range-picker__separator" />
          <button
            type="button"
            role="menuitem"
            className="date-range-picker__item"
            onClick={() => setCustomOpen(true)}
          >
            Custom
          </button>
          {customOpen && (
            <div className="date-range-picker__custom">
              <label>
                <span>From</span>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => onChange({ from: e.target.value, to })}
                />
              </label>
              <label>
                <span>To</span>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => onChange({ from, to: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
