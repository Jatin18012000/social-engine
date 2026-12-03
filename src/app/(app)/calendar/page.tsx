import Link from "next/link";
import { and, eq, gte, lt, or } from "drizzle-orm";
import { addDays, addMonths, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { db, schema } from "@/db";
import { LocalTime } from "@/components/client";
import { PageHeader, PlatformIcon } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadTargets } from "@/lib/queries";

export const metadata = { title: "Calendar" };

const DOT: Record<string, string> = {
  draft: "border-zinc-300 bg-zinc-50",
  scheduled: "border-indigo-200 bg-indigo-50",
  publishing: "border-amber-200 bg-amber-50",
  published: "border-emerald-200 bg-emerald-50",
  partial: "border-orange-200 bg-orange-50",
  failed: "border-red-200 bg-red-50",
};

function dayKey(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const user = await requireUser();
  const { month } = await searchParams;
  const tz = user.timezone || "UTC";
  const today = dayKey(new Date(), tz);
  const base = typeof month === "string" && /^\d{4}-\d{2}$/.test(month) ? new Date(`${month}-01T12:00:00`) : new Date(`${today.slice(0, 7)}-01T12:00:00`);

  const gridStart = startOfWeek(startOfMonth(base), { weekStartsOn: 1 });
  const gridEnd = endOfWeek(endOfMonth(base), { weekStartsOn: 1 });
  const days: Date[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) days.push(d);

  // Query a slightly wider window so time-zone offsets never drop edge-day posts.
  const from = addDays(gridStart, -1);
  const to = addDays(gridEnd, 2);
  const { posts } = schema;
  const rows = await db
    .select()
    .from(posts)
    .where(
      and(
        eq(posts.userId, user.id),
        or(
          and(gte(posts.scheduledAt, from), lt(posts.scheduledAt, to)),
          and(gte(posts.publishedAt, from), lt(posts.publishedAt, to)),
        ),
      ),
    );
  const targets = await loadTargets(rows.map((r) => r.id));
  const byDay = new Map<string, typeof rows>();
  for (const p of rows) {
    const when = p.publishedAt ?? p.scheduledAt;
    if (!when) continue;
    const k = dayKey(when, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => (a.publishedAt ?? a.scheduledAt)!.getTime() - (b.publishedAt ?? b.scheduledAt)!.getTime());
  }

  const prev = format(addMonths(base, -1), "yyyy-MM");
  const next = format(addMonths(base, 1), "yyyy-MM");

  return (
    <>
      <PageHeader
        title={format(base, "MMMM yyyy")}
        description={`Times shown in your browser's time zone. Days grouped by ${tz}.`}
        action={
          <div className="flex items-center gap-2">
            <Link href={`/calendar?month=${prev}`} className="btn-secondary" aria-label="Previous month">←</Link>
            <Link href="/calendar" className="btn-secondary">Today</Link>
            <Link href={`/calendar?month=${next}`} className="btn-secondary" aria-label="Next month">→</Link>
            <Link href="/compose" className="btn-primary">New post</Link>
          </div>
        }
      />
      <div className="card overflow-hidden">
        <div className="grid grid-cols-7 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="px-3 py-2">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const key = format(d, "yyyy-MM-dd");
            const inMonth = d.getMonth() === base.getMonth();
            const list = byDay.get(key) ?? [];
            const isPast = key < today;
            return (
              <div
                key={key}
                className={`group min-h-32 border-b border-r border-zinc-100 p-2 ${inMonth ? "bg-white" : "bg-zinc-50/60"}`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${
                      key === today ? "bg-indigo-600 font-semibold text-white" : inMonth ? "text-zinc-700" : "text-zinc-400"
                    }`}
                  >
                    {d.getDate()}
                  </span>
                  {!isPast && (
                    <Link
                      href={`/compose?date=${key}`}
                      className="rounded px-1 text-xs text-indigo-600 opacity-0 transition group-hover:opacity-100"
                      aria-label={`New post on ${key}`}
                    >
                      + Add
                    </Link>
                  )}
                </div>
                <div className="space-y-1">
                  {list.map((p) => (
                    <Link
                      key={p.id}
                      href={p.status === "published" || p.status === "publishing" ? `/posts#${p.id}` : `/compose?id=${p.id}`}
                      className={`block rounded-md border px-1.5 py-1 text-xs hover:brightness-95 ${DOT[p.status]}`}
                    >
                      <div className="flex items-center gap-1">
                        {(targets.get(p.id) ?? []).slice(0, 3).map((t) => (
                          <PlatformIcon key={t.id} platform={t.platform} size={12} />
                        ))}
                        <span className="ml-auto text-[10px] text-zinc-500">
                          <LocalTime iso={(p.publishedAt ?? p.scheduledAt)!.toISOString()} format="time" />
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-zinc-700">{p.content}</p>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
