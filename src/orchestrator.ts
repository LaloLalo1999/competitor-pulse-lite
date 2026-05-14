import { Agent } from "agents";
import type { Env, Stats, UrlListResponse, WatchedUrl } from "./types";

type WatchedUrlRow = Omit<WatchedUrl, "latest_summary">;
type LatestSummaryRow = { url_id: string; summary: string | null };
type CountRow = { count: number };
type StatRow = { key: string; value: number };

export class OrchestratorAgent extends Agent<Env> {
  async onStart() {
    this.sql`
      CREATE TABLE IF NOT EXISTS watched_urls (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL UNIQUE,
        label TEXT,
        created_at INTEGER NOT NULL,
        last_scraped_at INTEGER,
        last_hash TEXT,
        last_changed_at INTEGER,
        status TEXT DEFAULT 'active'
      )
    `;

    this.sql`CREATE INDEX IF NOT EXISTS idx_watched_status ON watched_urls(status)`;

    this.sql`
      CREATE TABLE IF NOT EXISTS change_events (
        id TEXT PRIMARY KEY,
        url_id TEXT NOT NULL,
        detected_at INTEGER NOT NULL,
        prev_hash TEXT,
        new_hash TEXT NOT NULL,
        diff_size INTEGER,
        r2_key_prev TEXT,
        r2_key_new TEXT NOT NULL,
        summary TEXT,
        model_used TEXT,
        FOREIGN KEY (url_id) REFERENCES watched_urls(id)
      )
    `;

    this.sql`CREATE INDEX IF NOT EXISTS idx_change_url_time ON change_events(url_id, detected_at DESC)`;

    this.sql`
      CREATE TABLE IF NOT EXISTS stats (
        key TEXT PRIMARY KEY,
        value INTEGER NOT NULL
      )
    `;

    for (const key of ["total_scrapes", "total_changes", "total_llm_calls"]) {
      this.sql`INSERT OR IGNORE INTO stats (key, value) VALUES (${key}, 0)`;
    }
  }

  async listUrls(): Promise<UrlListResponse> {
    const rows = this.sql<WatchedUrlRow>`
      SELECT id, url, label, created_at, last_scraped_at, last_hash, last_changed_at, status
      FROM watched_urls
      ORDER BY created_at DESC
    `;

    const latestSummaries = this.sql<LatestSummaryRow>`
      SELECT ce.url_id, ce.summary
      FROM change_events ce
      INNER JOIN (
        SELECT url_id, MAX(detected_at) AS detected_at
        FROM change_events
        GROUP BY url_id
      ) latest
      ON latest.url_id = ce.url_id AND latest.detected_at = ce.detected_at
    `;

    const summaryByUrl = new Map(latestSummaries.map((row) => [row.url_id, row.summary]));
    const urls = rows.map((row) => ({
      ...row,
      latest_summary: summaryByUrl.get(row.id) ?? null
    }));

    return {
      urls,
      stats: this.getStats(urls.length)
    };
  }

  async addUrl(
    input: { url: string; label?: string | null }
  ): Promise<
    | { ok: true; id: string; url: string; scraped_immediately: false }
    | { ok: false; error: "duplicate"; existingId: string }
  > {
    const existing = this.sql<{ id: string }>`SELECT id FROM watched_urls WHERE url = ${input.url} LIMIT 1`;
    if (existing[0]) {
      return { ok: false, error: "duplicate", existingId: existing[0].id };
    }

    const id = crypto.randomUUID();
    const now = Date.now();
    const label = input.label?.trim() || null;

    this.sql`
      INSERT INTO watched_urls (id, url, label, created_at, status)
      VALUES (${id}, ${input.url}, ${label}, ${now}, 'active')
    `;

    return { ok: true, id, url: input.url, scraped_immediately: false };
  }

  private getStats(totalUrls: number): Stats {
    const rows = this.sql<StatRow>`SELECT key, value FROM stats`;
    const stats = new Map(rows.map((row) => [row.key, row.value]));
    const changes = this.sql<CountRow>`SELECT COUNT(*) AS count FROM change_events`[0]?.count ?? 0;

    return {
      total_urls: totalUrls,
      total_scrapes: stats.get("total_scrapes") ?? 0,
      total_changes: stats.get("total_changes") ?? changes,
      total_llm_calls: stats.get("total_llm_calls") ?? 0
    };
  }
}
