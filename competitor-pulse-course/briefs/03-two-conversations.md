# Module Brief — Module 3: Two Conversations

## Teaching Arc

- **Metaphor:** A house with two entrances. The **front door** (a doorbell) is for invited guests (HTTP API requests from the dashboard) — handled politely, one at a time. The **back door** (an alarm clock) is for the cleaning crew that shows up every 30 minutes when nobody's home — they fan out into every room *at the same time* and report back to the foreman. The foreman is the same person at both doors (the Orchestrator). The conversation style is what differs.
- **Opening hook:** "In Module 1 you added one URL. The system was polite, single-threaded, request-response. But that's not when the real work happens. The real work happens at 3am, when nobody is at the dashboard — the cron fires, the Orchestrator wakes up, and it scrapes *every* URL at once. There are two conversations going on in this system. Let's eavesdrop on both."
- **Key insight:** Most production systems have at least two kinds of work — synchronous request/response (user-driven) and asynchronous batch/background (cron/queue-driven). The trick is keeping the user-facing path *fast* (queue work, don't do it) while the background path can be *thorough* (fan-out, retries, longer timeouts). CompetitorPulse uses one Orchestrator for both — but the conversation pattern is completely different.
- **Why should I care?:** When you ask AI to "make this faster," 80% of the time the answer is "stop doing it in the request path; do it in a cron or queue." If you can't tell which mode you're in, you can't tell AI to fix it.

## Codebase context

Two flows live in the same Worker:
- **Synchronous (Module 1):** POST `/api/urls` → DO.addUrl → return 201. Fast.
- **Asynchronous (this module):** cron fires every 30 min → Worker `scheduled()` handler → DO.runRound → `Promise.all` over every active URL → for each: Browser Run → SHA-256 → maybe R2 + diff + LLM → return aggregate stats.

## Code Snippets (pre-extracted)

### Snippet A — The cron handler at the Worker entry point
File: `src/index.ts` (lines 232-255)
```ts
async scheduled(_event: ScheduledEvent, env: Env) {
  const orchestrator = await getOrchestrator(env);
  const roundResult = await orchestrator.runRound();

  const ph = env.POSTHOG_API_KEY
    ? createPostHogClient(env.POSTHOG_API_KEY, env.POSTHOG_HOST ?? "https://us.i.posthog.com")
    : null;
  if (ph) {
    ph.capture({
      distinctId: "server",
      event: "scrape round completed",
      properties: {
        checked: roundResult.checked,
        changed: roundResult.changed,
        unchanged: roundResult.unchanged,
        error_count: roundResult.errors.length,
        triggered_by: "cron",
        $process_person_profile: false,
      },
    });
    await ph.shutdown();
  }
}
```

### Snippet B — The fan-out: `Promise.all` over every active URL
File: `src/orchestrator.ts` (lines 185-205)
```ts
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
```

### Snippet C — One scrape: fetch → hash → compare → maybe diff + LLM
File: `src/orchestrator.ts` (lines 251-300, condensed and trimmed)
```ts
private async scrapeOne(watched: WatchedUrlRow) {
  const markdown = await this.fetchMarkdown(watched.url);     // Browser Run
  const now = Date.now();
  const hash = await sha256(markdown);                         // SHA-256 fingerprint
  const key = `snapshots/${watched.id}/${now}-${hash.slice(0, 12)}.md`;

  await this.env.SNAPSHOTS.put(key, markdown, {                // R2 write
    httpMetadata: { contentType: "text/markdown; charset=utf-8" },
    customMetadata: { url: watched.url, hash }
  });
  this.incrementStat("total_scrapes");

  if (watched.last_hash === hash) {                            // ← short-circuit
    this.sql`UPDATE watched_urls SET last_scraped_at = ${now} WHERE id = ${watched.id}`;
    return { status: "unchanged" };
  }

  const previous = await this.loadPreviousSnapshot(watched.id);
  const diff = previous
    ? createPatch(`${watched.label ?? watched.url}.md`, previous.markdown, markdown)
    : "Initial snapshot captured.";

  const summary = await this.summarizeChange(watched, diff, previous === null);  // LLM
  const eventId = crypto.randomUUID();

  this.sql`
    INSERT INTO change_events (id, url_id, detected_at, prev_hash, new_hash, diff_size,
      r2_key_prev, r2_key_new, summary, model_used)
    VALUES (${eventId}, ${watched.id}, ${now}, ${watched.last_hash}, ${hash}, ${diff.length},
      ${previous?.key ?? null}, ${key}, ${summary}, ${OPENROUTER_MODEL})
  `;
  return { status: "changed", eventId };
}
```

### Snippet D — Browser Run call (the "render JS and return markdown" endpoint)
File: `src/orchestrator.ts` (lines 354-379, condensed)
```ts
private async fetchMarkdown(url: string): Promise<string> {
  const endpoint = `${this.env.BROWSER_RUN_BASE}/${this.env.CF_ACCOUNT_ID}/browser-rendering/markdown`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${this.env.BROWSER_RUN_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ url })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success || typeof payload.result !== "string") {
    throw new Error(payload?.errors?.[0]?.message ?? `browser_run_http_${response.status}`);
  }
  return payload.result.trim();
}
```

### Snippet E — Cron schedule in wrangler config
File: `wrangler.jsonc` (lines 38-40)
```jsonc
"triggers": {
  "crons": ["*/30 * * * *"]
}
```

## Interactive Elements

- [x] **Group chat animation** — required. This is the **flagship** chat for the course because it shows fan-out concurrency naturally. Container `id="round-chat"`. Actors: `Cron ⏰`, `Orchestrator 🎬`, `Browser Run 🌐`, `R2 📦`, `AI Gateway 🤖`. Messages (with brief pauses for drama):
  - Cron → Orchestrator: "⏰ 9:30 AM. Round time."
  - Orchestrator: "Pulling active URLs from SQLite… got 3."
  - Orchestrator → Browser Run (x3 in parallel): "Render vercel.com/pricing. Render stripe.com/pricing. Render railway.app/pricing."
  - Browser Run → Orchestrator (x3): "✅ markdown back: 41 KB, 38 KB, 22 KB."
  - Orchestrator: "Hashing all three… vercel changed. Stripe same. Railway same."
  - Orchestrator → R2: "Put `snapshots/b8c2…/...md` (vercel only — others are duplicates)."
  - Orchestrator → AI Gateway → OpenRouter: "Summarize this diff (12 KB)."
  - AI Gateway: "Cached? No. Calling `openrouter/free`. Got 3 bullets."
  - Orchestrator: "Writing change_event row. Round done: 3 checked, 1 changed."

- [x] **Data flow animation** — required. Same actors. Show packet-by-packet movement for ONE URL inside the round (the "changed" path). Steps as JSON for `data-steps` on `.flow-animation`:
  1. `Orchestrator → Browser Run` (POST /markdown)
  2. `Browser Run → Orchestrator` (markdown text)
  3. `Orchestrator → SHA-256` (compute hash)
  4. `Orchestrator → R2` (PUT snapshot)
  5. `Orchestrator → R2` (GET previous snapshot)
  6. `Orchestrator → diff library` (createPatch)
  7. `Orchestrator → AI Gateway → OpenRouter` (POST chat completion)
  8. `OpenRouter → Orchestrator` (summary text)
  9. `Orchestrator → SQLite` (INSERT change_event)

- [x] **Code↔English translation** — Snippet B (the `Promise.all` fan-out). Plain-English: "We pull the list of URLs. Then we kick off every scrape at the same time — `Promise.all` doesn't wait for one to finish before starting the next; it starts them all and waits for *all* to come back. Then we count how many changed, how many didn't, how many failed." Highlight: this is "fan-out parallelism" and it's *cheap on Cloudflare* because each `fetch` runs concurrently.

- [x] **Quiz** — 2 questions:
  1. **Scenario**: *"You have 50 URLs on the watchlist. The cron fires. How many Browser Run requests get sent before the first one returns?"* — Options: (a) 1 (sequential), (b) 10 (configurable concurrency), (c) **All 50 (Promise.all fires them all)**, (d) Depends on the server load. Explanation: `Promise.all(urls.map(scrapeOne))` starts every scrape immediately. There's no concurrency limit in the code — a real production system would probably add one (`p-limit` or similar) to avoid hammering Browser Run.
  2. **Tracing**: *"Inside `scrapeOne`, if the SHA-256 of today's markdown matches `watched.last_hash`, which of these are skipped?"* — (a) The Browser Run call, (b) **The R2 write of the previous snapshot's diff, the LLM call, and the change_event INSERT** (correct — we already wrote the snapshot before the hash check, but we *don't* spend money on a diff or LLM), (c) The whole round, (d) Nothing — every URL pays for everything. Explanation: the short-circuit is the cost-saving insight. We pay for the cheap stuff (R2 write) every time, but the expensive stuff (LLM) only when content actually changed.

