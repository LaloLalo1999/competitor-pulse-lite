# Module Brief — Module 6: When the Edge Bites Back

## Teaching Arc

- **Metaphor:** A ship's logbook on a long voyage. When everything goes well, nobody reads the logbook. When the ship hits a storm, the captain reads every entry to figure out *when* things started going wrong. CompetitorPulse keeps four logbooks: structured JSON logs to Cloudflare, PostHog events on every meaningful action, error envelopes in the API responses, and a `status='error'` flag in SQLite for sticky failures. Together they're the difference between "it's broken" and "the Browser Run call for `vercel.com/pricing` started returning 429s at 11:03am."
- **Opening hook:** "Modules 1-5 walked through the system when everything works. Now let's break it. The scrape fails. The LLM times out. Someone hits the API with no token. The snapshot key isn't found. For each failure, *what does the user see, what does the system do, and what trace gets left for you to debug?* This is the most underrated skill in production: not avoiding errors, but making them readable."
- **Key insight:** Every external call in this system is fail-soft. A scrape failure marks the URL `status='error'` but doesn't crash the round. An LLM failure returns a fallback summary string. An unauthorized request fires a PostHog event so you can spot brute-force attempts. The principle: **never let a downstream failure crash an upstream actor**.
- **Why should I care?:** When AI says "this is done, it works," your follow-up should be: "What happens if Browser Run is down? What does the dashboard show? Where does the error end up?" Half of production debugging is reading code you didn't write to figure out where the error message is hiding.

## Codebase context

Five failure paths to teach:

