"use client";

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import {
  changePassword,
  confirmTotp,
  deleteAccount,
  disableTotp,
  regenerateRecoveryCodes,
  startTotp,
} from "@/app/actions/settings";
import { SubmitButton } from "./client";

function Msg({ state }: { state?: { error?: string; ok?: string } }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.ok) return <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>;
  return null;
}

function Field({ label, name, type = "password", autoComplete, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type={type} autoComplete={autoComplete} required {...rest} />
    </div>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="max-w-sm space-y-3">
      <Field label="Current password" name="current" autoComplete="current-password" />
      <Field label="New password (12+ characters)" name="next" autoComplete="new-password" minLength={12} />
      <Field label="Confirm new password" name="confirm" autoComplete="new-password" minLength={12} />
      <Msg state={state} />
      <SubmitButton pendingText="Saving…">Change password</SubmitButton>
    </form>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-900">Save these recovery codes now</p>
      <p className="mt-1 text-xs text-amber-800">
        Each one works once if you lose your phone. They won&apos;t be shown again.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
    </div>
  );
}

export function EnableTotp() {
  const router = useRouter();
  const [setup, start] = useActionState(startTotp, undefined);
  const [done, confirm] = useActionState(confirmTotp, undefined);
  const current = done?.qr ? done : setup;

  if (done?.recoveryCodes) {
    return (
      <div className="space-y-3">
        <Msg state={done} />
        <RecoveryCodes codes={done.recoveryCodes} />
        <button type="button" className="btn-primary" onClick={() => router.refresh()}>
          I&apos;ve saved my recovery codes
        </button>
      </div>
    );
  }
  if (current?.qr) {
    return (
      <form action={confirm} className="max-w-sm space-y-3">
        <p className="text-sm text-zinc-600">
          Scan this with an authenticator app (Google Authenticator, 1Password, Authy…), then enter the 6-digit code.
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.qr} alt="Two-factor QR code" width={200} height={200} className="rounded-lg border border-zinc-200" />
        <p className="break-all text-xs text-zinc-500">
          Can&apos;t scan? Enter this key: <code className="font-mono">{current.secret}</code>
        </p>
        <Field label="6-digit code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} />
        <Msg state={done} />
        <SubmitButton pendingText="Checking…">Turn on</SubmitButton>
      </form>
    );
  }
  return (
    <form action={start} className="max-w-sm space-y-3">
      <Field label="Confirm your password" name="password" autoComplete="current-password" />
      <Msg state={setup} />
      <SubmitButton pendingText="Preparing…">Set up two-factor authentication</SubmitButton>
    </form>
  );
}

export function ManageTotp({ remaining }: { remaining: number }) {
  const [off, disable] = useActionState(disableTotp, undefined);
  const [regen, regenerate] = useActionState(regenerateRecoveryCodes, undefined);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <form action={regenerate} className="space-y-3">
        <p className="text-sm text-zinc-600">{remaining} unused recovery codes left.</p>
        <Field label="Password" name="password" autoComplete="current-password" id="regen-password" />
        <Msg state={regen} />
        {regen?.recoveryCodes && <RecoveryCodes codes={regen.recoveryCodes} />}
        <SubmitButton className="btn-secondary" pendingText="Generating…">New recovery codes</SubmitButton>
      </form>
      <form action={disable} className="space-y-3">
        <p className="text-sm text-zinc-600">Turning this off makes your account easier to take over.</p>
        <Field label="Password" name="password" autoComplete="current-password" id="off-password" />
        <Field label="Current 6-digit code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
        <Msg state={off} />
        <SubmitButton className="btn-danger border border-red-200" pendingText="Turning off…">Turn off 2FA</SubmitButton>
      </form>
    </div>
  );
}

export function DeleteAccountForm() {
  const [state, action] = useActionState(deleteAccount, undefined);
  return (
    <form action={action} className="max-w-sm space-y-3">
      <p className="text-sm text-zinc-600">
        Permanently deletes your account, connected channels and stored tokens, and all posts. Posts already published stay on the platforms.
      </p>
      <Field label="Password" name="password" autoComplete="current-password" id="delete-password" />
      <Field label='Type "DELETE"' name="confirm" type="text" autoComplete="off" />
      <Msg state={state} />
      <SubmitButton className="btn-danger border border-red-200" pendingText="Deleting…">Delete my account</SubmitButton>
    </form>
  );
}
