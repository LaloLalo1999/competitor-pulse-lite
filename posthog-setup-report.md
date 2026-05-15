<wizard-report>
# PostHog post-wizard report

The wizard has completed a deep integration of PostHog analytics into **CompetitorPulse Lite**, a Cloudflare Workers + Hono + Durable Objects application for competitor website monitoring.

## What was changed

- **`posthog-node` v5.34.1** added as a dependency.
- **`src/posthog.ts`** — new helper that creates a short-lived PostHog client configured for edge/serverless environments (`flushAt: 1`, `flushInterval: 0`, `enableExceptionAutocapture: true`). Every capture is flushed immediately and the client is shut down after each use.
- **`src/types.ts`** — `POSTHOG_API_KEY` and `POSTHOG_HOST` added to the `Env` type.
- **`src/index.ts`** — event captures added to route handlers and the cron scheduler.
- **`src/orchestrator.ts`** — event captures added inside `scrapeOne()` for change detection and scrape failures.
- **`.env`** — `POSTHOG_API_KEY` and `POSTHOG_HOST` written locally (never hardcoded in source).

> **Note:** Because this runs on Cloudflare Workers, `POSTHOG_API_KEY` must also be added as a [Cloudflare Worker secret](https://developers.cloudflare.com/workers/configuration/secrets/) (`wrangler secret put POSTHOG_API_KEY`) and `POSTHOG_HOST` can be added to the `vars` block in `wrangler.jsonc`.

## Events tracked

| Event | Description | File |
|---|---|---|
| `url added` | A new competitor URL was successfully registered for monitoring | `src/index.ts` |
| `url already registered` | A POST to /api/urls was rejected because the URL is already monitored (409) | `src/index.ts` |
| `scrape round completed` | A full scraping round finished (via API or cron), with `triggered_by` property | `src/index.ts` |
| `url changed` | A scraped URL produced a different content hash — competitor page changed | `src/orchestrator.ts` |
| `url scrape failed` | Scraping a monitored URL failed with an error | `src/orchestrator.ts` |
| `request unauthorized` | An API request arrived with a missing or invalid X-Auth-Token | `src/index.ts` |

Exception capture (`captureException`) is also wired into `app.onError` (unhandled errors) and `url scrape failed` (scrape-level errors).

## Next steps

We've built a dashboard and insights to monitor CompetitorPulse Lite behavior as events start flowing in:

- [Analytics basics dashboard](/dashboard/1587009)
- [URLs added over time](/insights/PviRTom0)
- [Scrape rounds over time (by trigger source)](/insights/ghmafA1S)
- [Competitor changes detected](/insights/CxgFo2Q3)
- [Scrape failures vs changes](/insights/OBCd3Cy6)
- [Unauthorized API requests](/insights/fRqrXYYt)

### Agent skill

We've left an agent skill folder in your project. You can use this context for further agent development when using Claude Code. This will help ensure the model provides the most up-to-date approaches for integrating PostHog.

</wizard-report>
