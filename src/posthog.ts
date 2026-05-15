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
