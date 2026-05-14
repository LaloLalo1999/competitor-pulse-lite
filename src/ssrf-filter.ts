import { isIP } from "node:net";

const PRIVATE_RANGES_V4 = [
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^127\./,
  /^169\.254\./,
  /^100\.64\./
];

const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.azure.com",
  "169.254.169.254"
]);

export function isAllowedUrl(rawUrl: string): { ok: true } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "https_required" };
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host)) {
    return { ok: false, reason: "blocked_host" };
  }

  if (host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, reason: "private_suffix" };
  }

  if (isIP(host)) {
    if (PRIVATE_RANGES_V4.some((range) => range.test(host))) {
      return { ok: false, reason: "private_ip" };
    }

    if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) {
      return { ok: false, reason: "private_ipv6" };
    }

    return { ok: false, reason: "ip_literal" };
  }

  return { ok: true };
}
