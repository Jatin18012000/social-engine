import { headers } from "next/headers";

/**
 * Client IP and user agent. On Vercel (and most reverse proxies) the platform sets
 * x-forwarded-for / x-real-ip and strips client-supplied values. If you self-host
 * without a proxy, these headers can be spoofed, so put the app behind one.
 */
export async function clientInfo() {
  const h = await headers();
  const ip =
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown";
  const userAgent = (h.get("user-agent") || "").slice(0, 300);
  return { ip: ip.slice(0, 64), userAgent };
}
