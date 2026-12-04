"use server";

import { and, eq, inArray, notInArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { countChars, PLATFORMS } from "@/lib/platforms";
import { publishPost, setTargets } from "@/lib/publisher";
import { consume, LIMITS } from "@/lib/security/rate-limit";
import type { FormState } from "./auth";

const { posts, channels } = schema;

const postSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  content: z.string().trim().min(1, "Write something first").max(10000),
  channelIds: z.array(z.string().uuid()),
  scheduledAt: z.string().optional(),
  intent: z.enum(["draft", "schedule", "now"]),
});

function revalidateAll() {
  for (const p of ["/dashboard", "/posts", "/calendar"]) revalidatePath(p);
}

export async function savePost(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = postSchema.safeParse({
    id: form.get("id") ?? undefined,
    content: form.get("content"),
    channelIds: form.getAll("channelIds"),
    scheduledAt: form.get("scheduledAt") || undefined,
    intent: form.get("intent"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { id, content, channelIds, intent } = parsed.data;
  if (channelIds.length > 50) return { error: "Too many channels selected" };
  if (intent === "now" && !(await consume(`external:${user.id}`, LIMITS.external))) {
    return { error: "Too many publish requests. Wait a few minutes and try again." };
  }

  const owned = channelIds.length
    ? await db
        .select()
        .from(channels)
        .where(and(eq(channels.userId, user.id), inArray(channels.id, channelIds)))
    : [];
  if (intent !== "draft" && owned.length === 0) return { error: "Select at least one channel" };

  const length = countChars(content);
  const tooLong = owned.filter((c) => length > PLATFORMS[c.platform].charLimit);
  if (intent !== "draft" && tooLong.length) {
    return {
      error: `Too long for ${tooLong.map((c) => `${PLATFORMS[c.platform].name} (max ${PLATFORMS[c.platform].charLimit})`).join(", ")}`,
    };
  }

  let scheduledAt: Date | null = null;
  if (intent === "schedule") {
    scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null;
    if (!scheduledAt || Number.isNaN(scheduledAt.getTime())) return { error: "Pick a date and time" };
    if (scheduledAt.getTime() < Date.now() - 60_000) return { error: "That time is in the past" };
  }

  // "Publish now" saves as a draft and then claims it through publishPost, so it can't race the scheduler.
  const status = intent === "schedule" ? "scheduled" : "draft";
  let postId = id || "";
  if (postId) {
    const [existing] = await db
      .select()
      .from(posts)
      .where(and(eq(posts.id, postId), eq(posts.userId, user.id)));
    if (!existing) return { error: "Post not found" };
    // Conditional write: if the scheduler claimed the post since we read it, the edit is refused.
    const updated = await db
      .update(posts)
      .set({ content, status, scheduledAt, updatedAt: new Date() })
      .where(and(eq(posts.id, postId), eq(posts.userId, user.id), notInArray(posts.status, ["publishing", "published"])))
      .returning({ id: posts.id });
    if (updated.length === 0) return { error: "Published posts can't be edited" };
  } else {
    const [row] = await db
      .insert(posts)
      .values({ userId: user.id, content, status, scheduledAt })
      .returning({ id: posts.id });
    postId = row.id;
  }
  await setTargets(postId, owned.map((c) => c.id));

  if (intent === "now") {
    const r = await publishPost(postId);
    revalidateAll();
    if (!r) return { error: "This post is already being published." };
    if (r.status === "failed") return { error: "Publishing failed on every channel. See Posts for details." };
  }
  revalidateAll();
  redirect(intent === "draft" ? "/posts?status=draft" : intent === "schedule" ? "/calendar" : "/posts");
}

async function ownedPost(form: FormData) {
  const user = await requireUser();
  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, String(form.get("id"))), eq(posts.userId, user.id)));
  return post;
}

export async function deletePost(form: FormData) {
  const post = await ownedPost(form);
  if (post) await db.delete(posts).where(eq(posts.id, post.id));
  revalidateAll();
}

export async function unschedulePost(form: FormData) {
  const post = await ownedPost(form);
  if (post?.status === "scheduled") {
    await db
      .update(posts)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(posts.id, post.id), eq(posts.status, "scheduled")));
  }
  revalidateAll();
}

export async function retryPost(form: FormData) {
  const post = await ownedPost(form);
  if (post && (post.status === "failed" || post.status === "partial")) {
    if (await consume(`external:${post.userId}`, LIMITS.external)) await publishPost(post.id);
  }
  revalidateAll();
}

export async function duplicatePost(form: FormData) {
  const user = await requireUser();
  const post = await ownedPost(form);
  if (!post) return;
  const [row] = await db
    .insert(posts)
    .values({ userId: user.id, content: post.content, status: "draft" })
    .returning({ id: posts.id });
  const targets = await db.select().from(schema.postTargets).where(eq(schema.postTargets.postId, post.id));
  await setTargets(row.id, targets.map((t) => t.channelId));
  redirect(`/compose?id=${row.id}`);
}
