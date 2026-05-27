import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Outliers from './Outliers.js';

const apiFetchMock = vi.fn();
vi.mock('../api/client', () => ({
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
}));
afterEach(() => apiFetchMock.mockReset());

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const sampleResp = {
  data: {
    prSize: [],
    prAge: [],
    ticketCycle: [],
    ticketHops: [
      { id: 'I1', key: 'ACME-123', project: 'ACME', metric: 12 },
      { id: 'I2', key: 'ACME-456', project: 'ACME', metric: 15 },
    ],
  },
};

describe('Outliers page — status-hop fifth category', () => {
  it('renders the ticketHops rows with drill-through links', async () => {
    apiFetchMock.mockResolvedValue(sampleResp);
    wrap(<Outliers />);
    // Default tab is prSize; click ticketHops tab.
    await waitFor(() => {
      expect(screen.getByText(/Ticket hops \(2\)/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText(/Ticket hops/));
    await waitFor(() => {
      expect(screen.getByText('ACME-123')).toBeInTheDocument();
      expect(screen.getByText('ACME-456')).toBeInTheDocument();
    });
    // Each key links to /issues/<key>.
    const links = document.querySelectorAll('a[href^="/issues/"]');
    expect(links.length).toBeGreaterThanOrEqual(2);
  });

  it('renders transition count in the hops column', async () => {
    apiFetchMock.mockResolvedValue(sampleResp);
    wrap(<Outliers />);
    await waitFor(() => expect(screen.getByText(/Ticket hops/)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Ticket hops/));
    await waitFor(() => {
      expect(screen.getByText('12')).toBeInTheDocument();
      expect(screen.getByText('15')).toBeInTheDocument();
    });
  });
});
