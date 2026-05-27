import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ErrorCard from './ErrorCard';

describe('ErrorCard', () => {
  it('renders the message', () => {
    render(<ErrorCard message="DB is unreachable" />);
    expect(screen.getByText('DB is unreachable')).toBeInTheDocument();
  });

  it('renders a default title when none is supplied', () => {
    render(<ErrorCard message="x" />);
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
  });

  it('renders a custom title when supplied', () => {
    render(<ErrorCard message="x" title="Sync failed" />);
    expect(screen.getByText('Sync failed')).toBeInTheDocument();
  });

  it('renders a retry button that fires onRetry', () => {
    const onRetry = vi.fn();
    render(<ErrorCard message="x" onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('omits the retry button when onRetry is absent', () => {
    render(<ErrorCard message="x" />);
    expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
  });

  it('uses error-state class and an error icon', () => {
    const { container } = render(<ErrorCard message="x" />);
    expect(container.querySelector('.error-card')).not.toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });
});