1. **Auth fails** (401 vs 403 distinction, PostHog event).
2. **Invalid body / invalid URL** (Zod error envelope).
3. **Scrape fails** (`status='error'` sticky, PostHog `url scrape failed`).
4. **LLM fails** (fallback string, `warn` log, don't crash).
5. **Snapshot missing** (R2 returns null, frontend gets typed 404 message).

## Code Snippets (pre-extracted)

### Snippet A — Auth fails (401 if no token, 403 if wrong token; PostHog event)
File: `src/auth.ts` (lines 26-29) + `src/index.ts` (lines 53-74)
```ts
const token = c.req.header("X-Auth-Token") ?? "";
if (!constantTimeEqual(token, expected)) {
  return c.json({ error: "unauthorized" }, token ? 403 : 401);
}
```

```ts
app.use("/api/*", async (c, next) => {
  const result = await requireAuth(c, next);
  if (result && (result.status === 401 || result.status === 403)) {
    const ph = c.env.POSTHOG_API_KEY
      ? createPostHogClient(c.env.POSTHOG_API_KEY, c.env.POSTHOG_HOST ?? "https://us.i.posthog.com")
      : null;
    if (ph) {
      ph.capture({
        distinctId: "server",
        event: "request unauthorized",
        properties: {
          path: c.req.path,
          method: c.req.method,
          status: result.status,
          $process_person_profile: false,
        },
      });
      await ph.shutdown();
    }
  }
  return result;
});
```

### Snippet B — Validation fails (Zod issues echoed)
File: `src/index.ts` (lines 81-92)
```ts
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
  // …happy path…
});
```

### Snippet C — Scrape fails (sticky `status='error'`, PostHog event)
File: `src/orchestrator.ts` (lines 322-351)
```ts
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
```

### Snippet D — LLM fails (fallback summary, no crash)
File: `src/orchestrator.ts` (lines 407-447 — focus on the fallback returns)
```ts
if (!this.env.OPENROUTER_TOKEN || !this.env.CF_AIG_TOKEN) {
  return isInitial ? "Initial snapshot captured." : "Change detected. LLM summary unavailable.";
}
// …call gateway…
if (!response.ok) {
  const reason = payload?.error?.message ?? `openrouter_http_${response.status}`;
  console.warn(JSON.stringify({ level: "warn", message: "summary_failed", reason }));
  return isInitial ? "Initial snapshot captured." : "Change detected. Summary request failed.";
}
return payload?.choices?.[0]?.message?.content?.trim() || "Change detected.";
```

### Snippet E — Snapshot missing / diff missing
File: `src/orchestrator.ts` (lines 139-156)
```ts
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
```

### Snippet F — Top-level Worker error handler
File: `src/index.ts` (lines 214-224)
```ts
app.onError(async (error, c) => {
  console.error(JSON.stringify({ level: "error", message: error.message, stack: error.stack }));
  const ph = c.env.POSTHOG_API_KEY
    ? createPostHogClient(c.env.POSTHOG_API_KEY, c.env.POSTHOG_HOST ?? "https://us.i.posthog.com")
    : null;
  if (ph) {
    ph.captureException(error, "server");
    await ph.shutdown();
  }
  return c.json({ error: "internal_error" }, 500);
});
```

## Interactive Elements

- [x] **Drag-and-drop quiz** — items (failures): `"Wrong X-Auth-Token sent"`, `"No X-Auth-Token sent"`, `"URL field is empty"`, `"URL field is http://10.0.0.1/admin"`, `"Browser Run returns 429"`, `"OpenRouter returns 500"`, `"Snapshot key was deleted from R2"`. Targets (what the user sees): `403 unauthorized`, `401 unauthorized`, `400 invalid_body (Zod issues)`, `400 URL not allowed (reason: private_ip)`, `URL marked status='error' on the dashboard`, `Summary text: "Change detected. Summary request failed."`, `Diff text: "Previous snapshot is no longer available."`

- [x] **Code↔English translation** — Snippet C (the scrape-fails block). Walk through: "When *anything* in `scrapeOne` throws, we catch it. We log structured JSON (Cloudflare will index it). We *mark the URL row* as `status='error'` so the dashboard shows it red. We fire a PostHog event so we can see trends. We return a typed result — the calling `runRound` sees `{status: 'error', error: …}` and adds it to the errors array, but **doesn't fail the round**." Plain-English why: one failed scrape shouldn't stop the other URLs from being checked.

- [x] **Quiz** — 2 questions:
  1. **Scenario**: *"You hit `/api/urls` with no `X-Auth-Token` header. The server logs show a PostHog event `request unauthorized` with `status: 401`. Then you retry with a wrong token. What status code does the server return?"* — Options: (a) 401 again, (b) **403 (different because *some* token was supplied)**, (c) 400 (bad request), (d) 500. Explanation: the code says `token ? 403 : 401` — 401 means "I need a token," 403 means "the token you sent is wrong." It's not a security feature; it's a debugging affordance.
  2. **Architecture**: *"Browser Run starts returning 429 (rate limited) on every URL during a cron round. After the round finishes, what's the state of the system?"* — Options: (a) The cron handler crashed and didn't write any PostHog events, (b) **Every URL row is marked `status='error'`, every URL has a `url scrape failed` PostHog event, the round returns `{ checked: N, changed: 0, unchanged: 0, errors: [N rejections] }`, and `scrape round completed` fires with `error_count: N`** (correct), (c) The Durable Object self-destructs and restarts, (d) Nothing — silent fail. Explanation: this is what "fail-soft" looks like in practice. The system survives. Now you can debug.

- [x] **Pattern cards** — three "debugging trails" cards:
  1. **The Cloudflare dashboard trail** — `console.error` + `console.warn` JSON appears in the Workers logs panel. Searchable by `level`, `message`. Enabled by `"observability": { "enabled": true }` in `wrangler.jsonc`.
  2. **The PostHog trail** — every meaningful action fires an event (`url added`, `url changed`, `url scrape failed`, `scrape round completed`, `request unauthorized`). Build a funnel or alerts on top.
  3. **The SQLite trail** — `status` column on `watched_urls` is sticky. The dashboard renders `status='error'` rows in red. Self-healing only happens when you re-add the URL or fix it manually.

- [x] **Callout box** — *Aha!*: "Notice every error path includes a `distinctId: 'server'` and `$process_person_profile: false` in the PostHog payload. This is a serverless thing: there's no logged-in user to attribute the event to (the cron fired it!), and we don't want PostHog to create a 'person' profile for a server-side action. Pattern: server-fired events get their own constant distinctId."

- [x] **Glossary tooltips** — *fail-soft*, *401 vs 403*, *error envelope*, *structured logging*, *sticky state*.

- [x] **Closing screen** — 1-2 paragraphs reflecting on the whole course. What you should now be able to do: (a) reason about which actor handles each part of a request, (b) tell AI exactly *where* to add new code, (c) spot common AI mistakes (timing attacks, unconditional LLM calls, SSRF holes), (d) debug failures by following one of the three trails. End with a one-line nudge: "Now go open `src/orchestrator.ts` and re-read it. You'll see things you didn't see before."

## Reference Files to Read

- `references/content-philosophy.md` — full read
- `references/gotchas.md` — full read
- `references/interactive-elements.md` — sections: **Drag-and-drop quizzes**, **Code↔English Translation Blocks**, **Scenario / Debugging Quizzes**, **Pattern Cards**, **Callout Boxes**, **Glossary Tooltips**
- `references/design-system.md` — **Color tokens**, **Code block styling**

## Connections

- **Previous module:** Module 5 — *Sharp Edges of the Edge*. Showed the defenses. This module shows what happens when the world tries to push past them anyway.
- **Next module:** None — this is the finale. End with a reflective close that points the learner back at the codebase with a fresh eye.
- **Tone/style notes:** Less playful here — this is the production-ready module. Same actor names. Final screen: skip the long intro hook (we've earned it by now) and go straight to the failure inventory. Module length: 5-6 screens.