- [x] **Glossary tooltips** — wrap first uses of: *cron expression*, *Promise.all / fan-out*, *idempotency*, *short-circuit*, *diff*.

- [x] **Callout box** — *Aha!*: "Notice the cron line: `*/30 * * * *`. That's five fields — minute, hour, day-of-month, month, day-of-week. `*/30` in the minute slot means 'every 30 minutes.' This single line is the *entire* scheduler — Cloudflare replaces a separate scheduler process, a cron daemon, a queue worker. One line of config."

## Reference Files to Read

- `references/content-philosophy.md` — full read
- `references/gotchas.md` — full read
- `references/interactive-elements.md` — sections: **Group Chat Animation** (this is the flagship chat), **Message Flow / Data Flow Animation**, **Code↔English Translation Blocks**, **Multiple-Choice Quizzes**, **Scenario / Debugging Quizzes**, **Callout Boxes**, **Glossary Tooltips**
- `references/design-system.md` — **Color tokens**, **Code block styling**, **Animation tokens**

## Connections

- **Previous module:** Module 2 — *Cast of Characters*. We met all the actors but only saw two of them speak. Now we see them in a full ensemble scene.
- **Next module:** Module 4 — *Talking to the Outside World*. Picks up the Browser Run and AI Gateway calls from this module and zooms in on what's happening *outside* Cloudflare — rate limits, the free tier, the failure modes you can't control.
- **Tone/style notes:** Use ⏰ 🎬 🌐 📦 🤖 emoji in chat avatars (only here — keeps consistent). When showing the cron expression, prefer a tooltip over a long inline explanation. Module length: 5-6 screens (this is the longest module because of the fan-out chat).
