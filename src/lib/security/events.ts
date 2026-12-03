import { db, schema } from "@/db";
import { clientInfo } from "./request";

export type SecurityEventType =
  | "login"
  | "login_failed"
  | "mfa_failed"
  | "logout"
  | "password_changed"
  | "mfa_enabled"
  | "mfa_disabled"
  | "recovery_code_used"
  | "sessions_revoked"
  | "channel_connected"
  | "channel_disconnected";

export async function logSecurityEvent(userId: string, type: SecurityEventType) {
  const { ip, userAgent } = await clientInfo();
  await db.insert(schema.securityEvents).values({ userId, type, ip, userAgent });
}
