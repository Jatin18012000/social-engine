"use server";

import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { createSession, destroySession, getCurrentUser } from "@/lib/auth";
import { decrypt, dummyPasswordHash, hashPassword, needsRehash, verifyPassword } from "@/lib/crypto";
import { logSecurityEvent } from "@/lib/security/events";
import { createMfaTicket, MFA_TICKET_MAX_AGE, readMfaTicket } from "@/lib/security/mfa-ticket";
import { clear, consume, LIMITS } from "@/lib/security/rate-limit";
import { clientInfo } from "@/lib/security/request";
import { hashRecoveryCode, verifyTotp } from "@/lib/security/totp";
import { MFA_COOKIE } from "@/lib/session";
import { signupAllowed, signupSchema } from "@/lib/signup-policy";

export type FormState = { error?: string; ok?: string } | undefined;

const GENERIC_LOGIN_ERROR = "Invalid email or password";
const LOCKED_ERROR = "Too many attempts. Wait 15 minutes and try again.";

export async function signup(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password, timezone } = parsed.data;
  const { ip } = await clientInfo();

  if (ip && !(await consume(`signup:ip:${ip}`, LIMITS.signupIp))) return { error: LOCKED_ERROR };
  if (!(await signupAllowed(email))) return { error: "Sign-ups are closed on this server." };
  if (password.toLowerCase().includes(email.split("@")[0]) && email.split("@")[0].length >= 4) {
    return { error: "Password must not contain your email address" };
  }

  const passwordHash = await hashPassword(password);
  const DUPLICATE = { error: "Could not create the account. Try signing in instead." };
  let userId: string;
  try {
    // Serialise sign-ups so two simultaneous "first user" requests can't both become owners.
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('signup', 0))`);
      if (!(await signupAllowed(email, tx))) return "closed" as const;
      const [existing] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
      if (existing) return "duplicate" as const;
      const [row] = await tx
        .insert(schema.users)
        .values({ name, email, passwordHash, timezone: timezone || "UTC" })
        .returning({ id: schema.users.id });
      return row.id;
    });
    if (result === "closed") return { error: "Sign-ups are closed on this server." };
    if (result === "duplicate") return DUPLICATE;
    userId = result;
  } catch (err) {
    if ((err as { code?: string })?.code === "23505" || (err as { cause?: { code?: string } })?.cause?.code === "23505") {
      return DUPLICATE; // unique_violation on email
    }
    throw err;
  }
  await createSession(userId);
  await logSecurityEvent(userId, "login");
  redirect("/dashboard");
}

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const { ip } = await clientInfo();
  // Every attempt is counted up front (atomically), so parallel requests can't exceed the budget.
  const pairKey = ip ? `login:pair:${email}:${ip}` : null;
  const budgets: [string, (typeof LIMITS)[keyof typeof LIMITS]][] = ip
    ? [
        [pairKey!, LIMITS.loginEmailIp],
        [`login:email:${email}`, LIMITS.loginEmail],
        [`login:ip:${ip}`, LIMITS.loginIp],
      ]
    : [[`login:email-noip:${email}`, LIMITS.loginEmailNoIp]];
  for (const [key, limit] of budgets) {
    if (!(await consume(key, limit))) return { error: LOCKED_ERROR };
  }

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Always run one scrypt verification so response time doesn't reveal whether the email exists.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !ok) {
    if (user) await logSecurityEvent(user.id, "login_failed");
    return { error: GENERIC_LOGIN_ERROR };
  }
  if (pairKey) await clear(pairKey);
  else await clear(`login:email-noip:${email}`);

  if (needsRehash(user.passwordHash)) {
    await db.update(schema.users).set({ passwordHash: await hashPassword(password) }).where(eq(schema.users.id, user.id));
  }

  if (user.totpEnabledAt) {
    (await cookies()).set(MFA_COOKIE, createMfaTicket(user.id, user.passwordChangedAt), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MFA_TICKET_MAX_AGE,
    });
    redirect("/login/verify");
  }

  await createSession(user.id);
  await logSecurityEvent(user.id, "login");
  redirect("/dashboard");
}

export async function verifyMfa(_prev: FormState, form: FormData): Promise<FormState> {
  const jar = await cookies();
  const ticket = readMfaTicket(jar.get(MFA_COOKIE)?.value);
  if (!ticket) return { error: "Your sign-in expired. Start again." };

  const key = `mfa:${ticket.uid}`;
  if (!(await consume(key, LIMITS.mfa))) return { error: LOCKED_ERROR };

  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, ticket.uid)).limit(1);
  if (!user || !user.totpEnabledAt || !user.totpSecret || user.passwordChangedAt.getTime() !== ticket.pca) {
    return { error: "Your sign-in expired. Start again." };
  }

  const code = String(form.get("code") ?? "").replace(/\s/g, "").slice(0, 32);
  let usedRecovery = false;
  const { users } = schema;
  let accepted = false;
  const step = verifyTotp(decrypt(user.totpSecret), code, user.totpLastStep);
  if (step !== null) {
    // Conditional write: only one request can advance past this step, so a code can't be replayed concurrently.
    const rows = await db
      .update(users)
      .set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))))
      .returning({ id: users.id });
    accepted = rows.length === 1;
  } else if (code.length >= 10) {
    const hashed = hashRecoveryCode(code);
    // Remove the code only if it's still there; the first request to do so wins.
    const rows = await db
      .update(users)
      .set({ recoveryCodes: sql`${users.recoveryCodes} - ${hashed}::text` })
      .where(and(eq(users.id, user.id), sql`jsonb_exists(${users.recoveryCodes}, ${hashed})`))
      .returning({ id: users.id });
    accepted = usedRecovery = rows.length === 1;
  }
  if (!accepted) {
    await logSecurityEvent(user.id, "mfa_failed");
    return { error: "That code is not valid." };
  }

  await clear(key);
  jar.delete({ name: MFA_COOKIE, path: "/" });
  await createSession(user.id);
  await logSecurityEvent(user.id, usedRecovery ? "recovery_code_used" : "login");
  redirect("/dashboard");
}

export async function logout() {
  const user = await getCurrentUser();
  if (user) await logSecurityEvent(user.id, "logout");
  await destroySession();
  redirect("/login");
}
