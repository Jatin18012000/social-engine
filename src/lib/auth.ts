import { createHash, randomBytes } from "node:crypto";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, ne } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "@/db";
import { clientInfo } from "./security/request";
import { looksLikeSessionToken, SESSION_COOKIE, SESSION_IDLE_TIMEOUT, SESSION_MAX_AGE } from "./session";

const { sessions, users } = schema;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/** Creates a new server-side session (fresh random token: no session fixation). */
export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const { ip, userAgent } = await clientInfo();
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    ip,
    userAgent,
    // Timestamps come from the app clock (not the DB default) so they compare consistently with
    // passwordChangedAt, which is also set by the app. Prevents clock skew from killing fresh sessions.
    createdAt: new Date(),
    lastSeenAt: new Date(),
    expiresAt: new Date(Date.now() + SESSION_MAX_AGE * 1000),
  });
  (await cookies()).set(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_MAX_AGE });
}

async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return looksLikeSessionToken(token) ? hashToken(token) : null;
}

export async function destroySession() {
  const id = await currentSessionId();
  if (id) await db.delete(sessions).where(eq(sessions.id, id));
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/" });
}

export const getSession = cache(async () => {
  const id = await currentSessionId();
  if (!id) return null;
  await io(); // session validity depends on the current time: always evaluate per request
  const idleCutoff = new Date(Date.now() - SESSION_IDLE_TIMEOUT * 1000);
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date()), gt(sessions.lastSeenAt, idleCutoff)))
    .limit(1);
  if (!row) return null;
  // Sessions created before the last password change are invalid.
  if (row.session.createdAt < row.user.passwordChangedAt) return null;
  if (Date.now() - row.session.lastSeenAt.getTime() > 5 * 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date() }).where(eq(sessions.id, id));
  }
  return row;
});

export const getCurrentUser = cache(async () => (await getSession())?.user ?? null);

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireSession() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/** Sign out everywhere except the current session. */
export async function revokeOtherSessions(userId: string) {
  const id = await currentSessionId();
  await db.delete(sessions).where(and(eq(sessions.userId, userId), id ? ne(sessions.id, id) : undefined));
}
