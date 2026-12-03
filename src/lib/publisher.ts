// Publishing engine. Used by the "Publish now" action, the cron route and scripts/worker.ts.
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Channel, PostStatus } from "@/db/schema";
import { decrypt, encrypt } from "./crypto";
import { providers } from "./providers";
import type { LiveChannel } from "./providers/types";

const { posts, postTargets, channels } = schema;

/** Re-queue posts stuck in "publishing" (e.g. a crashed run) after this long. */
const STUCK_AFTER_MINUTES = 15;

async function liveChannel(ch: Channel): Promise<LiveChannel> {
  let live: LiveChannel = {
    ...ch,
    accessToken: decrypt(ch.accessToken),
    refreshToken: ch.refreshToken ? decrypt(ch.refreshToken) : null,
  };
  const provider = providers[ch.platform];
  const expiresSoon = ch.tokenExpiresAt && ch.tokenExpiresAt.getTime() < Date.now() + 5 * 60_000;
  if (expiresSoon && provider.refresh) {
    const t = await provider.refresh(live);
    const refreshToken = t.refreshToken ?? live.refreshToken;
    await db
      .update(channels)
      .set({
        accessToken: encrypt(t.accessToken),
        refreshToken: refreshToken ? encrypt(refreshToken) : null,
        tokenExpiresAt: t.expiresAt ?? null,
        lastError: null,
      })
      .where(eq(channels.id, ch.id));
    live = { ...live, accessToken: t.accessToken, refreshToken, tokenExpiresAt: t.expiresAt ?? null };
  }
  return live;
}

export type PublishSummary = { postId: string; status: PostStatus; published: number; failed: number };

/** Publish every not-yet-published target of a post. Safe to call again to retry failures. */
export async function publishPost(postId: string): Promise<PublishSummary> {
  const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
  if (!post) throw new Error(`Post ${postId} not found`);

  await db.update(posts).set({ status: "publishing", updatedAt: new Date() }).where(eq(posts.id, postId));

  const rows = await db
    .select({ target: postTargets, channel: channels })
    .from(postTargets)
    .innerJoin(channels, eq(postTargets.channelId, channels.id))
    .where(and(eq(postTargets.postId, postId), ne(postTargets.status, "published")));

  await Promise.all(
    rows.map(async ({ target, channel }) => {
      try {
        const live = await liveChannel(channel);
        const result = await providers[channel.platform].publish(live, post.content, {
          idempotencyKey: target.id,
        });
        await db
          .update(postTargets)
          .set({
            status: "published",
            externalId: result.externalId,
            externalUrl: result.url ?? null,
            error: null,
            attempts: target.attempts + 1,
            publishedAt: new Date(),
          })
          .where(eq(postTargets.id, target.id));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await db
          .update(postTargets)
          .set({ status: "failed", error: message.slice(0, 1000), attempts: target.attempts + 1 })
          .where(eq(postTargets.id, target.id));
        await db.update(channels).set({ lastError: message.slice(0, 500) }).where(eq(channels.id, channel.id));
      }
    }),
  );

  const all = await db.select({ status: postTargets.status }).from(postTargets).where(eq(postTargets.postId, postId));
  const published = all.filter((t) => t.status === "published").length;
  const failed = all.length - published;
  const status: PostStatus =
    all.length === 0 ? "failed" : failed === 0 ? "published" : published === 0 ? "failed" : "partial";

  await db
    .update(posts)
    .set({ status, publishedAt: published > 0 ? new Date() : null, updatedAt: new Date() })
    .where(eq(posts.id, postId));

  return { postId, status, published, failed };
}

/**
 * Atomically claim due posts so concurrent schedulers never double-post.
 * Uses FOR UPDATE SKIP LOCKED.
 */
export async function claimDuePosts(limit = 20): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    UPDATE ${posts} SET status = 'publishing', updated_at = now()
    WHERE id IN (
      SELECT id FROM ${posts}
      WHERE (status = 'scheduled' AND scheduled_at <= now())
         OR (status = 'publishing' AND updated_at < now() - make_interval(mins => ${STUCK_AFTER_MINUTES}))
      ORDER BY scheduled_at NULLS FIRST
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `);
  return Array.from(rows, (r) => r.id);
}

export async function runDuePosts(limit = 20): Promise<PublishSummary[]> {
  const ids = await claimDuePosts(limit);
  const results: PublishSummary[] = [];
  for (const id of ids) {
    try {
      results.push(await publishPost(id));
    } catch (err) {
      console.error(`publish ${id} failed`, err);
      await db.update(posts).set({ status: "failed", updatedAt: new Date() }).where(eq(posts.id, id));
      results.push({ postId: id, status: "failed", published: 0, failed: 0 });
    }
  }
  return results;
}

/** Remove targets whose channels the user no longer selects. */
export async function setTargets(postId: string, channelIds: string[]) {
  const existing = await db.select().from(postTargets).where(eq(postTargets.postId, postId));
  const keep = new Set(channelIds);
  const remove = existing.filter((t) => !keep.has(t.channelId) && t.status !== "published").map((t) => t.id);
  if (remove.length) await db.delete(postTargets).where(inArray(postTargets.id, remove));
  const have = new Set(existing.map((t) => t.channelId));
  const add = channelIds.filter((id) => !have.has(id));
  if (add.length) await db.insert(postTargets).values(add.map((channelId) => ({ postId, channelId })));
}
