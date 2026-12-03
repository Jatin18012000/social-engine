import { readError, type ConnectedAccount, type Provider } from "./types";

export function normalizeInstance(url: string): string {
  const u = new URL(url.includes("://") ? url : `https://${url}`);
  if (u.protocol !== "https:") throw new Error("Instance URL must use https");
  return u.origin;
}

export async function connectMastodon(instanceUrl: string, token: string): Promise<ConnectedAccount> {
  const res = await fetch(`${instanceUrl}/api/v1/accounts/verify_credentials`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await readError(res);
  const a = await res.json();
  return {
    accountId: String(a.id),
    displayName: a.display_name || `@${a.acct}`,
    avatarUrl: a.avatar ?? null,
    profileUrl: a.url,
  };
}

export const mastodon: Provider = {
  async publish(channel, text, { idempotencyKey }) {
    const res = await fetch(`${channel.meta.instanceUrl}/api/v1/statuses`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${channel.accessToken}`,
        "content-type": "application/json",
        "idempotency-key": idempotencyKey,
      },
      body: JSON.stringify({ status: text, visibility: "public" }),
    });
    if (!res.ok) throw await readError(res);
    const s = await res.json();
    return { externalId: String(s.id), url: s.url };
  },
};
