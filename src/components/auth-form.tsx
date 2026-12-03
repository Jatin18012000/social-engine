"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login, signup } from "@/app/actions/auth";
import { SubmitButton } from "./client";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [state, action] = useActionState(mode === "login" ? login : signup, undefined);

  return (
    <div className="card p-6">
      <h1 className="text-lg font-semibold">{mode === "login" ? "Sign in" : "Create your account"}</h1>
      <p className="mt-1 text-sm text-zinc-500">
        {mode === "login" ? "Welcome back." : "Free forever. Bring your own accounts."}
      </p>
      <form action={action} className="mt-6 space-y-4">
        {mode === "signup" && (
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input className="input" id="name" name="name" required autoComplete="name" />
          </div>
        )}
        <input
          type="hidden"
          name="timezone"
          defaultValue="UTC"
          ref={(el) => {
            if (el) el.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
          }}
        />
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" required autoComplete="email" />
        </div>
        <div>
          <label className="label" htmlFor="password">{mode === "signup" ? "Password (12+ characters)" : "Password"}</label>
          <input
            className="input"
            id="password"
            name="password"
            type="password"
            required
            minLength={mode === "signup" ? 12 : undefined}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
          />
        </div>
        {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        <SubmitButton className="btn-primary w-full" pendingText="Please wait…">
          {mode === "login" ? "Sign in" : "Create account"}
        </SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-zinc-500">
        {mode === "login" ? (
          <>No account? <Link href="/signup" className="font-medium text-indigo-600">Sign up</Link></>
        ) : (
          <>Already have an account? <Link href="/login" className="font-medium text-indigo-600">Sign in</Link></>
        )}
      </p>
    </div>
  );
}
