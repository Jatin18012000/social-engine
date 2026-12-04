import { headers } from "next/headers";

/**
 * Forwarding headers (x-real-ip / x-forwarded-for) are only trustworthy when a proxy you
 * control sets them and strips client-supplied values. Vercel does; for self-hosting behind
 * nginx/Caddy/Cloudflare set TRUST_PROXY_HEADERS=true. Without that, anyone could put a fake
 * IP on every request, so the IP is reported as unknown (null) and IP-based limits are skipped
 * in favour of stricter per-account limits.
 */
export function trustProxyHeaders() {
  return process.env.VERCEL === "1" || process.env.TRUST_PROXY_HEADERS === "true";
}

export async function clientInfo(): Promise<{ ip: string | null; userAgent: string }> {
  const h = await headers();
  const userAgent = (h.get("user-agent") || "").slice(0, 300);
  if (!trustProxyHeaders()) return { ip: null, userAgent };
  const ip = h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  return { ip: ip ? ip.slice(0, 64) : null, userAgent };
}
