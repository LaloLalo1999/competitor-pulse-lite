import type { OrchestratorAgent } from "./orchestrator";

export type UrlStatus = "active" | "paused" | "error";

export type Env = Cloudflare.Env & {
  Orchestrator: DurableObjectNamespace<OrchestratorAgent>;
  BROWSER_RUN_TOKEN?: string;
  OPENROUTER_TOKEN?: string;
  CF_AIG_TOKEN?: string;
  DEMO_TOKEN?: string;
  POSTHOG_API_KEY?: string;
  POSTHOG_HOST?: string;
};

export type WatchedUrl = {
  id: string;
  url: string;
  label: string | null;
  created_at: number;
  last_scraped_at: number | null;
  last_hash: string | null;
  last_changed_at: number | null;
  status: UrlStatus;
  latest_summary: string | null;
};

export type Stats = {
  total_urls: number;
  total_scrapes: number;
  total_changes: number;
  total_llm_calls: number;
};

export type UrlListResponse = {
  urls: WatchedUrl[];
  stats: Stats;
};

export type ChangeEvent = {
  id: string;
  url_id: string;
  url: string;
  label: string | null;
  detected_at: number;
  prev_hash: string | null;
  new_hash: string;
  diff_size: number | null;
  r2_key_prev: string | null;
  r2_key_new: string;
  summary: string | null;
  model_used: string | null;
};

export type ChangeEventDetail = ChangeEvent & {
  diff_url: string;
  snapshot_url: string;
  previous_snapshot_url: string | null;
};

export type EventDiff = {
  event: ChangeEvent;
  diff: string;
};

export type RunRoundResult = {
  checked: number;
  changed: number;
  unchanged: number;
  errors: Array<{ url_id: string; url: string; error: string }>;
};
