import { and, count, eq, gt, lt } from "drizzle-orm";
import { db, schema } from "@/db";

const { rateLimitEvents } = schema;

export type Limit = { limit: number; windowSeconds: number };

export const LIMITS = {
  /** Failed logins per (email, IP) pair */
  loginEmailIp: { limit: 5, windowSeconds: 15 * 60 },
  /** Failed logins per email across all IPs (distributed guessing). Higher, so attackers can't easily lock you out. */
  loginEmail: { limit: 50, windowSeconds: 15 * 60 },
  /** Failed logins per IP (covers password spraying across many emails) */
  loginIp: { limit: 20, windowSeconds: 15 * 60 },
  /** Failed 2FA codes per user */
  mfa: { limit: 5, windowSeconds: 15 * 60 },
  /** Account creation per IP */
  signupIp: { limit: 3, windowSeconds: 60 * 60 },
  /** Calls that hit external platforms (connect, publish now, retry) per user */
  external: { limit: 30, windowSeconds: 10 * 60 },
  /** Sensitive settings changes per user */
  sensitive: { limit: 10, windowSeconds: 15 * 60 },
} satisfies Record<string, Limit>;

function since(l: Limit) {
  return new Date(Date.now() - l.windowSeconds * 1000);
}

/** True if `key` has already used up its budget in the window. Does not record anything. */
export async function isLimited(key: string, l: Limit): Promise<boolean> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(rateLimitEvents)
    .where(and(eq(rateLimitEvents.key, key), gt(rateLimitEvents.createdAt, since(l))));
  return n >= l.limit;
}

export async function hit(key: string) {
  await db.insert(rateLimitEvents).values({ key });
  // Opportunistic cleanup of old rows (~1% of calls).
  if (Math.random() < 0.01) {
    await db.delete(rateLimitEvents).where(lt(rateLimitEvents.createdAt, new Date(Date.now() - 86_400_000)));
  }
}

export async function clear(key: string) {
  await db.delete(rateLimitEvents).where(eq(rateLimitEvents.key, key));
}

/** Check and record in one step. Returns false when over the limit. */
export async function consume(key: string, l: Limit): Promise<boolean> {
  if (await isLimited(key, l)) return false;
  await hit(key);
  return true;
}
