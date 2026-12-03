"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { createSession, destroySession, getCurrentUser } from "@/lib/auth";
import { decrypt, dummyPasswordHash, hashPassword, needsRehash, verifyPassword } from "@/lib/crypto";
import { logSecurityEvent } from "@/lib/security/events";
import { createMfaTicket, MFA_TICKET_MAX_AGE, readMfaTicket } from "@/lib/security/mfa-ticket";
import { clear, consume, hit, isLimited, LIMITS } from "@/lib/security/rate-limit";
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

  if (!(await consume(`signup:ip:${ip}`, LIMITS.signupIp))) return { error: LOCKED_ERROR };
  if (!(await signupAllowed(email))) return { error: "Sign-ups are closed on this server." };
  if (password.toLowerCase().includes(email.split("@")[0]) && email.split("@")[0].length >= 4) {
    return { error: "Password must not contain your email address" };
  }

  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (existing) return { error: "Could not create the account. Try signing in instead." };

  const [user] = await db
    .insert(schema.users)
    .values({ name, email, passwordHash: await hashPassword(password), timezone: timezone || "UTC" })
    .returning({ id: schema.users.id });
  await createSession(user.id);
  await logSecurityEvent(user.id, "login");
  redirect("/dashboard");
}

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const { ip } = await clientInfo();
  const emailKey = `login:email:${email}`;
  const pairKey = `login:pair:${email}:${ip}`;
  const ipKey = `login:ip:${ip}`;

  if (
    (await isLimited(pairKey, LIMITS.loginEmailIp)) ||
    (await isLimited(emailKey, LIMITS.loginEmail)) ||
    (await isLimited(ipKey, LIMITS.loginIp))
  ) {
    return { error: LOCKED_ERROR };
  }

  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Always run one scrypt verification so response time doesn't reveal whether the email exists.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyPasswordHash()));
  if (!user || !ok) {
    await hit(pairKey);
    await hit(emailKey);
    await hit(ipKey);
    if (user) await logSecurityEvent(user.id, "login_failed");
    return { error: GENERIC_LOGIN_ERROR };
  }
  await clear(pairKey);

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
  if (await isLimited(key, LIMITS.mfa)) return { error: LOCKED_ERROR };

  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, ticket.uid)).limit(1);
  if (!user || !user.totpEnabledAt || !user.totpSecret || user.passwordChangedAt.getTime() !== ticket.pca) {
    return { error: "Your sign-in expired. Start again." };
  }

  const code = String(form.get("code") ?? "").replace(/\s/g, "").slice(0, 32);
  let usedRecovery = false;
  const step = verifyTotp(decrypt(user.totpSecret), code, user.totpLastStep);
  if (step !== null) {
    await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
  } else {
    const hashed = hashRecoveryCode(code);
    if (code.length >= 10 && user.recoveryCodes.includes(hashed)) {
      usedRecovery = true;
      await db
        .update(schema.users)
        .set({ recoveryCodes: user.recoveryCodes.filter((c) => c !== hashed) })
        .where(eq(schema.users.id, user.id));
    } else {
      await hit(key);
      await logSecurityEvent(user.id, "mfa_failed");
      return { error: "That code is not valid." };
    }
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
