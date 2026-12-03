import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { disconnectChannel } from "@/app/actions/channels";
import { ConfirmButton } from "@/components/client";
import { ConnectCredentials } from "@/components/connect-forms";
import { Avatar, EmptyState, PageHeader, PlatformIcon } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { PLATFORMS } from "@/lib/platforms";
import { isOAuthConfigured } from "@/lib/providers/oauth";
import { safeHttpUrl } from "@/lib/security/urls";

export const metadata = { title: "Channels" };

export default async function ChannelsPage({ searchParams }: PageProps<"/channels">) {
  const user = await requireUser();
  const { error, connected } = await searchParams;
  const rows = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.userId, user.id))
    .orderBy(desc(schema.channels.createdAt));

  return (
    <>
      <PageHeader title="Channels" description="Connect the accounts you want to publish to." />
      {typeof error === "string" && (
        <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {error.endsWith("-not-configured")
            ? `${PLATFORMS[error.replace("-not-configured", "") as "x"]?.name ?? "This platform"} isn't configured. Add its client ID and secret to your environment variables.`
            : error === "invalid-state"
              ? "Connection failed: the sign-in link expired or was started from another session. Try again."
              : "Connection failed. Try again."}
        </p>
      )}
      {typeof connected === "string" && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">Channel connected.</p>
      )}

      <section className="mb-10">
        <h2 className="mb-3 text-sm font-semibold text-zinc-700">Connected ({rows.length})</h2>
        {rows.length === 0 ? (
          <EmptyState title="No channels connected yet.">Pick a platform below.</EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((c) => (
              <li key={c.id} className="card flex flex-col p-4">
                <div className="flex items-center gap-3">
                  <span className="relative">
                    <Avatar src={c.avatarUrl} name={c.displayName} size={40} />
                    <span className="absolute -bottom-1 -right-1"><PlatformIcon platform={c.platform} size={18} /></span>
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium">{c.displayName}</p>
                    <p className="text-xs text-zinc-500">{PLATFORMS[c.platform].name}</p>
                  </div>
                </div>
                {c.lastError && (
                  <p className="mt-3 line-clamp-2 rounded-md bg-red-50 px-2 py-1 text-xs text-red-700" title={c.lastError}>
                    Last error: {c.lastError}
                  </p>
                )}
                {c.tokenExpiresAt && !c.refreshToken && c.tokenExpiresAt < new Date() && (
                  <p className="mt-3 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">Token expired. Reconnect.</p>
                )}
                <div className="mt-4 flex items-center justify-between">
                  {safeHttpUrl(c.meta.profileUrl) ? (
                    <a href={safeHttpUrl(c.meta.profileUrl)!} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-600 hover:underline">
                      Open profile ↗
                    </a>
                  ) : <span />}
                  <form action={disconnectChannel}>
                    <input type="hidden" name="id" value={c.id} />
                    <ConfirmButton className="btn-danger px-2 py-1 text-xs" message="Disconnect this channel? Its pending posts will no longer publish there.">
                      Disconnect
                    </ConfirmButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-zinc-700">Add a channel</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {(["bluesky", "mastodon", "telegram"] as const).map((p) => (
            <ConnectCredentials key={p} platform={p} />
          ))}
          {(["linkedin", "x"] as const).map((p) => {
            const info = PLATFORMS[p];
            const ready = isOAuthConfigured(p);
            return (
              <div key={p} className="card p-5">
                <div className="flex items-center gap-3">
                  <PlatformIcon platform={p} size={32} />
                  <div>
                    <p className="font-medium">{info.name}</p>
                    <p className="text-xs text-zinc-500">Sign in with {info.name}</p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-zinc-500">{info.help}</p>
                {ready ? (
                  <a href={`/api/oauth/${p}/start`} className="btn-primary mt-4">Connect {info.name}</a>
                ) : (
                  <p className="mt-4 rounded-md bg-zinc-100 px-3 py-2 text-xs text-zinc-600">
                    Not configured. Set {p === "x" ? "X_CLIENT_ID / X_CLIENT_SECRET" : "LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET"} and
                    register the redirect URI <code className="font-mono">/api/oauth/{p}/callback</code>.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
