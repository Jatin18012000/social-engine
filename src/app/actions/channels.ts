"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import type { ChannelMeta, Platform } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { connectBluesky } from "@/lib/providers/bluesky";
import { connectMastodon } from "@/lib/providers/mastodon";
import { logSecurityEvent } from "@/lib/security/events";
import { consume, LIMITS } from "@/lib/security/rate-limit";
import { normalizePublicServer } from "@/lib/security/safe-fetch";
import { connectTelegram } from "@/lib/providers/telegram";
import type { FormState } from "./auth";

async function saveChannel(
  userId: string,
  platform: Platform,
  data: { accountId: string; displayName: string; avatarUrl?: string | null; token: string; meta: ChannelMeta },
) {
  const values = {
    displayName: data.displayName,
    avatarUrl: data.avatarUrl ?? null,
    accessToken: encrypt(data.token),
    refreshToken: null,
    tokenExpiresAt: null,
    meta: data.meta,
    lastError: null,
  };
  await db
    .insert(schema.channels)
    .values({ userId, platform, accountId: data.accountId, ...values })
    .onConflictDoUpdate({
      target: [schema.channels.userId, schema.channels.platform, schema.channels.accountId],
      set: values,
    });
}

export async function connectCredentials(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const platform = String(form.get("platform"));
  const f = (k: string) => String(form.get(k) ?? "").trim().slice(0, 500);
  if (!(await consume(`external:${user.id}`, LIMITS.external))) {
    return { error: "Too many requests. Wait a few minutes and try again." };
  }
  try {
    if (platform === "bluesky") {
      const pds = f("pds") ? normalizePublicServer(f("pds")) : undefined;
      const acc = await connectBluesky(f("identifier").replace(/^@/, ""), f("password"), pds);
      await saveChannel(user.id, "bluesky", {
        ...acc,
        token: f("password"),
        meta: { identifier: acc.identifier, instanceUrl: pds, profileUrl: acc.profileUrl },
      });
    } else if (platform === "mastodon") {
      const instanceUrl = normalizePublicServer(f("instance"));
      const acc = await connectMastodon(instanceUrl, f("token"));
      await saveChannel(user.id, "mastodon", {
        ...acc,
        token: f("token"),
        meta: { instanceUrl, profileUrl: acc.profileUrl },
      });
    } else if (platform === "telegram") {
      const acc = await connectTelegram(f("token"), f("chatId"));
      await saveChannel(user.id, "telegram", {
        ...acc,
        token: f("token"),
        meta: { chatId: acc.chatId, profileUrl: acc.profileUrl },
      });
    } else {
      return { error: "Unsupported platform" };
    }
  } catch (err) {
    const e = err as Error & { cause?: Error };
    const reason = e?.cause?.message ?? (err instanceof Error ? err.message : String(err));
    return { error: `Could not connect: ${reason.slice(0, 300)}` };
  }
  await logSecurityEvent(user.id, "channel_connected");
  revalidatePath("/channels");
  return { ok: "Connected" };
}

export async function disconnectChannel(form: FormData) {
  const user = await requireUser();
  await db
    .delete(schema.channels)
    .where(and(eq(schema.channels.id, String(form.get("id"))), eq(schema.channels.userId, user.id)));
  await logSecurityEvent(user.id, "channel_disconnected");
  revalidatePath("/channels");
}
