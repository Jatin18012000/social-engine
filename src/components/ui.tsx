import type { Platform, PostStatus } from "@/db/schema";
import { PLATFORMS } from "@/lib/platforms";
import { safeHttpUrl } from "@/lib/security/urls";

const STATUS_STYLES: Record<PostStatus, string> = {
  draft: "bg-zinc-100 text-zinc-700",
  scheduled: "bg-indigo-50 text-indigo-700",
  publishing: "bg-amber-50 text-amber-700",
  published: "bg-emerald-50 text-emerald-700",
  partial: "bg-orange-50 text-orange-700",
  failed: "bg-red-50 text-red-700",
};

export function StatusBadge({ status }: { status: PostStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[status]}`}>
      {status}
    </span>
  );
}

export function PlatformIcon({ platform, size = 24 }: { platform: Platform; size?: number }) {
  const p = PLATFORMS[platform];
  return (
    <span
      title={p.name}
      className="inline-flex shrink-0 items-center justify-center rounded-md font-semibold text-white"
      style={{ background: p.color, width: size, height: size, fontSize: size * 0.42 }}
    >
      {p.short}
    </span>
  );
}

export function Avatar({ src: rawSrc, name, size = 32 }: { src?: string | null; name: string; size?: number }) {
  const src = safeHttpUrl(rawSrc);
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" referrerPolicy="no-referrer" width={size} height={size} className="rounded-full object-cover" style={{ width: size, height: size }} />;
  }
  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-600"
      style={{ width: size, height: size }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-zinc-500">{children}</div>}
    </div>
  );
}
