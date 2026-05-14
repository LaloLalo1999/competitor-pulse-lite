import type { OrchestratorAgent } from "./orchestrator";

export type UrlStatus = "active" | "paused" | "error";

export type Env = Cloudflare.Env & {
  Orchestrator: DurableObjectNamespace<OrchestratorAgent>;
  BROWSER_RUN_TOKEN?: string;
  OPENROUTER_TOKEN?: string;
  CF_AIG_TOKEN?: string;
  DEMO_TOKEN?: string;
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
