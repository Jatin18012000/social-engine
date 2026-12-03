"use client";

import { useActionState, useEffect, useRef } from "react";
import { connectCredentials } from "@/app/actions/channels";
import { PLATFORMS } from "@/lib/platforms";
import { SubmitButton } from "./client";
import { PlatformIcon } from "./ui";

const FIELDS = {
  bluesky: [
    { name: "identifier", label: "Handle or email", placeholder: "you.bsky.social" },
    { name: "password", label: "App password", placeholder: "xxxx-xxxx-xxxx-xxxx", type: "password" },
    { name: "pds", label: "PDS URL (optional)", placeholder: "https://bsky.social", optional: true },
  ],
  mastodon: [
    { name: "instance", label: "Instance", placeholder: "mastodon.social" },
    { name: "token", label: "Access token", placeholder: "Paste your access token", type: "password" },
  ],
  telegram: [
    { name: "token", label: "Bot token", placeholder: "123456:ABC-DEF…", type: "password" },
    { name: "chatId", label: "Channel", placeholder: "@mychannel or -100123…" },
  ],
} as const;

export function ConnectCredentials({ platform }: { platform: keyof typeof FIELDS }) {
  const [state, action] = useActionState(connectCredentials, undefined);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  const info = PLATFORMS[platform];

  return (
    <form ref={formRef} action={action} className="card p-5">
      <input type="hidden" name="platform" value={platform} />
      <div className="flex items-center gap-3">
        <PlatformIcon platform={platform} size={32} />
        <div>
          <p className="font-medium">{info.name}</p>
          <p className="text-xs text-zinc-500">No developer app needed</p>
        </div>
      </div>
      <p className="mt-3 text-sm text-zinc-500">{info.help}</p>
      <div className="mt-4 space-y-3">
        {FIELDS[platform].map((f) => (
          <div key={f.name}>
            <label className="label" htmlFor={`${platform}-${f.name}`}>{f.label}</label>
            <input
              id={`${platform}-${f.name}`}
              name={f.name}
              className="input"
              type={"type" in f ? f.type : "text"}
              placeholder={f.placeholder}
              required={!("optional" in f)}
              autoComplete="off"
            />
          </div>
        ))}
      </div>
      {state?.error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Connected.</p>}
      <SubmitButton className="btn-primary mt-4" pendingText="Connecting…">Connect {info.name}</SubmitButton>
    </form>
  );
}
