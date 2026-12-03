import Link from "next/link";
import { and, desc, eq, inArray, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { PostStatus } from "@/db/schema";
import { deletePost, duplicatePost, retryPost, unschedulePost } from "@/app/actions/posts";
import { ConfirmButton, LocalTime, SubmitButton } from "@/components/client";
import { EmptyState, PageHeader, PlatformIcon, StatusBadge } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadTargets } from "@/lib/queries";
import { safeHttpUrl } from "@/lib/security/urls";

export const metadata = { title: "Posts" };

const TABS: { key: string; label: string; statuses?: PostStatus[] }[] = [
  { key: "all", label: "All" },
  { key: "scheduled", label: "Scheduled", statuses: ["scheduled", "publishing"] },
  { key: "published", label: "Published", statuses: ["published", "partial"] },
  { key: "draft", label: "Drafts", statuses: ["draft"] },
  { key: "failed", label: "Failed", statuses: ["failed", "partial"] },
];

export default async function PostsPage({ searchParams }: PageProps<"/posts">) {
  const user = await requireUser();
  const { status } = await searchParams;
  const tab = TABS.find((t) => t.key === status) ?? TABS[0];
  const { posts } = schema;
  const where: SQL[] = [eq(posts.userId, user.id)];
  if (tab.statuses) where.push(inArray(posts.status, tab.statuses));
  const rows = await db.select().from(posts).where(and(...where)).orderBy(desc(posts.updatedAt)).limit(200);
  const targets = await loadTargets(rows.map((r) => r.id));

  return (
    <>
      <PageHeader title="Posts" action={<Link href="/compose" className="btn-primary">New post</Link>} />
      <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-zinc-200">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "all" ? "/posts" : `/posts?status=${t.key}`}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              t.key === tab.key ? "border-indigo-600 text-indigo-700" : "border-transparent text-zinc-500 hover:text-zinc-800"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title="No posts here yet.">
          <Link href="/compose" className="font-medium text-indigo-600">Write your first post</Link>
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {rows.map((p) => {
            const ts = targets.get(p.id) ?? [];
            const editable = !["published", "publishing"].includes(p.status);
            return (
              <li key={p.id} id={p.id} className="card p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <StatusBadge status={p.status} />
                  {p.publishedAt ? (
                    <span>Published <LocalTime iso={p.publishedAt.toISOString()} /></span>
                  ) : p.scheduledAt ? (
                    <span>Scheduled for <LocalTime iso={p.scheduledAt.toISOString()} /></span>
                  ) : (
                    <span>Edited <LocalTime iso={p.updatedAt.toISOString()} /></span>
                  )}
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm">{p.content}</p>
                {ts.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {ts.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-center gap-2 text-xs">
                        <PlatformIcon platform={t.platform} size={16} />
                        <span className="font-medium text-zinc-700">{t.channelName}</span>
                        {t.status === "published" && safeHttpUrl(t.externalUrl) ? (
                          <a href={safeHttpUrl(t.externalUrl)!} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">
                            View post ↗
                          </a>
                        ) : t.status === "failed" ? (
                          <span className="text-red-600" title={t.error ?? ""}>Failed: {t.error?.slice(0, 140)}</span>
                        ) : (
                          <span className="text-zinc-400">{t.status}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex flex-wrap gap-1 border-t border-zinc-100 pt-3">
                  {editable && <Link href={`/compose?id=${p.id}`} className="btn-ghost px-2.5 py-1.5">Edit</Link>}
                  {p.status === "scheduled" && (
                    <form action={unschedulePost}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className="btn-ghost px-2.5 py-1.5">Unschedule</SubmitButton>
                    </form>
                  )}
                  {(p.status === "failed" || p.status === "partial") && (
                    <form action={retryPost}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className="btn-ghost px-2.5 py-1.5" pendingText="Retrying…">Retry failed</SubmitButton>
                    </form>
                  )}
                  <form action={duplicatePost}>
                    <input type="hidden" name="id" value={p.id} />
                    <SubmitButton className="btn-ghost px-2.5 py-1.5">Duplicate</SubmitButton>
                  </form>
                  <form action={deletePost} className="ml-auto">
                    <input type="hidden" name="id" value={p.id} />
                    <ConfirmButton
                      className="btn-danger px-2.5 py-1.5"
                      message={p.status === "published" ? "Delete from Social Engine? (It stays live on the platforms.)" : "Delete this post?"}
                    >
                      Delete
                    </ConfirmButton>
                  </form>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
