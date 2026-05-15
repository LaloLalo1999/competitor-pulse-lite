# Module Brief — Module 2: Cast of Characters

## Teaching Arc

- **Metaphor:** A film crew on a single shoot. You only see the actor on screen (the React dashboard), but behind the camera there's a director (Orchestrator), a clapper-loader (Worker router), a stunt double for risky scenes (Browser Run rendering JavaScript-heavy pages), an archive room (R2), a translator (AI Gateway → OpenRouter), and an alarm clock (the cron). Each has *one* job — the magic is in how they're cast.
- **Opening hook:** "In Module 1 we watched a URL travel from your click into a Durable Object. But that's just two of the actors. There are seven characters in this production, and each was deliberately cast for a reason. If you understand the cast, you can re-cast it for *your* next project."
- **Key insight:** Each Cloudflare service in this stack solves *one specific bottleneck* that would otherwise have to be solved by a server you'd run yourself. Workers = stateless HTTP, Durable Objects = single-writer state, R2 = cheap archival without egress fees, Browser Run = a headless Chrome you don't have to manage, AI Gateway = an audit trail in front of any LLM, Cron Triggers = a clock without a daemon. Pick the right tool for the job — don't shove everything into one Worker.
- **Why should I care?:** When AI suggests "let's add Redis for state" or "let's use a queue table," knowing the cast lets you push back: "We already have a Durable Object — does this really need another piece?" Reducing pieces is the most underrated lever in serverless cost and reliability.

## Codebase context

Stack (declared in `package.json` + `wrangler.jsonc`): Cloudflare Workers + Hono router, Cloudflare Durable Objects (via Cloudflare Agents SDK), Cloudflare R2 (object storage), Cloudflare Browser Run (Quick Actions REST), Cloudflare AI Gateway → OpenRouter (free LLM models), Cron Triggers, optional PostHog for analytics. Frontend is a Vite + React SPA on Cloudflare Pages.

## Code Snippets (pre-extracted)

### Snippet A — All bindings in one place
File: `wrangler.jsonc` (entire file, lines 1-46)
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "competitor-pulse",
  "main": "src/index.ts",
  "compatibility_date": "2026-05-01",
  "compatibility_flags": ["nodejs_compat"],

  "durable_objects": {
    "bindings": [
      { "name": "Orchestrator", "class_name": "OrchestratorAgent" }
    ]
  },

  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["OrchestratorAgent"] }
  ],

  "r2_buckets": [
    { "binding": "SNAPSHOTS", "bucket_name": "competitor-pulse-snapshots" }
  ],

  "ai": { "binding": "AI" },

  "vars": {
    "CF_ACCOUNT_ID": "48f381bf59212dbd98d2b424ba4b9a04",
    "AI_GATEWAY_SLUG": "competitor-pulse",
    "BROWSER_RUN_BASE": "https://api.cloudflare.com/client/v4/accounts"
  },

  "triggers": {
    "crons": ["*/30 * * * *"]
  },

  "observability": { "enabled": true }
}
```

### Snippet B — Worker entry: the router lives here, nowhere else
File: `src/index.ts` (lines 12-19, 49-51, 230-256)
```ts
const app = new Hono<{ Bindings: Env }>();

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://competitor-pulse.pages.dev"
]);

