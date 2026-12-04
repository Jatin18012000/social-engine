import { and, count, eq, gt, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { rateLimitEvents } = schema;

export type Limit = { limit: number; windowSeconds: number };

export const LIMITS = {
  /** Login attempts per (email, IP) pair */
  loginEmailIp: { limit: 5, windowSeconds: 15 * 60 },
  /** Login attempts per email across all IPs (distributed guessing). Higher, so attackers can't easily lock you out. */
  loginEmail: { limit: 50, windowSeconds: 15 * 60 },
  /** Login attempts per email when the client IP can't be trusted (no proxy headers to rely on) */
  loginEmailNoIp: { limit: 10, windowSeconds: 15 * 60 },
  /** Login attempts per IP (covers password spraying across many emails) */
  loginIp: { limit: 20, windowSeconds: 15 * 60 },
  /** 2FA code attempts per user */
  mfa: { limit: 5, windowSeconds: 15 * 60 },
  /** Account creation per IP */
  signupIp: { limit: 3, windowSeconds: 60 * 60 },
  /** Calls that hit external platforms (connect, publish now, retry) per user */
  external: { limit: 30, windowSeconds: 10 * 60 },
  /** Sensitive settings changes per user */
  sensitive: { limit: 10, windowSeconds: 15 * 60 },
} satisfies Record<string, Limit>;

/**
 * Atomically check the budget for `key` and record one attempt.
 * A transaction-scoped advisory lock per key serialises concurrent callers, so a burst of
 * parallel requests can't all pass the check before any of them is recorded.
 * Returns false (and records nothing) when the budget is already used up.
 */
export async function consume(key: string, l: Limit): Promise<boolean> {
  const allowed = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`rl:${key}`}, 0))`);
    const [{ n }] = await tx
      .select({ n: count() })
      .from(rateLimitEvents)
      .where(and(eq(rateLimitEvents.key, key), gt(rateLimitEvents.createdAt, new Date(Date.now() - l.windowSeconds * 1000))));
    if (n >= l.limit) return false;
    await tx.insert(rateLimitEvents).values({ key });
    return true;
  });
  // Opportunistic cleanup of old rows (~1% of calls).
  if (Math.random() < 0.01) {
    await db.delete(rateLimitEvents).where(lt(rateLimitEvents.createdAt, new Date(Date.now() - 86_400_000)));
  }
  return allowed;
}

/** Forget recorded attempts for `key` (e.g. after a successful login). */
export async function clear(key: string) {
  await db.delete(rateLimitEvents).where(eq(rateLimitEvents.key, key));
}
