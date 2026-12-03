import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Platform } from "@/db/schema";

export type TargetView = {
  id: string;
  postId: string;
  status: "pending" | "published" | "failed";
  error: string | null;
  externalUrl: string | null;
  platform: Platform;
  channelName: string;
  channelId: string;
};

export async function loadTargets(postIds: string[]): Promise<Map<string, TargetView[]>> {
  const map = new Map<string, TargetView[]>();
  if (postIds.length === 0) return map;
  const rows = await db
    .select({
      id: schema.postTargets.id,
      postId: schema.postTargets.postId,
      status: schema.postTargets.status,
      error: schema.postTargets.error,
      externalUrl: schema.postTargets.externalUrl,
      platform: schema.channels.platform,
      channelName: schema.channels.displayName,
      channelId: schema.channels.id,
    })
    .from(schema.postTargets)
    .innerJoin(schema.channels, eq(schema.postTargets.channelId, schema.channels.id))
    .where(inArray(schema.postTargets.postId, postIds));
  for (const r of rows) map.set(r.postId, [...(map.get(r.postId) ?? []), r]);
  return map;
}
