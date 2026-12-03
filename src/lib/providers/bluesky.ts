import { publicFetch } from "../security/safe-fetch";
import { safeHttpUrl } from "../security/urls";
import { readError, type ConnectedAccount, type Provider } from "./types";

const DEFAULT_PDS = "https://bsky.social";

/** The default PDS is trusted; a user-supplied one goes through the SSRF-safe fetch. */
function pdsFetch(pds: string, url: string, init?: RequestInit) {
  return pds === DEFAULT_PDS ? fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }) : publicFetch(url, init);
}

type Session = { did: string; handle: string; accessJwt: string };

async function createSession(pds: string, identifier: string, password: string): Promise<Session> {
  const res = await pdsFetch(pds, `${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) throw await readError(res);
  return res.json();
}

export async function connectBluesky(
  identifier: string,
  appPassword: string,
  pds = DEFAULT_PDS,
): Promise<ConnectedAccount & { identifier: string }> {
  const session = await createSession(pds, identifier, appPassword);
  let displayName = session.handle;
  let avatarUrl: string | null = null;
  const prof = await pdsFetch(
    pds,
    `${pds}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(session.did)}`,
    { headers: { authorization: `Bearer ${session.accessJwt}` } },
  );
  if (prof.ok) {
    const p = await prof.json();
    displayName = String(p.displayName || p.handle).slice(0, 200);
    avatarUrl = safeHttpUrl(p.avatar);
  }
  return {
    accountId: session.did,
    displayName,
    avatarUrl,
    identifier: session.handle,
    profileUrl: `https://bsky.app/profile/${encodeURIComponent(session.handle)}`,
  };
}

/** Rich-text facets for links and hashtags (byte offsets, as the protocol requires). */
export function buildFacets(text: string) {
  const enc = new TextEncoder();
  const byteIndex = (charIndex: number) => enc.encode(text.slice(0, charIndex)).length;
  const facets: object[] = [];

  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g)) {
    const start = m.index!;
    facets.push({
      index: { byteStart: byteIndex(start), byteEnd: byteIndex(start + m[0].length) },
      features: [{ $type: "app.bsky.richtext.facet#link", uri: m[0] }],
    });
  }
  for (const m of text.matchAll(/(^|\s)#([\p{L}\p{N}_]+)/gu)) {
    const start = m.index! + m[1].length;
    facets.push({
      index: { byteStart: byteIndex(start), byteEnd: byteIndex(start + 1 + m[2].length) },
      features: [{ $type: "app.bsky.richtext.facet#tag", tag: m[2] }],
    });
  }
  return facets;
}

export const bluesky: Provider = {
  async publish(channel, text) {
    const pds = channel.meta.instanceUrl || DEFAULT_PDS;
    const session = await createSession(pds, channel.meta.identifier || channel.accountId, channel.accessToken);
    const facets = buildFacets(text);
    const res = await pdsFetch(pds, `${pds}/xrpc/com.atproto.repo.createRecord`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${session.accessJwt}` },
      body: JSON.stringify({
        repo: session.did,
        collection: "app.bsky.feed.post",
        record: {
          $type: "app.bsky.feed.post",
          text,
          createdAt: new Date().toISOString(),
          ...(facets.length ? { facets } : {}),
        },
      }),
    });
    if (!res.ok) throw await readError(res);
    const { uri } = (await res.json()) as { uri: string };
    const rkey = uri.split("/").pop();
    return {
      externalId: uri,
      url: `https://bsky.app/profile/${encodeURIComponent(session.handle)}/post/${encodeURIComponent(rkey ?? "")}`,
    };
  },
};
