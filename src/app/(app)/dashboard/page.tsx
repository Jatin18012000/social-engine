import Link from "next/link";
import { and, asc, count, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { LocalTime } from "@/components/client";
import { EmptyState, PageHeader, PlatformIcon, StatusBadge } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadTargets } from "@/lib/queries";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const user = await requireUser();
  const { posts, channels } = schema;
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [byStatus, [{ value: channelCount }], [{ value: publishedThisMonth }], upcoming, recent] = await Promise.all([
    db.select({ status: posts.status, n: count() }).from(posts).where(eq(posts.userId, user.id)).groupBy(posts.status),
    db.select({ value: count() }).from(channels).where(eq(channels.userId, user.id)),
    db
      .select({ value: count() })
      .from(posts)
      .where(and(eq(posts.userId, user.id), inArray(posts.status, ["published", "partial"]), gte(posts.publishedAt, monthStart))),
    db
      .select()
      .from(posts)
      .where(and(eq(posts.userId, user.id), eq(posts.status, "scheduled")))
      .orderBy(asc(posts.scheduledAt))
      .limit(5),
    db
      .select()
      .from(posts)
      .where(and(eq(posts.userId, user.id), isNotNull(posts.publishedAt)))
      .orderBy(desc(posts.publishedAt))
      .limit(5),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?.n ?? 0;
  const targets = await loadTargets([...upcoming, ...recent].map((p) => p.id));

  const stats = [
    { label: "Scheduled", value: n("scheduled"), href: "/posts?status=scheduled" },
    { label: "Published this month", value: publishedThisMonth, href: "/posts?status=published" },
    { label: "Drafts", value: n("draft"), href: "/posts?status=draft" },
    { label: "Failed", value: n("failed") + n("partial"), href: "/posts?status=failed" },
    { label: "Channels", value: channelCount, href: "/channels" },
  ];

  return (
    <>
      <PageHeader
        title={`Hi, ${user.name.split(" ")[0]}`}
        description="Here's what's happening across your channels."
        action={<Link href="/compose" className="btn-primary">New post</Link>}
      />
      {channelCount === 0 && (
        <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
          Start by <Link href="/channels" className="font-semibold underline">connecting a channel</Link>. Bluesky,
          Mastodon and Telegram connect in seconds with no developer app.
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {stats.map((s) => (
          <Link key={s.label} href={s.href} className="card p-4 transition-colors hover:border-indigo-300">
            <p className="text-xs font-medium text-zinc-500">{s.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{s.value}</p>
          </Link>
        ))}
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <PostList title="Up next" posts={upcoming} targets={targets} empty="Nothing scheduled." when="scheduledAt" />
        <PostList title="Recently published" posts={recent} targets={targets} empty="Nothing published yet." when="publishedAt" />
      </div>
    </>
  );
}

function PostList({
  title,
  posts,
  targets,
  empty,
  when,
}: {
  title: string;
  posts: schema.Post[];
  targets: Awaited<ReturnType<typeof loadTargets>>;
  empty: string;
  when: "scheduledAt" | "publishedAt";
}) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-zinc-700">{title}</h2>
      {posts.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="card divide-y divide-zinc-100">
          {posts.map((p) => (
            <li key={p.id} className="flex items-start gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm">{p.content}</p>
                <div className="mt-2 flex items-center gap-2 text-xs text-zinc-500">
                  <StatusBadge status={p.status} />
                  {p[when] && <LocalTime iso={p[when]!.toISOString()} />}
                </div>
              </div>
              <div className="flex -space-x-1">
                {(targets.get(p.id) ?? []).map((t) => (
                  <PlatformIcon key={t.id} platform={t.platform} size={20} />
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
