// OAuth 2.0 platforms: LinkedIn and X. Both use free developer apps.
import { createHash } from "node:crypto";
import { randomToken } from "../crypto";
import { safeHttpUrl } from "../security/urls";
import { readError, type ConnectedAccount, type Provider, type TokenSet } from "./types";

export type OAuthPlatform = "linkedin" | "x";

const tfetch = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });

export function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function redirectUri(p: OAuthPlatform) {
  return `${appUrl()}/api/oauth/${p}/callback`;
}

function creds(p: OAuthPlatform) {
  const id = process.env[p === "x" ? "X_CLIENT_ID" : "LINKEDIN_CLIENT_ID"];
  const secret = process.env[p === "x" ? "X_CLIENT_SECRET" : "LINKEDIN_CLIENT_SECRET"];
  return id && secret ? { id, secret } : null;
}

export function isOAuthConfigured(p: OAuthPlatform) {
  return creds(p) !== null;
}

export function pkcePair() {
  const verifier = randomToken(48);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function authorizeUrl(p: OAuthPlatform, state: string, challenge: string): string {
  const c = creds(p);
  if (!c) throw new Error(`${p} OAuth is not configured`);
  if (p === "linkedin") {
    const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
    u.search = new URLSearchParams({
      response_type: "code",
      client_id: c.id,
      redirect_uri: redirectUri(p),
      state,
      scope: "openid profile w_member_social",
    }).toString();
    return u.toString();
  }
  const u = new URL("https://x.com/i/oauth2/authorize");
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: c.id,
    redirect_uri: redirectUri(p),
    state,
    scope: "tweet.read tweet.write users.read offline.access",
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  return u.toString();
}

function toTokenSet(j: { access_token: string; refresh_token?: string; expires_in?: number }): TokenSet {
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token ?? null,
    expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000) : null,
  };
}

async function tokenRequest(p: OAuthPlatform, params: Record<string, string>): Promise<TokenSet> {
  const c = creds(p);
  if (!c) throw new Error(`${p} OAuth is not configured`);
  const url = p === "x" ? "https://api.x.com/2/oauth2/token" : "https://www.linkedin.com/oauth/v2/accessToken";
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  const body = new URLSearchParams(params);
  if (p === "x") {
    headers.authorization = `Basic ${Buffer.from(`${c.id}:${c.secret}`).toString("base64")}`;
    body.set("client_id", c.id);
  } else {
    body.set("client_id", c.id);
    body.set("client_secret", c.secret);
  }
  const res = await tfetch(url, { method: "POST", headers, body });
  if (!res.ok) throw await readError(res);
  return toTokenSet(await res.json());
}

export function exchangeCode(p: OAuthPlatform, code: string, verifier: string) {
  return tokenRequest(p, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(p),
    ...(p === "x" ? { code_verifier: verifier } : {}),
  });
}

export async function fetchProfile(p: OAuthPlatform, accessToken: string): Promise<ConnectedAccount> {
  const auth = { authorization: `Bearer ${accessToken}` };
  if (p === "linkedin") {
    const res = await tfetch("https://api.linkedin.com/v2/userinfo", { headers: auth });
    if (!res.ok) throw await readError(res);
    const u = await res.json();
    return { accountId: String(u.sub), displayName: String(u.name ?? "LinkedIn member").slice(0, 200), avatarUrl: safeHttpUrl(u.picture) };
  }
  const res = await tfetch("https://api.x.com/2/users/me?user.fields=profile_image_url", { headers: auth });
  if (!res.ok) throw await readError(res);
  const { data } = await res.json();
  return {
    accountId: data.id,
    displayName: `${data.name} (@${data.username})`.slice(0, 200),
    avatarUrl: safeHttpUrl(data.profile_image_url),
    profileUrl: `https://x.com/${encodeURIComponent(data.username)}`,
  };
}

export const linkedin: Provider = {
  async publish(channel, text) {
    const res = await tfetch("https://api.linkedin.com/v2/ugcPosts", {
      method: "POST",
      headers: {
        authorization: `Bearer ${channel.accessToken}`,
        "content-type": "application/json",
        "x-restli-protocol-version": "2.0.0",
      },
      body: JSON.stringify({
        author: `urn:li:person:${channel.accountId}`,
        lifecycleState: "PUBLISHED",
        specificContent: {
          "com.linkedin.ugc.ShareContent": {
            shareCommentary: { text },
            shareMediaCategory: "NONE",
          },
        },
        visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
      }),
    });
    if (!res.ok) throw await readError(res);
    const urn = res.headers.get("x-restli-id") || (await res.json().catch(() => ({}))).id || "";
    return { externalId: urn, url: urn ? `https://www.linkedin.com/feed/update/${encodeURIComponent(urn)}/` : undefined };
  },
  async refresh(channel) {
    if (!channel.refreshToken) throw new Error("LinkedIn token expired; reconnect the channel");
    return tokenRequest("linkedin", { grant_type: "refresh_token", refresh_token: channel.refreshToken });
  },
};

export const x: Provider = {
  async publish(channel, text) {
    const res = await tfetch("https://api.x.com/2/tweets", {
      method: "POST",
      headers: { authorization: `Bearer ${channel.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) throw await readError(res);
    const { data } = await res.json();
    const base = channel.meta.profileUrl || "https://x.com/i/web";
    return { externalId: String(data.id), url: `${base}/status/${encodeURIComponent(data.id)}` };
  },
  async refresh(channel) {
    if (!channel.refreshToken) throw new Error("X token expired; reconnect the channel");
    return tokenRequest("x", { grant_type: "refresh_token", refresh_token: channel.refreshToken });
  },
};
