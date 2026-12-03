// Short-lived signed ticket proving "password was correct" while the user enters their 2FA code.
import { createHmac, timingSafeEqual } from "node:crypto";
import { appSecret } from "../crypto";

const TTL_MS = 5 * 60_000;

function sign(data: string) {
  return createHmac("sha256", `mfa-ticket:${appSecret()}`).update(data).digest("base64url");
}

export function createMfaTicket(userId: string, passwordChangedAt: Date): string {
  const data = Buffer.from(JSON.stringify({ uid: userId, pca: passwordChangedAt.getTime(), exp: Date.now() + TTL_MS })).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function readMfaTicket(ticket: string | undefined): { uid: string; pca: number } | null {
  if (!ticket) return null;
  const [data, sig] = ticket.split(".");
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const t = JSON.parse(Buffer.from(data, "base64url").toString());
    if (typeof t.uid !== "string" || typeof t.exp !== "number" || t.exp < Date.now()) return null;
    return { uid: t.uid, pca: t.pca };
  } catch {
    return null;
  }
}

export const MFA_TICKET_MAX_AGE = TTL_MS / 1000;
