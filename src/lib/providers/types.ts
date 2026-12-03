import type { Channel } from "@/db/schema";

export type PublishResult = { externalId: string; url?: string };

export type TokenSet = {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Date | null;
};

export type ConnectedAccount = {
  accountId: string;
  displayName: string;
  avatarUrl?: string | null;
  profileUrl?: string;
};

/** A channel with its tokens already decrypted. */
export type LiveChannel = Omit<Channel, "accessToken" | "refreshToken"> & {
  accessToken: string;
  refreshToken: string | null;
};

export interface Provider {
  publish(channel: LiveChannel, text: string, opts: { idempotencyKey: string }): Promise<PublishResult>;
  /** Refresh an expiring OAuth token. Omit for platforms with non-expiring credentials. */
  refresh?(channel: LiveChannel): Promise<TokenSet>;
}

export class ProviderError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

export async function readError(res: Response): Promise<ProviderError> {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 500);
  } catch {}
  return new ProviderError(`HTTP ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
}
