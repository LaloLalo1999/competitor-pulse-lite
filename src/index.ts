import { getAgentByName } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "./auth";
import { OrchestratorAgent } from "./orchestrator";
import { createPostHogClient } from "./posthog";
import { isAllowedUrl } from "./ssrf-filter";
import type { Env } from "./types";

export { OrchestratorAgent };

const app = new Hono<{ Bindings: Env }>();

const ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://competitor-pulse.pages.dev"
]);
const PAGES_PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.competitor-pulse\.pages\.dev$/;
const CORS_METHODS = "GET, POST, OPTIONS";
const CORS_HEADERS = "X-Auth-Token, Content-Type";

function isAllowedOrigin(origin: string) {
  return ALLOWED_ORIGINS.has(origin) || PAGES_PREVIEW_ORIGIN.test(origin);
}

const AddUrlSchema = z.object({
  url: z.string().url().max(2048),
  label: z
    .string()
    .trim()
    .max(80)
    .regex(/^[\w\s\-.,&()]+$/u)
    .optional()
});

app.use("*", async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin && isAllowedOrigin(origin)) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Vary", "Origin");
    c.header("Access-Control-Allow-Methods", CORS_METHODS);
    c.header("Access-Control-Allow-Headers", CORS_HEADERS);
    c.header("Access-Control-Max-Age", "86400");
  }

  if (c.req.method === "OPTIONS") {
    return c.body(null, 204);
  }

  await next();
});

app.get("/", (c) => c.json({ name: "CompetitorPulse Lite", status: "ok" }));

app.get("/health", (c) => c.json({ status: "ok", ts: Date.now() }));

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

app.get("/api/urls", async (c) => {
  const orchestrator = await getOrchestrator(c.env);
  return c.json(await orchestrator.listUrls());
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
  const ph = c.env.POSTHOG_API_KEY
    ? createPostHogClient(c.env.POSTHOG_API_KEY, c.env.POSTHOG_HOST ?? "https://us.i.posthog.com")
    : null;

  if (!result.ok) {
    if (ph) {
      ph.capture({
        distinctId: "server",
        event: "url already registered",
        properties: {
          url: parsed.data.url,
          existing_id: result.existingId,
          $process_person_profile: false,
        },
      });
      await ph.shutdown();
    }
    return c.json({ error: "URL already registered", id: result.existingId }, 409);
  }

  if (ph) {
    ph.capture({
      distinctId: "server",
      event: "url added",
      properties: {
        url: result.url,
        label: parsed.data.label ?? null,
        id: result.id,
        scraped_immediately: result.scraped_immediately,
        $process_person_profile: false,
      },
    });
    await ph.shutdown();
  }

  return c.json(
    { id: result.id, url: result.url, scraped_immediately: result.scraped_immediately },
    201
  );
});

app.get("/api/events", async (c) => {
  const limit = Number(c.req.query("limit") ?? "25");
  const orchestrator = await getOrchestrator(c.env);
  return c.json(await orchestrator.listEvents(Number.isFinite(limit) ? limit : 25));
});

app.get("/api/events/:eventId", async (c) => {
  const orchestrator = await getOrchestrator(c.env);
  const event = await orchestrator.getEvent(c.req.param("eventId"));
  if (!event) return c.json({ error: "event_not_found" }, 404);
  return c.json({ event });
});

app.get("/api/events/:eventId/diff", async (c) => {
  const orchestrator = await getOrchestrator(c.env);
  const result = await orchestrator.getEventDiff(c.req.param("eventId"));
  if (!result) return c.json({ error: "event_or_snapshot_not_found" }, 404);

  c.header("Content-Type", "text/plain; charset=utf-8");
  return c.text(result.diff);
});

app.get("/api/snapshots", async (c) => {
  const key = c.req.query("key");
  if (!key) return c.json({ error: "snapshot_key_required" }, 400);

  const orchestrator = await getOrchestrator(c.env);
  const markdown = await orchestrator.getSnapshot(key);
  if (markdown === null) return c.json({ error: "snapshot_not_found" }, 404);

  c.header("Content-Type", "text/markdown; charset=utf-8");
  c.header("Cache-Control", "private, max-age=60");
  return c.text(markdown);
});

app.get("/api/snapshots/*", async (c) => {
  const key = c.req.query("key") ?? c.req.param("*");
  if (!key) return c.json({ error: "snapshot_key_required" }, 400);

  const orchestrator = await getOrchestrator(c.env);
  const markdown = await orchestrator.getSnapshot(key);
  if (markdown === null) return c.json({ error: "snapshot_not_found" }, 404);

  c.header("Content-Type", "text/markdown; charset=utf-8");
  c.header("Cache-Control", "private, max-age=60");
  return c.text(markdown);
});

app.post("/api/run-round", async (c) => {
  const orchestrator = await getOrchestrator(c.env);
  const roundResult = await orchestrator.runRound();

  const ph = c.env.POSTHOG_API_KEY
    ? createPostHogClient(c.env.POSTHOG_API_KEY, c.env.POSTHOG_HOST ?? "https://us.i.posthog.com")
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
        triggered_by: "api",
        $process_person_profile: false,
      },
    });
    await ph.shutdown();
  }

  return c.json(roundResult);
});

app.notFound((c) => c.json({ error: "not_found" }, 404));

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

function getOrchestrator(env: Env) {
  return getAgentByName<Env, OrchestratorAgent>(env.Orchestrator, "global");
}

export default {
  fetch: app.fetch,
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
};
