# Module Brief — Module 1: The Click Heard Around the Edge

## Teaching Arc

- **Metaphor:** A border crossing at a small country with a tiny post office inside. The traveler (URL) hands their passport (Auth token) to the guard, fills out customs paperwork (Zod validation), gets checked against the "no-go list" (SSRF filter), and is finally welcomed into the country and registered with the single post office (the singleton Durable Object). One traveler, one tiny stamp, one entry in the ledger.
- **Opening hook:** "Imagine you paste `https://vercel.com/pricing` into CompetitorPulse Lite and click **Add URL**. The button briefly says 'Adding…' and a new row pops up in the dashboard. That took less than a second. In that second, your URL traveled from your browser, across the globe to one of Cloudflare's 300+ datacenters, got frisked by four different security checks, and was finally tucked into a tiny SQLite file that lives inside something called a *Durable Object*. Let's slow that down."
- **Key insight:** A modern serverless app is not "one server somewhere." It's a chain of tiny, single-purpose functions running at the edge — each does one job and hands off to the next. The browser doesn't talk to "a backend"; it talks to a router, which talks to a stateful agent, which talks to storage. Understanding this chain is the difference between "it doesn't work" and "the auth check is rejecting my token because the header name is wrong."
- **Why should I care?:** When you ask AI to "add an endpoint," knowing where each check happens (validation? CORS? auth? business logic?) lets you tell it precisely *where* the new logic goes. It also lets you debug: when something fails, you can ask "which station rejected me?" instead of staring at a generic 500.

## Codebase context (so you can write accurately)

**What CompetitorPulse Lite does:** Watches competitor websites (pricing pages, changelogs, careers pages) for changes. Every 30 minutes a cron triggers a scrape of every registered URL. Markdown is fetched via Cloudflare Browser Run (a hosted headless browser), hashed with SHA-256, compared to the last hash, and if anything changed: a snapshot is stored in R2, a diff is generated, and an LLM (via Cloudflare AI Gateway → OpenRouter) writes a 3-bullet Spanish summary. The React dashboard polls every 30s and shows everything.

**This module focuses on the simplest user action:** POST /api/urls. Trace it end-to-end.

## Code Snippets (pre-extracted)

### Snippet A — User clicks "Add URL" in the React app
File: `frontend/src/App.tsx` (lines 99-115)
```tsx
async function handleAddUrl(event: React.FormEvent) {
  event.preventDefault();
  if (!newUrl.trim()) return;
  setLoading(true);
  setError(null);
  try {
    await addWatchedUrl(config, { url: newUrl, label: newLabel });
    setNewUrl('');
    setNewLabel('');
    await loadDashboard('URL added. It will be checked on the next run.');
  } catch (err) {
    setError(err instanceof Error ? err.message : 'Could not add URL');
    setStatusMessage('Add URL failed. Validate HTTPS URL and duplicate status.');
  } finally {
    setLoading(false);
  }
}
```

### Snippet B — Frontend POST helper (sends the auth token in a header)
File: `frontend/src/api.ts` (lines 90-95, 105-121)
```ts
export async function addWatchedUrl(config: ApiConfig, input: AddUrlInput) {
  return request<{ id: string; url?: string; scraped_immediately?: boolean }>(config, '/api/urls', {
    method: 'POST',
    body: JSON.stringify({ url: input.url.trim(), label: input.label?.trim() || undefined }),
  });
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
```

### Snippet C — Worker accepts the request and validates with Zod
File: `src/index.ts` (lines 22-30, 81-96)
```ts
const AddUrlSchema = z.object({
  url: z.string().url().max(2048),
  label: z
    .string()
    .trim()
    .max(80)
    .regex(/^[\w\s\-.,&()]+$/u)
    .optional()
});

app.post("/api/urls", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = AddUrlSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "invalid_body", issues: parsed.error.flatten().fieldErrors }, 400);
  }
  const urlCheck = isAllowedUrl(parsed.data.url);
  if (!urlCheck.ok) {
    return c.json({ error: "URL not allowed", reason: urlCheck.reason }, 400);
  }
  const orchestrator = await getOrchestrator(c.env);
  const result = await orchestrator.addUrl(parsed.data);
```

### Snippet D — Singleton Durable Object lookup
File: `src/index.ts` (lines 226-228)
```ts
function getOrchestrator(env: Env) {
  return getAgentByName<Env, OrchestratorAgent>(env.Orchestrator, "global");
}
```

