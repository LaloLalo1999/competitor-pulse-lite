import { Agent } from "agents";
import { createPatch } from "diff";
import { createPostHogClient } from "./posthog";
import type {
  ChangeEvent,
  ChangeEventDetail,
  Env,
  EventDiff,
  RunRoundResult,
  Stats,
  UrlListResponse,
  WatchedUrl
} from "./types";

type WatchedUrlRow = Omit<WatchedUrl, "latest_summary">;
type LatestSummaryRow = { url_id: string; summary: string | null };
type CountRow = { count: number };
type StatRow = { key: string; value: number };
type ChangeEventRow = Omit<ChangeEvent, "url" | "label"> & { url: string; label: string | null };

const OPENROUTER_MODEL = "openrouter/free";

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

  async listEvents(limit = 25): Promise<{ events: ChangeEvent[] }> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
    const rows = this.sql<ChangeEventRow>`
      SELECT
        ce.id,
        ce.url_id,
        wu.url,
        wu.label,
        ce.detected_at,
        ce.prev_hash,
        ce.new_hash,
        ce.diff_size,
        ce.r2_key_prev,
        ce.r2_key_new,
        ce.summary,
        ce.model_used
      FROM change_events ce
      JOIN watched_urls wu ON wu.id = ce.url_id
      ORDER BY ce.detected_at DESC
      LIMIT ${safeLimit}
    `;

    return { events: rows };
  }

  async getEvent(eventId: string): Promise<ChangeEventDetail | null> {
    const event = this.findEvent(eventId);
    if (!event) return null;

    return {
      ...event,
      diff_url: `/api/events/${encodeURIComponent(event.id)}/diff`,
      snapshot_url: `/api/snapshots?key=${encodeURIComponent(event.r2_key_new)}`,
      previous_snapshot_url: event.r2_key_prev
        ? `/api/snapshots?key=${encodeURIComponent(event.r2_key_prev)}`
        : null
    };
  }

  async getEventDiff(eventId: string): Promise<EventDiff | null> {
    const event = this.findEvent(eventId);
    if (!event) return null;

    const latest = await this.readSnapshot(event.r2_key_new);
    if (latest === null) return null;

    if (!event.r2_key_prev) {
      return { event, diff: "Initial snapshot captured." };
    }

    const previous = await this.readSnapshot(event.r2_key_prev);
    const diff = previous === null
      ? "Previous snapshot is no longer available."
      : createPatch(`${event.label ?? event.url}.md`, previous, latest);

    return { event, diff };
  }

  async getSnapshot(key: string): Promise<string | null> {
    return this.readSnapshot(key);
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

  async runRound(): Promise<RunRoundResult> {
    const urls = this.sql<WatchedUrlRow>`
      SELECT id, url, label, created_at, last_scraped_at, last_hash, last_changed_at, status
      FROM watched_urls
      WHERE status = 'active'
      ORDER BY created_at ASC
    `;

    const settled = await Promise.all(urls.map((url) => this.scrapeOne(url)));

    return settled.reduce<RunRoundResult>(
      (acc, result) => {
        acc.checked += 1;
        if (result.status === "changed") acc.changed += 1;
        if (result.status === "unchanged") acc.unchanged += 1;
        if (result.status === "error") acc.errors.push(result.error);
        return acc;
      },
      { checked: 0, changed: 0, unchanged: 0, errors: [] }
    );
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

  private findEvent(eventId: string): ChangeEvent | null {
    const row = this.sql<ChangeEventRow>`
      SELECT
        ce.id,
        ce.url_id,
        wu.url,
        wu.label,
        ce.detected_at,
        ce.prev_hash,
        ce.new_hash,
        ce.diff_size,
        ce.r2_key_prev,
        ce.r2_key_new,
        ce.summary,
        ce.model_used
      FROM change_events ce
      JOIN watched_urls wu ON wu.id = ce.url_id
      WHERE ce.id = ${eventId}
      LIMIT 1
    `[0];

    return row ?? null;
  }

  private async scrapeOne(
    watched: WatchedUrlRow
  ): Promise<
    | { status: "changed"; eventId: string }
    | { status: "unchanged" }
    | { status: "error"; error: { url_id: string; url: string; error: string } }
  > {
    try {
      const markdown = await this.fetchMarkdown(watched.url);
      const now = Date.now();
      const hash = await sha256(markdown);
      const key = `snapshots/${watched.id}/${now}-${hash.slice(0, 12)}.md`;

      await this.env.SNAPSHOTS.put(key, markdown, {
        httpMetadata: { contentType: "text/markdown; charset=utf-8" },
        customMetadata: { url: watched.url, hash }
      });

      this.incrementStat("total_scrapes");

      if (watched.last_hash === hash) {
        this.sql`
          UPDATE watched_urls
          SET last_scraped_at = ${now}
          WHERE id = ${watched.id}
        `;
        return { status: "unchanged" };
      }

      const previous = await this.loadPreviousSnapshot(watched.id);
      const diff = previous
        ? createPatch(`${watched.label ?? watched.url}.md`, previous.markdown, markdown)
        : "Initial snapshot captured.";

      const summary = await this.summarizeChange(watched, diff, previous === null);
      const eventId = crypto.randomUUID();

      this.sql`
        INSERT INTO change_events (
          id, url_id, detected_at, prev_hash, new_hash, diff_size,
          r2_key_prev, r2_key_new, summary, model_used
        )
        VALUES (
          ${eventId}, ${watched.id}, ${now}, ${watched.last_hash}, ${hash}, ${diff.length},
          ${previous?.key ?? null}, ${key}, ${summary}, ${OPENROUTER_MODEL}
        )
      `;

      this.sql`
        UPDATE watched_urls
        SET last_scraped_at = ${now}, last_hash = ${hash}, last_changed_at = ${now}
        WHERE id = ${watched.id}
      `;

      this.incrementStat("total_changes");
      this.incrementStat("total_llm_calls");

      if (this.env.POSTHOG_API_KEY) {
        const ph = createPostHogClient(
          this.env.POSTHOG_API_KEY,
          this.env.POSTHOG_HOST ?? "https://us.i.posthog.com"
        );
        ph.capture({
          distinctId: "server",
          event: "url changed",
          properties: {
            url_id: watched.id,
            url: watched.url,
            label: watched.label ?? null,
            diff_size: diff.length,
            is_initial: previous === null,
            has_summary: Boolean(summary),
            $process_person_profile: false,
          },
        });
        await ph.shutdown();
      }

      return { status: "changed", eventId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown_error";
      console.error(JSON.stringify({ level: "error", message: "scrape_failed", url: watched.url, error: message }));
      this.sql`UPDATE watched_urls SET status = 'error', last_scraped_at = ${Date.now()} WHERE id = ${watched.id}`;

      if (this.env.POSTHOG_API_KEY) {
        const ph = createPostHogClient(
          this.env.POSTHOG_API_KEY,
          this.env.POSTHOG_HOST ?? "https://us.i.posthog.com"
        );
        ph.capture({
          distinctId: "server",
          event: "url scrape failed",
          properties: {
            url_id: watched.id,
            url: watched.url,
            label: watched.label ?? null,
            error: message,
            $process_person_profile: false,
          },
        });
        if (error instanceof Error) {
          ph.captureException(error, "server");
        }
        await ph.shutdown();
      }

      return { status: "error", error: { url_id: watched.id, url: watched.url, error: message } };
    }
  }

  private async fetchMarkdown(url: string): Promise<string> {
    if (!this.env.BROWSER_RUN_TOKEN) {
      throw new Error("missing_browser_run_token");
    }

    const endpoint = `${this.env.BROWSER_RUN_BASE}/${this.env.CF_ACCOUNT_ID}/browser-rendering/markdown`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.env.BROWSER_RUN_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url })
    });

    const payload = (await response.json().catch(() => null)) as
      | { success?: boolean; result?: unknown; errors?: Array<{ message?: string }> }
      | null;

    if (!response.ok || !payload?.success || typeof payload.result !== "string") {
      const reason = payload?.errors?.[0]?.message ?? `browser_run_http_${response.status}`;
      throw new Error(reason);
    }

    return payload.result.trim();
  }

  private async loadPreviousSnapshot(urlId: string): Promise<{ key: string; markdown: string } | null> {
    const previous = this.sql<{ r2_key_new: string }>`
      SELECT r2_key_new
      FROM change_events
      WHERE url_id = ${urlId}
      ORDER BY detected_at DESC
      LIMIT 1
    `[0];

    if (!previous?.r2_key_new) return null;

    const markdown = await this.readSnapshot(previous.r2_key_new);
    if (markdown === null) return null;

    return { key: previous.r2_key_new, markdown };
  }

  private async readSnapshot(key: string): Promise<string | null> {
    if (!isSafeSnapshotKey(key)) return null;

    const object = await this.env.SNAPSHOTS.get(key);
    if (!object) return null;

    return object.text();
  }

  private async summarizeChange(watched: WatchedUrlRow, diff: string, isInitial: boolean): Promise<string> {
    if (!this.env.OPENROUTER_TOKEN || !this.env.CF_AIG_TOKEN) {
      return isInitial ? "Initial snapshot captured." : "Change detected. LLM summary unavailable.";
    }

    const endpoint = `https://gateway.ai.cloudflare.com/v1/${this.env.CF_ACCOUNT_ID}/${this.env.AI_GATEWAY_SLUG}/openrouter/v1/chat/completions`;
    const prompt = [
      "Summarize this competitor website change for a product team.",
      "Return Spanish, max 3 concise bullets, no markdown table.",
      `URL: ${watched.url}`,
      `Initial snapshot: ${isInitial ? "yes" : "no"}`,
      "Diff:",
      diff.slice(0, 12000)
    ].join("\n");

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.env.OPENROUTER_TOKEN}`,
        "cf-aig-authorization": `Bearer ${this.env.CF_AIG_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: OPENROUTER_MODEL,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 180
      })
    });

    const payload = (await response.json().catch(() => null)) as
      | { choices?: Array<{ message?: { content?: string | null } }>; error?: { message?: string } }
      | null;

    if (!response.ok) {
      const reason = payload?.error?.message ?? `openrouter_http_${response.status}`;
      console.warn(JSON.stringify({ level: "warn", message: "summary_failed", reason }));
      return isInitial ? "Initial snapshot captured." : "Change detected. Summary request failed.";
    }

    return payload?.choices?.[0]?.message?.content?.trim() || "Change detected.";
  }

  private incrementStat(key: string) {
    this.sql`UPDATE stats SET value = value + 1 WHERE key = ${key}`;
  }
}

function isSafeSnapshotKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 512 &&
    key.startsWith("snapshots/") &&
    !key.includes("..") &&
    !key.includes("//") &&
    !/[\u0000-\u001f\u007f]/u.test(key)
  );
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
