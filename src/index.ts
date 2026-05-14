import { getAgentByName } from "agents";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "./auth";
import { OrchestratorAgent } from "./orchestrator";
import { isAllowedUrl } from "./ssrf-filter";
import type { Env } from "./types";

export { OrchestratorAgent };

const app = new Hono<{ Bindings: Env }>();

const AddUrlSchema = z.object({
  url: z.string().url().max(2048),
  label: z
    .string()
    .trim()
    .max(80)
    .regex(/^[\w\s\-.,&()]+$/u)
    .optional()
});

app.get("/", (c) => c.json({ name: "CompetitorPulse Lite", status: "ok" }));

app.get("/health", (c) => c.json({ status: "ok", ts: Date.now() }));

app.use("/api/*", requireAuth);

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
  if (!result.ok) {
    return c.json({ error: "URL already registered", id: result.existingId }, 409);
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

app.post("/api/run-round", async (c) => {
  const orchestrator = await getOrchestrator(c.env);
  return c.json(await orchestrator.runRound());
});

app.notFound((c) => c.json({ error: "not_found" }, 404));

app.onError((error, c) => {
  console.error(JSON.stringify({ level: "error", message: error.message, stack: error.stack }));
  return c.json({ error: "internal_error" }, 500);
});

function getOrchestrator(env: Env) {
  return getAgentByName<Env, OrchestratorAgent>(env.Orchestrator, "global");
}

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env) {
    const orchestrator = await getOrchestrator(env);
    await orchestrator.runRound();
  }
};
