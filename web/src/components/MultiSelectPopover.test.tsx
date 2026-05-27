import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MultiSelectPopover from './MultiSelectPopover';

afterEach(() => {
  document.body.innerHTML = '';
});

function renderComponent(overrides: Partial<React.ComponentProps<typeof MultiSelectPopover>> = {}) {
  return render(
    <MultiSelectPopover
      label="Repos"
      options={['org/alpha', 'org/beta', 'org/gamma']}
      value={[]}
      onChange={overrides.onChange ?? (() => {})}
      {...overrides}
    />,
  );
}

describe('MultiSelectPopover', () => {
  it('renders trigger button with label', () => {
    renderComponent();
    expect(screen.getByRole('button', { name: /Repos/ })).toBeInTheDocument();
  });

  it('trigger label includes the selection count when any selection exists', () => {
    renderComponent({ value: ['org/alpha'] });
    expect(screen.getByRole('button', { name: /Repos.*1/ })).toBeInTheDocument();
  });

  it('trigger label reads "All" when value is empty', () => {
    renderComponent({ value: [] });
    expect(screen.getByRole('button', { name: /All/i })).toBeInTheDocument();
  });

  it('opens a popover on click exposing all options', () => {
    renderComponent();
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    expect(screen.getByText('org/alpha')).toBeInTheDocument();
    expect(screen.getByText('org/beta')).toBeInTheDocument();
    expect(screen.getByText('org/gamma')).toBeInTheDocument();
  });

  it('filters options by search input', () => {
    renderComponent();
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    const search = screen.getByPlaceholderText(/search/i);
    fireEvent.change(search, { target: { value: 'beta' } });
    expect(screen.queryByText('org/alpha')).toBeNull();
    expect(screen.getByText('org/beta')).toBeInTheDocument();
  });

  it('toggling an option fires onChange with the new selection', () => {
    const onChange = vi.fn();
    renderComponent({ onChange });
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    fireEvent.click(screen.getByText('org/alpha'));
    expect(onChange).toHaveBeenCalledWith(['org/alpha']);
  });

  it('deselecting an option fires onChange with the updated selection', () => {
    const onChange = vi.fn();
    renderComponent({ value: ['org/alpha', 'org/beta'], onChange });
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    fireEvent.click(screen.getByText('org/alpha'));
    expect(onChange).toHaveBeenCalledWith(['org/beta']);
  });

  it('Clear button resets selection to empty', () => {
    const onChange = vi.fn();
    renderComponent({ value: ['org/alpha'], onChange });
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    fireEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('Select all selects every visible option', () => {
    const onChange = vi.fn();
    renderComponent({ onChange });
    fireEvent.click(screen.getByRole('button', { name: /Repos/ }));
    fireEvent.click(screen.getByRole('button', { name: /select all/i }));
    expect(onChange).toHaveBeenCalledWith(['org/alpha', 'org/beta', 'org/gamma']);
  });
});
