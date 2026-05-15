const DEFAULT_HEALTH_URL = "https://competitor-pulse.eduardo-lalo1999.workers.dev/health";
const DEFAULT_ORIGIN = "https://competitor-pulse.pages.dev";

const healthUrl = process.env.HEALTH_URL ?? DEFAULT_HEALTH_URL;
const origin = process.env.CORS_ORIGIN ?? DEFAULT_ORIGIN;

const response = await fetch(healthUrl, {
  headers: {
    Origin: origin
  }
});

const allowOrigin = response.headers.get("access-control-allow-origin");
const allowHeaders = response.headers.get("access-control-allow-headers") ?? "";
const body = await response.text();

if (!response.ok) {
  throw new Error(`Expected ${healthUrl} to return 2xx, got ${response.status}: ${body}`);
}

if (allowOrigin !== origin) {
  throw new Error(
    `Expected access-control-allow-origin=${origin}, got ${allowOrigin ?? "<missing>"}`
  );
}

if (!allowHeaders.toLowerCase().includes("x-auth-token")) {
  throw new Error(
    `Expected access-control-allow-headers to include X-Auth-Token, got ${allowHeaders || "<missing>"}`
  );
}

console.log(
  JSON.stringify(
    {
      ok: true,
      healthUrl,
      origin,
      status: response.status,
      accessControlAllowOrigin: allowOrigin,
      accessControlAllowHeaders: allowHeaders
    },
    null,
    2
  )
);
