import type { KeyboardEvent } from 'react';

interface Option<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
}

/*
 * Two+ mutually exclusive options rendered as a pill-style segmented control.
 * role="radiogroup" with role="radio" children; arrow keys cycle selection.
 * Replaces the checkbox-style toggles in the old FilterBar.
 */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: Props<T>) {
  const selectedIndex = options.findIndex((o) => o.value === value);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = options[(selectedIndex + 1) % options.length];
      if (next) onChange(next.value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev =
        options[(selectedIndex - 1 + options.length) % options.length];
      if (prev) onChange(prev.value);
    }
  }

  return (
    <div className="segmented-control" role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={opt.value === value}
          data-active={opt.value === value ? 'true' : undefined}
          className="segmented-control__option"
          onClick={() => onChange(opt.value)}
          onKeyDown={onKeyDown}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