### Snippet E — The actual INSERT (inside the Durable Object)
File: `src/orchestrator.ts` (lines 162-183)
```ts
async addUrl(input: { url: string; label?: string | null }): Promise<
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
```

## Interactive Elements

- [x] **Data flow animation** — required (this is the "trace one click" animation). Actors in order: `Browser` → `Cloudflare Edge (CORS)` → `Worker Router (auth)` → `Zod Validator` → `SSRF Filter` → `Orchestrator DO` → `SQLite`. Steps:
  1. Browser sends POST /api/urls with `X-Auth-Token`
  2. CORS middleware checks Origin against allowlist (set in `ALLOWED_ORIGINS`)
  3. `requireAuth` middleware constant-time-compares the token
  4. `AddUrlSchema.safeParse` validates body shape
  5. `isAllowedUrl` rejects non-HTTPS / private IPs / metadata hosts
  6. `getAgentByName(env.Orchestrator, "global")` finds the singleton DO
  7. DO checks for existing URL (uniqueness), generates `crypto.randomUUID()`, inserts into SQLite
  8. Response goes back: `{ id, url, scraped_immediately: false }` (201)
- [x] **Code↔English translation** — required. Translate Snippet C (the route handler with Zod + SSRF + DO call) and Snippet E (the SQL insert with parameter binding). Highlight: `safeParse` (validates without throwing), backtick `sql` tag (parameter-bound, injection-proof), and `crypto.randomUUID()` (random 128-bit ID).
- [x] **Group chat animation** — actors: `You (browser)`, `Worker`, `Orchestrator (DO)`. Messages (iMessage style):
  - You → Worker: "Hey, add `https://vercel.com/pricing`. Token: x7f3…"
  - Worker → You: "Token checks out ✓. Validating body…"
  - Worker → Orchestrator: "New URL for the watchlist. Got room?"
  - Orchestrator → Worker: "Never seen it. Logged it as `b8c2…`. Ready."
  - Worker → You: "Added. ID `b8c2…`. Next scrape: cron in <30 min."
- [x] **Quiz** — 2 multiple-choice questions:
  1. *"You add a new URL but get back `{ error: 'URL not allowed', reason: 'https_required' }`. Which station rejected it?"* — Options: (a) CORS, (b) Auth middleware, (c) **SSRF filter** (correct — `isAllowedUrl` enforces HTTPS), (d) The Durable Object. Explanation: SSRF filter runs *after* validation but *before* the DO is even called.
  2. *"What is `getAgentByName(env.Orchestrator, 'global')` doing?"* — Options: (a) Creating a new Durable Object every request, (b) **Getting (or creating once) the single Orchestrator DO whose name is the literal string "global"** (correct — singleton pattern), (c) Searching a database for an agent named global, (d) Loading from a JSON config. Explanation: All requests land on the same DO. That's how state stays consistent without a separate database.
- [x] **Glossary tooltips** — wrap first-use of: *edge*, *Durable Object* (DO), *Zod*, *SSRF*, *CORS*, *parameter binding*, *singleton*, *UUID*. Each ~1 sentence tooltip.

## Reference Files to Read

- `references/content-philosophy.md` — full read (content rules, metaphor guidance, code-translation guidance)
- `references/gotchas.md` — full read (checklist of failure points)
- `references/interactive-elements.md` — sections: **Group Chat Animation**, **Message Flow / Data Flow Animation**, **Code↔English Translation Blocks**, **Multiple-Choice Quizzes**, **Glossary Tooltips**, **Callout Boxes**
- `references/design-system.md` — only the **Color tokens** and **Typography scale** sections

## Connections

- **Previous module:** None (this is the first). Open with what the app does (1 short paragraph) before diving in.
- **Next module:** Module 2 — *Cast of Characters*. Tease it: "We met the Orchestrator and the Worker — but there's a whole cast hiding behind the scrape round. Next, we line them up."
- **Tone/style notes:** Course title: **Inside CompetitorPulse Lite — From Click to Cloudflare Edge**. Accent: vermillion (warm). Actor naming convention: "Worker" (the router), "Orchestrator" (the singleton Durable Object), "Browser Run" (Cloudflare's hosted headless Chrome), "AI Gateway" (Cloudflare's LLM proxy), "OpenRouter" (the LLM provider). Module length: 4-5 screens.
