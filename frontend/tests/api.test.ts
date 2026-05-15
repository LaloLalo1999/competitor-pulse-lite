import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addWatchedUrl, fetchDashboardData, runRound } from '../src/api';

const jsonResponse = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });

describe('CompetitorPulse API client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('loads urls, events, and health using the token header', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(init?.headers).toMatchObject({ 'X-Auth-Token': 'demo-token' });
      if (url.endsWith('/health')) return jsonResponse({ status: 'ok', ts: 1778800000000 });
      if (url.endsWith('/api/urls')) return jsonResponse({ urls: [{ id: 'u1', url: 'https://vercel.com/pricing', label: 'Vercel', status: 'active' }], stats: { total_urls: 1, total_scrapes: 4, total_changes: 2, total_llm_calls: 2 } });
      if (url.endsWith('/api/changes?limit=30')) return jsonResponse({ events: [{ id: 'e1', url_id: 'u1', url: 'https://vercel.com/pricing', label: 'Vercel', detected_at: 1778800000000, diff_size: 24, summary: 'Pricing copy changed.', model_used: 'openrouter/free', r2_key_new: 'snapshots/u1/latest.md' }] });
      throw new Error(`unexpected URL ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await fetchDashboardData({ baseUrl: 'https://api.example.dev/', token: 'demo-token' });

    expect(data.health.status).toBe('ok');
    expect(data.urls).toHaveLength(1);
    expect(data.events[0].summary).toContain('Pricing');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('posts new watched URLs with JSON body and surfaces duplicate errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('POST');
      expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json', 'X-Auth-Token': 'token' });
      expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://stripe.com/pricing', label: 'Stripe' });
      return jsonResponse({ error: 'URL already registered', id: 'u-existing' }, { status: 409 });
    }));

    await expect(addWatchedUrl({ baseUrl: 'https://api.example.dev', token: 'token' }, { url: 'https://stripe.com/pricing', label: 'Stripe' }))
      .rejects.toThrow('URL already registered');
  });

  it('runs manual rounds and returns checked/changed counters', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ checked: 3, changed: 1, unchanged: 2, errors: [] })));

    const result = await runRound({ baseUrl: 'https://api.example.dev', token: 'token' });

    expect(result).toEqual({ checked: 3, changed: 1, unchanged: 2, errors: [] });
  });
});
