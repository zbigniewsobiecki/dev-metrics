import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SegmentedControl from './SegmentedControl';

const OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

describe('SegmentedControl', () => {
  it('renders one button per option', () => {
    render(
      <SegmentedControl
        ariaLabel="test"
        value="on"
        options={OPTIONS}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('radio', { name: 'On' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Off' })).toBeInTheDocument();
  });

  it('marks the selected option with aria-checked=true', () => {
    render(
      <SegmentedControl
        ariaLabel="test"
        value="off"
        options={OPTIONS}
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('radio', { name: 'On' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')).toBe('true');
  });

  it('fires onChange with the option value on click', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="test"
        value="on"
        options={OPTIONS}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Off' }));
    expect(onChange).toHaveBeenCalledWith('off');
  });

  it('container has role="radiogroup" with the supplied aria-label', () => {
    const { container } = render(
      <SegmentedControl
        ariaLabel="bots"
        value="on"
        options={OPTIONS}
        onChange={() => {}}
      />,
    );
    const group = container.querySelector('[role="radiogroup"]');
    expect(group?.getAttribute('aria-label')).toBe('bots');
  });

  it('arrow keys cycle selection', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="test"
        value="on"
        options={OPTIONS}
        onChange={onChange}
      />,
    );
    const firstRadio = screen.getByRole('radio', { name: 'On' });
    firstRadio.focus();
    fireEvent.keyDown(firstRadio, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('off');
  });
});
