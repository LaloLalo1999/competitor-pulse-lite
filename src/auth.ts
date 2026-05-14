import type { Context, Next } from "hono";
import type { Env } from "./types";

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);

  if (left.length !== right.length) return false;

  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i] ^ right[i];
  }

  return diff === 0;
}

export async function requireAuth(c: Context<{ Bindings: Env }>, next: Next) {
  const expected = c.env.DEMO_TOKEN;

  if (!expected) {
    return c.json({ error: "DEMO_TOKEN secret is not configured" }, 500);
  }

  const token = c.req.header("X-Auth-Token") ?? "";
  if (!constantTimeEqual(token, expected)) {
    return c.json({ error: "unauthorized" }, token ? 403 : 401);
  }

  await next();
}
