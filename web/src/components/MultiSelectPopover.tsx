import { useEffect, useRef, useState } from 'react';

interface Props {
  label: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  isLoading?: boolean;
}

/*
 * Searchable multi-select popover. Hand-rolled (not Radix) so jsdom can
 * exercise it cleanly in tests. Click the trigger to toggle; click an
 * option to add/remove; "Select all" / "Clear" act on the visible filtered
 * set. Escape or outside-click closes.
 */
export default function MultiSelectPopover({
  label,
  options,
  value,
  onChange,
  placeholder = 'Search…',
  isLoading,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const triggerLabel = value.length === 0 ? 'All' : String(value.length);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const visible = options.filter((o) => o.toLowerCase().includes(search.toLowerCase()));
  const valueSet = new Set(value);

  function toggle(opt: string) {
    const next = valueSet.has(opt)
      ? value.filter((v) => v !== opt)
      : [...value, opt];
    onChange(next);
  }

  function selectAll() {
    // Union of current value + visible options; preserve order of options.
    const union = Array.from(new Set([...value, ...visible]));
    onChange(union);
  }

  function clear() {
    onChange([]);
  }

  return (
    <div ref={ref} className="multi-select-popover">
      <button
        type="button"
        className="multi-select-popover__trigger"
        aria-label={`${label} · ${triggerLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="multi-select-popover__trigger-label">{label}</span>
        <span className="multi-select-popover__trigger-count">{triggerLabel}</span>
      </button>
      {open && (
        <div className="multi-select-popover__content" role="listbox" aria-multiselectable>
          <input
            type="text"
            className="multi-select-popover__search"
            placeholder={placeholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
          />
          <div className="multi-select-popover__list">
            {isLoading && <div className="multi-select-popover__loading">Loading…</div>}
            {!isLoading && visible.length === 0 && (
              <div className="multi-select-popover__empty">No matches</div>
            )}
            {visible.map((opt) => {
              const selected = valueSet.has(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="multi-select-popover__option"
                  onClick={() => toggle(opt)}
                >
                  <span
                    className="multi-select-popover__checkbox"
                    data-checked={selected ? 'true' : undefined}
                    aria-hidden
                  />
                  <span className="multi-select-popover__option-label">{opt}</span>
                </button>
              );
            })}
          </div>
          <div className="multi-select-popover__footer">
            <button
              type="button"
              className="multi-select-popover__action"
              onClick={selectAll}
            >
              Select all
            </button>
            <button
              type="button"
              className="multi-select-popover__action"
              onClick={clear}
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
