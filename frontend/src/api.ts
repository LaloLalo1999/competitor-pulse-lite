export type ApiConfig = {
  baseUrl: string;
  token: string;
};

export type Health = {
  status: string;
  ts?: number;
};

export type Stats = {
  total_urls: number;
  total_scrapes: number;
  total_changes: number;
  total_llm_calls?: number;
};

export type WatchedUrl = {
  id: string;
  url: string;
  label?: string | null;
  created_at?: number;
  last_scraped_at?: number | null;
  last_hash?: string | null;
  last_changed_at?: number | null;
  status?: string;
  latest_summary?: string | null;
};

export type ChangeEvent = {
  id: string;
  url_id: string;
  url: string;
  label?: string | null;
  detected_at: number;
  prev_hash?: string | null;
  new_hash?: string | null;
  diff_size?: number | null;
  r2_key_prev?: string | null;
  r2_key_new?: string | null;
  summary?: string | null;
  model_used?: string | null;
};

export type RunRoundResult = {
  checked: number;
  changed: number;
  unchanged: number;
  errors: Array<{ url_id?: string; url?: string; error: string }>;
};

export type DashboardData = {
  health: Health;
  urls: WatchedUrl[];
  events: ChangeEvent[];
  stats: Stats;
};

export type AddUrlInput = {
  url: string;
  label?: string;
};

const defaultStats: Stats = {
  total_urls: 0,
  total_scrapes: 0,
  total_changes: 0,
  total_llm_calls: 0,
};

export function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, '');
}

export async function fetchDashboardData(config: ApiConfig): Promise<DashboardData> {
  const [health, urlResponse, eventResponse] = await Promise.all([
    request<Health>(config, '/health'),
    request<{ urls?: WatchedUrl[]; stats?: Stats }>(config, '/api/urls'),
    request<{ events?: ChangeEvent[] }>(config, '/api/changes?limit=30'),
  ]);

  return {
    health,
    urls: urlResponse.urls ?? [],
    stats: { ...defaultStats, ...(urlResponse.stats ?? {}) },
    events: eventResponse.events ?? [],
  };
}

export async function addWatchedUrl(config: ApiConfig, input: AddUrlInput) {
  return request<{ id: string; url?: string; scraped_immediately?: boolean }>(config, '/api/urls', {
    method: 'POST',
    body: JSON.stringify({ url: input.url.trim(), label: input.label?.trim() || undefined }),
  });
}

export async function runRound(config: ApiConfig): Promise<RunRoundResult> {
  return request<RunRoundResult>(config, '/api/run-round', { method: 'POST' });
}

export async function fetchEventDiff(config: ApiConfig, event: ChangeEvent): Promise<string> {
  return requestText(config, `/api/changes/${encodeURIComponent(event.id)}/diff`);
}

async function request<T>(config: ApiConfig, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${normalizeBaseUrl(config.baseUrl)}${path}`, {
    ...init,
    headers: {
      'X-Auth-Token': config.token,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string; reason?: string; message?: string } | null;
    throw new Error(payload?.error ?? payload?.reason ?? payload?.message ?? `HTTP ${response.status}`);
  }

  return response.json() as Promise<T>;
}

async function requestText(config: ApiConfig, path: string): Promise<string> {
  const response = await fetch(`${normalizeBaseUrl(config.baseUrl)}${path}`, {
    headers: { 'X-Auth-Token': config.token },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.text();
}
