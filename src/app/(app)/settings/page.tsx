import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { revokeSession, signOutOtherDevices } from "@/app/actions/settings";
import { LocalTime, SubmitButton } from "@/components/client";
import { ChangePasswordForm, DeleteAccountForm, EnableTotp, ManageTotp } from "@/components/settings-forms";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/auth";

export const metadata = { title: "Settings" };

const EVENT_LABELS: Record<string, string> = {
  login: "Signed in",
  login_failed: "Failed sign-in attempt",
  mfa_failed: "Wrong two-factor code",
  logout: "Signed out",
  password_changed: "Password changed",
  mfa_enabled: "Two-factor turned on",
  mfa_disabled: "Two-factor turned off",
  recovery_code_used: "Signed in with a recovery code",
  sessions_revoked: "Signed out other devices",
  channel_connected: "Channel connected",
  channel_disconnected: "Channel disconnected",
};

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="card p-6">
      <h2 className="font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export default async function SettingsPage() {
  const { user, session } = await requireSession();
  const [activeSessions, events] = await Promise.all([
    db.select().from(schema.sessions).where(eq(schema.sessions.userId, user.id)).orderBy(desc(schema.sessions.lastSeenAt)),
    db
      .select()
      .from(schema.securityEvents)
      .where(eq(schema.securityEvents.userId, user.id))
      .orderBy(desc(schema.securityEvents.createdAt))
      .limit(20),
  ]);
  const valid = activeSessions.filter((s) => s.createdAt >= user.passwordChangedAt && s.expiresAt > new Date());

  return (
    <>
      <PageHeader title="Settings" description="Account security." />
      <div className="space-y-6">
        <Section
          title="Two-factor authentication"
          description={
            user.totpEnabledAt
              ? "On. Signing in needs your password and a code from your authenticator app."
              : "Strongly recommended: your connected social accounts are only as safe as this login."
          }
        >
          {user.totpEnabledAt ? <ManageTotp remaining={user.recoveryCodes.length} /> : <EnableTotp />}
        </Section>

        <Section title="Password">
          <ChangePasswordForm />
        </Section>

        <Section title="Where you're signed in" description="Sign out any device you don't recognise.">
          <ul className="divide-y divide-zinc-100">
            {valid.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {device(s.userAgent)} {s.id === session.id && <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">This device</span>}
                  </p>
                  <p className="text-xs text-zinc-500">
                    IP {s.ip ?? "unknown"} · last active <LocalTime iso={s.lastSeenAt.toISOString()} />
                  </p>
                </div>
                {s.id !== session.id && (
                  <form action={revokeSession}>
                    <input type="hidden" name="id" value={s.id} />
                    <SubmitButton className="btn-danger px-2 py-1 text-xs">Sign out</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {valid.length > 1 && (
            <form action={signOutOtherDevices} className="mt-3">
              <SubmitButton className="btn-secondary">Sign out all other devices</SubmitButton>
            </form>
          )}
        </Section>

        <Section title="Recent security activity">
          <ul className="space-y-2 text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-x-3 text-zinc-700">
                <span className={e.type.includes("failed") ? "font-medium text-red-700" : "font-medium"}>
                  {EVENT_LABELS[e.type] ?? e.type}
                </span>
                <span className="text-zinc-500">
                  <LocalTime iso={e.createdAt.toISOString()} /> · {device(e.userAgent)} · IP {e.ip ?? "unknown"}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Delete account">
          <DeleteAccountForm />
        </Section>
      </div>
    </>
  );
}
