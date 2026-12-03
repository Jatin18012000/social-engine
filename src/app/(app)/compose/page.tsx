import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { Composer } from "@/components/composer";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Compose" };

export default async function ComposePage({ searchParams }: PageProps<"/compose">) {
  const user = await requireUser();
  const { id, date } = await searchParams;
  const channels = await db
    .select({
      id: schema.channels.id,
      platform: schema.channels.platform,
      displayName: schema.channels.displayName,
      avatarUrl: schema.channels.avatarUrl,
    })
    .from(schema.channels)
    .where(eq(schema.channels.userId, user.id));

  let post: { id: string; content: string; scheduledAt: string | null; channelIds: string[] } | null = null;
  if (typeof id === "string") {
    const [row] = await db
      .select()
      .from(schema.posts)
      .where(and(eq(schema.posts.id, id), eq(schema.posts.userId, user.id)));
    if (!row) notFound();
    const targets = await db
      .select({ channelId: schema.postTargets.channelId })
      .from(schema.postTargets)
      .where(eq(schema.postTargets.postId, id));
    post = {
      id: row.id,
      content: row.content,
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
      channelIds: targets.map((t) => t.channelId),
    };
  }

  return (
    <>
      <PageHeader
        title={post ? "Edit post" : "Create post"}
        description="Write once, adapt per platform, publish now or schedule for later."
      />
      {channels.length === 0 ? (
        <div className="card p-6 text-sm">
          You have no channels yet.{" "}
          <Link href="/channels" className="font-semibold text-indigo-600">Connect one</Link> to start posting. You can
          still save drafts below.
        </div>
      ) : null}
      <Composer channels={channels} post={post} initialDate={typeof date === "string" ? date : undefined} />
    </>
  );
}
