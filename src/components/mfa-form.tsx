"use client";

import Link from "next/link";
import { useActionState } from "react";
import { verifyMfa } from "@/app/actions/auth";
import { SubmitButton } from "./client";

export function MfaForm() {
  const [state, action] = useActionState(verifyMfa, undefined);
  return (
    <div className="card p-6">
      <h1 className="text-lg font-semibold">Two-factor authentication</h1>
      <p className="mt-1 text-sm text-zinc-500">Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
      <form action={action} className="mt-6 space-y-4">
        <div>
          <label className="label" htmlFor="code">Code</label>
          <input
            className="input text-center font-mono text-lg tracking-widest"
            id="code"
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={16}
          />
        </div>
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        <SubmitButton className="btn-primary w-full" pendingText="Checking…">Verify</SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-zinc-500">
        <Link href="/login" className="font-medium text-indigo-600">Back to sign in</Link>
      </p>
    </div>
  );
}