app.get("/", (c) => c.json({ name: "CompetitorPulse Lite", status: "ok" }));
app.get("/health", (c) => c.json({ status: "ok", ts: Date.now() }));

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env) {
    const orchestrator = await getOrchestrator(env);
    const roundResult = await orchestrator.runRound();
    /* …PostHog event… */
  }
};
```

### Snippet C — The Durable Object class is the *only* stateful actor
File: `src/orchestrator.ts` (lines 23-67)
```ts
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
}
```

### Snippet D — Writing a snapshot to R2
File: `src/orchestrator.ts` (lines 255-260)
```ts
const key = `snapshots/${watched.id}/${now}-${hash.slice(0, 12)}.md`;
await this.env.SNAPSHOTS.put(key, markdown, {
  httpMetadata: { contentType: "text/markdown; charset=utf-8" },
  customMetadata: { url: watched.url, hash }
});
```

## Interactive Elements

- [x] **Architecture diagram (or "pattern cards" if simpler)** — seven cards arranged in a wheel around the user, each showing: actor name, one-line job, why it was picked (vs alternative). Suggested grid:

  | Actor | One-line job | Picked over |
  |---|---|---|
  | React Dashboard (Pages) | Show the dashboard | Anything self-hosted |
  | Worker (Hono router) | Route HTTP, validate, auth | Express + a VPS |
  | Orchestrator (Durable Object) | Single source of truth + scheduler | Postgres + Redis + cron daemon |
  | R2 bucket | Store every markdown snapshot forever | S3 (paid egress) |
  | Browser Run (Quick Actions) | Render JS-heavy pages → markdown | Self-hosted Playwright |
  | AI Gateway → OpenRouter | Audit / cache / retry LLM calls | Calling OpenRouter directly |
  | Cron Triggers | "Run every 30 min" | A separate scheduler process |

- [x] **Code↔English translation** — required. Translate Snippet A (`wrangler.jsonc`) line-by-line as "here's what the platform is asked to provide: one DO class, one R2 bucket, one cron schedule, three plain-text vars." Then translate Snippet C: "the Durable Object's first job on startup is to create its own SQLite tables — it doesn't ask a separate database server, because the SQLite *is* the Durable Object."

- [x] **Drag-and-drop quiz** — items: `"Render a JavaScript-heavy page"`, `"Store a 200 KB markdown snapshot for $0.015/GB"`, `"Generate a 3-bullet summary of a diff"`, `"Run a function every 30 minutes"`, `"Hold the single source of truth for watched URLs"`, `"Match the request origin against an allowlist"`. Targets: `Browser Run`, `R2`, `AI Gateway → OpenRouter`, `Cron Trigger`, `Orchestrator DO`, `Worker (Hono)`.

- [x] **Group chat animation** — actors: `Cron`, `Worker`, `Orchestrator`. Short conversation showing that **the Worker handles HTTP and the Orchestrator does state + scheduling**, while **Cron pokes the Worker, not the DO directly**. Messages:
  - Cron → Worker: "⏰ It's been 30 min. Wake up."
  - Worker → Orchestrator: "Cron says hi. Run a round."
  - Orchestrator → Worker: "On it. I'll fan-out the scrapes myself."
  - Worker → Cron: "👍 done in 4s."

- [x] **Callout box** — *Aha!* explainer: "A Durable Object is not just 'a class with state.' It's a *single-writer guarantee*. The platform makes sure only one copy of the Orchestrator runs in the whole world at any moment — that's why we don't need locks, transactions, or a separate database. The SQLite *is* the database, and only one writer ever touches it."

## Reference Files to Read

- `references/content-philosophy.md` — full read
- `references/gotchas.md` — full read
- `references/interactive-elements.md` — sections: **Drag-and-drop quizzes**, **Group Chat Animation**, **Pattern Cards** (if present, otherwise **Architecture diagrams**), **Callout Boxes**, **Code↔English Translation Blocks**, **Glossary Tooltips**
- `references/design-system.md` — **Color tokens**, **Spacing system** (for the seven-card layout)

## Connections

- **Previous module:** Module 1 — *The Click Heard Around the Edge*. We traced a single user click. Now we widen the lens to see *all* the services in the production.
- **Next module:** Module 3 — *Two Conversations*. Sets up that there are actually two flows: the user-driven request flow (Module 1) and the cron-driven scrape round we haven't seen yet.
- **Tone/style notes:** Same actor naming as Module 1. When introducing Cloudflare service names, glossary-tooltip them once and don't re-explain. Module length: 4-5 screens.
