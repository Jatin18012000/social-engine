import Link from "next/link";
import { Suspense } from "react";
import { signupAllowed } from "@/lib/signup-policy";
import { AuthForm } from "@/components/auth-form";

export const metadata = { title: "Sign up" };

async function Signup() {
  if (!(await signupAllowed())) {
    return (
      <div className="card p-6 text-center">
        <h1 className="text-lg font-semibold">Sign-ups are closed</h1>
        <p className="mt-2 text-sm text-zinc-500">This server is private.</p>
        <Link href="/login" className="btn-primary mt-6">Sign in</Link>
      </div>
    );
  }
  return <AuthForm mode="signup" />;
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="card h-96 animate-pulse" />}>
      <Signup />
    </Suspense>
  );
}
