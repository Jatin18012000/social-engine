"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { db, schema } from "@/db";
import { createSession, destroySession, requireSession, requireUser, revokeOtherSessions } from "@/lib/auth";
import { decrypt, encrypt, hashPassword, verifyPassword } from "@/lib/crypto";
import { logSecurityEvent } from "@/lib/security/events";
import { consume, LIMITS } from "@/lib/security/rate-limit";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from "@/lib/security/totp";
import { passwordSchema } from "@/lib/signup-policy";
import type { FormState } from "./auth";

const { users, sessions } = schema;
const TOO_MANY = "Too many attempts. Wait 15 minutes and try again.";

async function checkPassword(userId: string, hash: string, password: FormDataEntryValue | null) {
  if (!(await consume(`sensitive:${userId}`, LIMITS.sensitive))) return TOO_MANY;
  if (!(await verifyPassword(String(password ?? "").slice(0, 200), hash))) return "Current password is incorrect";
  return null;
}

export async function changePassword(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const err = await checkPassword(user.id, user.passwordHash, form.get("current"));
  if (err) return { error: err };
  const parsed = passwordSchema.safeParse(form.get("next"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data !== form.get("confirm")) return { error: "New passwords don't match" };

  await db
    .update(users)
    .set({ passwordHash: await hashPassword(parsed.data), passwordChangedAt: new Date() })
    .where(eq(users.id, user.id));
  // Every existing session (including this one) predates the change and is now invalid; issue a fresh one.
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  await createSession(user.id);
  await logSecurityEvent(user.id, "password_changed");
  revalidatePath("/settings");
  return { ok: "Password changed. All other devices were signed out." };
}

export type TotpSetup = { error?: string; qr?: string; secret?: string; recoveryCodes?: string[]; ok?: string } | undefined;

/** Step 1: generate a secret (stored encrypted, not yet active) and return a QR code. */
export async function startTotp(_prev: TotpSetup, form: FormData): Promise<TotpSetup> {
  const user = await requireUser();
  if (user.totpEnabledAt) return { error: "Two-factor authentication is already on" };
  const err = await checkPassword(user.id, user.passwordHash, form.get("password"));
  if (err) return { error: err };
  const secret = generateTotpSecret();
  await db.update(users).set({ totpSecret: encrypt(secret), totpLastStep: null }).where(eq(users.id, user.id));
  const qr = await QRCode.toDataURL(otpauthUrl(secret, user.email), { margin: 1, width: 200 });
  return { qr, secret };
}

/** Step 2: confirm with a code from the app, then activate and hand out recovery codes once. */
export async function confirmTotp(_prev: TotpSetup, form: FormData): Promise<TotpSetup> {
  const user = await requireUser();
  if (user.totpEnabledAt || !user.totpSecret) return { error: "Start setup again" };
  if (!(await consume(`sensitive:${user.id}`, LIMITS.sensitive))) return { error: TOO_MANY };
  const secret = decrypt(user.totpSecret);
  const step = verifyTotp(secret, String(form.get("code") ?? "").replace(/\s/g, ""), null);
  if (step === null) {
    const qr = await QRCode.toDataURL(otpauthUrl(secret, user.email), { margin: 1, width: 200 });
    return { error: "That code is not valid. Check your phone's clock and try again.", qr, secret };
  }
  const codes = generateRecoveryCodes();
  await db
    .update(users)
    .set({ totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: codes.map(hashRecoveryCode) })
    .where(eq(users.id, user.id));
  await logSecurityEvent(user.id, "mfa_enabled");
  // No revalidatePath here: the page would re-render before the recovery codes are shown.
  // The client refreshes once the user confirms they saved them.
  return { recoveryCodes: codes, ok: "Two-factor authentication is on." };
}

export async function disableTotp(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.totpEnabledAt || !user.totpSecret) return { error: "Two-factor authentication is off" };
  const err = await checkPassword(user.id, user.passwordHash, form.get("password"));
  if (err) return { error: err };
  const step = verifyTotp(decrypt(user.totpSecret), String(form.get("code") ?? "").replace(/\s/g, ""), user.totpLastStep);
  if (step === null) return { error: "That code is not valid" };
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] })
    .where(eq(users.id, user.id));
  await logSecurityEvent(user.id, "mfa_disabled");
  revalidatePath("/settings");
  return { ok: "Two-factor authentication is off." };
}

export async function regenerateRecoveryCodes(_prev: TotpSetup, form: FormData): Promise<TotpSetup> {
  const user = await requireUser();
  if (!user.totpEnabledAt) return { error: "Turn on two-factor authentication first" };
  const err = await checkPassword(user.id, user.passwordHash, form.get("password"));
  if (err) return { error: err };
  const codes = generateRecoveryCodes();
  await db.update(users).set({ recoveryCodes: codes.map(hashRecoveryCode) }).where(eq(users.id, user.id));
  revalidatePath("/settings");
  return { recoveryCodes: codes, ok: "New recovery codes generated. The old ones no longer work." };
}

export async function revokeSession(form: FormData) {
  const { user } = await requireSession();
  await db.delete(sessions).where(and(eq(sessions.id, String(form.get("id"))), eq(sessions.userId, user.id)));
  await logSecurityEvent(user.id, "sessions_revoked");
  revalidatePath("/settings");
}

export async function signOutOtherDevices() {
  const user = await requireUser();
  await revokeOtherSessions(user.id);
  await logSecurityEvent(user.id, "sessions_revoked");
  revalidatePath("/settings");
}

export async function deleteAccount(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const err = await checkPassword(user.id, user.passwordHash, form.get("password"));
  if (err) return { error: err };
  if (String(form.get("confirm")) !== "DELETE") return { error: "Type DELETE to confirm" };
  await destroySession();
  // Cascades to sessions, channels (and their encrypted tokens), posts and events.
  await db.delete(users).where(eq(users.id, user.id));
  redirect("/signup");
}
