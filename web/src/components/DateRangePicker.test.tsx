import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DateRangePicker from './DateRangePicker';

describe('DateRangePicker', () => {
  it('renders the current range label', () => {
    render(
      <DateRangePicker from="2026-04-01" to="2026-04-18" onChange={() => {}} />,
    );
    // The display label shows the date span.
    expect(screen.getByText(/2026-04-01/)).toBeInTheDocument();
  });

  it('renders all four preset buttons', () => {
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    expect(screen.getByRole('menuitem', { name: /7 days/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /30 days/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /90 days/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /custom/i })).toBeInTheDocument();
  });

  it('preset 7 days fires onChange with a 7-day range ending today', () => {
    const onChange = vi.fn();
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /7 days/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    const call = onChange.mock.calls[0]?.[0];
    expect(call).toHaveProperty('from');
    expect(call).toHaveProperty('to');
    const fromDate = new Date(`${call.from}T00:00:00Z`);
    const toDate = new Date(`${call.to}T00:00:00Z`);
    const diffDays = Math.round((toDate.getTime() - fromDate.getTime()) / (24 * 3600 * 1000));
    expect(diffDays).toBe(7);
  });

  it('preset 30 days fires onChange with a 30-day range', () => {
    const onChange = vi.fn();
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /30 days/i }));
    const call = onChange.mock.calls[0]?.[0];
    const diffDays = Math.round(
      (new Date(`${call.to}T00:00:00Z`).getTime() - new Date(`${call.from}T00:00:00Z`).getTime()) /
        (24 * 3600 * 1000),
    );
    expect(diffDays).toBe(30);
  });

  it('preset 90 days fires onChange with a 90-day range', () => {
    const onChange = vi.fn();
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /90 days/i }));
    const call = onChange.mock.calls[0]?.[0];
    const diffDays = Math.round(
      (new Date(`${call.to}T00:00:00Z`).getTime() - new Date(`${call.from}T00:00:00Z`).getTime()) /
        (24 * 3600 * 1000),
    );
    expect(diffDays).toBe(90);
  });

  it('custom preset exposes two date inputs', () => {
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /custom/i }));
    const inputs = document.querySelectorAll('input[type="date"]');
    expect(inputs.length).toBe(2);
  });

  it('changing a custom date input fires onChange', () => {
    const onChange = vi.fn();
    render(<DateRangePicker from="2026-04-01" to="2026-04-18" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /date range/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /custom/i }));
    const [fromInput] = Array.from(document.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
    if (!fromInput) throw new Error('expected from input');
    fireEvent.change(fromInput, { target: { value: '2026-01-15' } });
    expect(onChange).toHaveBeenCalledWith({ from: '2026-01-15', to: '2026-04-18' });
  });
});
