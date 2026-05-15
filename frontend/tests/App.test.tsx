import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';

const makeFetch = () => vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith('/health')) return Response.json({ status: 'ok', ts: 1778800000000 });
  if (url.endsWith('/api/urls') && init?.method !== 'POST') {
    return Response.json({
      urls: [{ id: 'u1', url: 'https://vercel.com/pricing', label: 'Vercel pricing', status: 'active', last_scraped_at: 1778800000000, latest_summary: 'Plan copy updated.' }],
      stats: { total_urls: 1, total_scrapes: 7, total_changes: 3, total_llm_calls: 3 },
    });
  }
  if (url.endsWith('/api/changes?limit=30')) {
    return Response.json({ events: [{ id: 'e1', url_id: 'u1', url: 'https://vercel.com/pricing', label: 'Vercel pricing', detected_at: 1778800000000, diff_size: 120, summary: 'Plan Pro changed.', model_used: 'openrouter/free', r2_key_prev: 'snapshots/u1/old.md', r2_key_new: 'snapshots/u1/new.md' }] });
  }
  if (url.endsWith('/api/run-round')) return Response.json({ checked: 1, changed: 1, unchanged: 0, errors: [] });
  if (url.endsWith('/api/urls') && init?.method === 'POST') return Response.json({ id: 'u2', scraped_immediately: false }, { status: 201 });
  throw new Error(`unexpected request ${url}`);
});

describe('Dashboard app', () => {
  it('renders live stats, event detail, token controls, add URL, and Run Now flow', async () => {
    const fetchMock = makeFetch();
    const store = new Map<string, string>();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => store.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => store.set(key, value)),
      removeItem: vi.fn((key: string) => store.delete(key)),
      clear: vi.fn(() => store.clear()),
    });

    render(<App />);

    fireEvent.change(screen.getByLabelText(/Backend URL/i), { target: { value: 'https://api.example.dev' } });
    fireEvent.change(screen.getByLabelText(/Demo token/i), { target: { value: 'demo-token' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect/i }));

    expect(await screen.findByText('CompetitorPulse Lite')).toBeInTheDocument();
    expect((await screen.findAllByText('Vercel pricing')).length).toBeGreaterThan(0);
    expect(screen.getByText('snapshots/u1/new.md')).toBeInTheDocument();
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText(/New monitored URL/i), { target: { value: 'https://stripe.com/pricing' } });
    fireEvent.change(screen.getByLabelText(/Label/i), { target: { value: 'Stripe pricing' } });
    fireEvent.click(screen.getByRole('button', { name: /Add URL/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/api/urls'), expect.objectContaining({ method: 'POST' })));

    fireEvent.click(screen.getByRole('button', { name: /Run now/i }));
    expect((await screen.findAllByText(/Manual run complete/i)).length).toBeGreaterThan(0);
  });
});
