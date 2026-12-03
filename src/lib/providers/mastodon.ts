import { publicFetch } from "../security/safe-fetch";
import { safeHttpUrl } from "../security/urls";
import { readError, type ConnectedAccount, type Provider } from "./types";

export async function connectMastodon(instanceUrl: string, token: string): Promise<ConnectedAccount> {
  const res = await publicFetch(`${instanceUrl}/api/v1/accounts/verify_credentials`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw await readError(res);
  const a = await res.json();
  return {
    accountId: String(a.id),
    displayName: String(a.display_name || `@${a.acct}`).slice(0, 200),
    avatarUrl: safeHttpUrl(a.avatar),
    profileUrl: safeHttpUrl(a.url) ?? undefined,
  };
}

export const mastodon: Provider = {
  async publish(channel, text, { idempotencyKey }) {
    const res = await publicFetch(`${channel.meta.instanceUrl}/api/v1/statuses`, {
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
    return { externalId: String(s.id).slice(0, 200), url: safeHttpUrl(s.url) ?? undefined };
  },
};
