# Module Brief — Module 4: Talking to the Outside World

## Teaching Arc

- **Metaphor:** A consulate. CompetitorPulse Lite is a small country (Cloudflare's edge). Whenever it needs something from *outside* its borders — render a foreign webpage, ask a foreign AI to write a summary — it goes through a consulate (Browser Run, AI Gateway). The consulate handles paperwork (auth tokens), keeps a logbook (observability), and can refuse entry (rate limits). The country never talks directly to the foreigners; it always goes through the consulate.
- **Opening hook:** "Cloudflare is great, but it can't render a JavaScript-heavy SaaS pricing page on its own, and it doesn't ship an LLM that writes Spanish summaries for free. CompetitorPulse Lite has to leave the building twice per URL: once to render the page, once to summarize the change. Those two calls are the most failure-prone part of the entire system — and where most of the *real* cost lives."
- **Key insight:** Every call to an external service is a place where (a) you pay money, (b) the call can fail in ways you don't control, and (c) you become rate-limited if you're sloppy. Putting a proxy in front (AI Gateway) is the difference between "we lost $200 last month and don't know why" and "we have a dashboard showing every call, its latency, its cost, and which got cached."
- **Why should I care?:** When you ask AI to "add Claude" or "switch to Gemini," knowing about AI Gateway lets you do it without rewriting every call site. When you ask AI to "scale this," knowing about Browser Run rate limits saves you from getting your account suspended.

## Codebase context

Two external calls per changed URL:
1. **Browser Run** — Cloudflare's hosted headless browser. REST endpoint that returns markdown (no Puppeteer code).
2. **AI Gateway → OpenRouter** — Cloudflare's LLM proxy in front of OpenRouter, which is itself an aggregator in front of dozens of LLM providers. Uses *free* tier models (`openrouter/free` router).
3. **PostHog** — optional analytics provider. Fired per-invocation because Workers have no persistent process.

## Code Snippets (pre-extracted)

### Snippet A — The Browser Run call
File: `src/orchestrator.ts` (lines 354-379)
```ts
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
```

### Snippet B — The AI Gateway → OpenRouter call
File: `src/orchestrator.ts` (lines 407-447)
```ts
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
```

### Snippet C — The OpenRouter model constant (free-tier "router" model)
File: `src/orchestrator.ts` (line 21)
```ts
const OPENROUTER_MODEL = "openrouter/free";
```

### Snippet D — PostHog per-invocation client (no persistent process)
File: `src/posthog.ts` (entire file)
```ts
import { PostHog } from "posthog-node";

/**
 * Creates a short-lived PostHog client suitable for Cloudflare Workers.
 * In Workers (edge / serverless), there is no persistent process, so we
 * instantiate a new client per invocation with flushAt=1 and flushInterval=0
 * so every capture() call is sent immediately.
 * Always call `await client.shutdown()` after you are done capturing.
 */
export function createPostHogClient(apiKey: string, host: string): PostHog {
  return new PostHog(apiKey, {
    host,
    flushAt: 1,
    flushInterval: 0,
    enableExceptionAutocapture: true,
  });
}
```

## Interactive Elements

- [x] **Group chat animation** — actors: `Orchestrator`, `AI Gateway`, `OpenRouter`. Messages:
  - Orchestrator → AI Gateway: "Summarize this diff (12 KB). Token: cf-aig-…"
  - AI Gateway: "Logging request… checking cache… miss."
  - AI Gateway → OpenRouter: "Forwarding to `openrouter/free`. Token: or-…"
  - OpenRouter → AI Gateway: "Routed to `meta-llama/llama-3-8b:free`. Took 1.3s. 89 tokens output."
  - AI Gateway → Orchestrator: "Here's the summary. Cost: $0.00 (free tier). Latency: 1.3s. Logged in dashboard."
  - Orchestrator: "Writing summary to change_event."

- [x] **Code↔English translation** — Snippet B. Translate the **endpoint URL** carefully: `https://gateway.ai.cloudflare.com/v1/{account}/{slug}/openrouter/v1/chat/completions` — point out that the URL itself encodes the routing: `/openrouter/` means "send this to OpenRouter, but log it in *my* gateway named `{slug}`." Also translate the **two-header auth pattern**: one Bearer for OpenRouter, one `cf-aig-authorization` for the Cloudflare proxy. Both are needed.

- [x] **Pattern cards** — "Why a proxy in front of an LLM?" Three cards:
  1. **Observability**: Every LLM call shows up in a CF dashboard — model, latency, cost, prompt, response. Without a proxy, you'd have to instrument every call site.
  2. **Caching**: Identical requests return cached responses (same diff → same summary → free). Cache hits show in the dashboard.
  3. **Fallback / rate limiting**: If OpenRouter is down, the gateway can be configured to fall back to Workers AI. Per-app rate limits prevent runaway loops.

- [x] **Quiz** — 2 questions:
  1. **Scenario**: *"You change the prompt and re-run the same diff through the same model. Will the AI Gateway return a cached response?"* — Options: (a) **Yes**, (b) **No, the prompt is part of the cache key** (correct), (c) Only if the diff is exactly identical, (d) Only if you opt in. Explanation: Cache key includes endpoint + body. Different prompt = different body = cache miss.
  2. **Trade-off**: *"Why is `flushAt: 1, flushInterval: 0` set on PostHog?"* — Options: (a) Performance optimization, (b) **Workers have no persistent process — if we batched events, they'd be lost when the request returned** (correct), (c) Required by PostHog's free tier, (d) For better dashboards. Explanation: serverless = no process between requests. Every capture must flush before `await ph.shutdown()` or it's lost.

- [x] **Callout box** — *Aha!*: "Notice we use `openrouter/free` as the model. That's not a real model — it's a *router*. OpenRouter looks at currently-available free-tier models (Llama, Gemma, etc.) and picks one. If one is rate-limited, it falls through to the next. You don't pay anything, but you also don't get to guarantee which model writes your summary."

- [x] **Glossary tooltips** — *headless browser*, *rate limit*, *cache key*, *observability*, *fallback*, *Bearer token*.

## Reference Files to Read

- `references/content-philosophy.md` — full read
- `references/gotchas.md` — full read
- `references/interactive-elements.md` — sections: **Group Chat Animation**, **Code↔English Translation Blocks**, **Pattern Cards**, **Multiple-Choice Quizzes**, **Callout Boxes**, **Glossary Tooltips**
- `references/design-system.md` — **Color tokens**, **Code block styling**

## Connections

- **Previous module:** Module 3 — *Two Conversations*. Showed the fan-out and what happens *inside* one scrape. This module zooms in on the two external calls that happen during that scrape.
- **Next module:** Module 5 — *Sharp Edges of the Edge*. The clever production tricks: SHA-256 short-circuit (already teased here as "free summary on cache hit"), SSRF filter, constant-time auth, R2 key validation, singleton DO pattern.
- **Tone/style notes:** Same actor names. When mentioning prices, prefer "free tier" or "$0" rather than dollar amounts — pricing changes and we want this to age well. Module length: 4-5 screens.
