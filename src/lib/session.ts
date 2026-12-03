// Edge-safe session constants (imported by proxy.ts). No Node-only imports here.

/** `__Host-` prefix (production) forces Secure, Path=/ and no Domain, so subdomains can't plant it. */
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-se_session" : "se_session";
export const MFA_COOKIE = process.env.NODE_ENV === "production" ? "__Host-se_mfa" : "se_mfa";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days absolute
export const SESSION_IDLE_TIMEOUT = 60 * 60 * 24 * 7; // 7 days without activity

/** Session tokens are 43 base64url chars (32 random bytes). */
export function looksLikeSessionToken(v: string | undefined): v is string {
  return !!v && /^[A-Za-z0-9_-]{43}$/.test(v);
}
