"use client";

import { useActionState, useMemo, useState, useSyncExternalStore } from "react";
import { savePost } from "@/app/actions/posts";
import type { Platform } from "@/db/schema";
import { countChars, PLATFORMS } from "@/lib/platforms";
import { Avatar, PlatformIcon } from "./ui";

type ChannelOption = { id: string; platform: Platform; displayName: string; avatarUrl: string | null };

const noopSubscribe = () => () => {};

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultSlot(date?: string) {
  const d = date ? new Date(`${date}T09:00`) : new Date(Date.now() + 60 * 60_000);
  if (!date) d.setMinutes(0, 0, 0);
  return toLocalInput(d);
}

export function Composer({
  channels,
  post,
  initialDate,
}: {
  channels: ChannelOption[];
  post: { id: string; content: string; scheduledAt: string | null; channelIds: string[] } | null;
  initialDate?: string;
}) {
  const [state, action, pending] = useActionState(savePost, undefined);
  const [content, setContent] = useState(post?.content ?? "");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(post?.channelIds ?? (channels.length === 1 ? [channels[0].id] : [])),
  );
  // Default time depends on the browser's clock/time zone, so compute it only on the client.
  const defaultTime = useSyncExternalStore(
    noopSubscribe,
    () => (post?.scheduledAt ? toLocalInput(new Date(post.scheduledAt)) : defaultSlot(initialDate)),
    () => "",
  );
  const tz = useSyncExternalStore(noopSubscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => "");
  const [edited, setEdited] = useState<string | null>(null);
  const localTime = edited ?? defaultTime;

  const length = countChars(content);
  const selectedChannels = channels.filter((c) => selected.has(c.id));
  const platforms = useMemo(() => [...new Set(selectedChannels.map((c) => c.platform))], [selectedChannels]);
  const overLimit = platforms.filter((p) => length > PLATFORMS[p].charLimit);
  const isoTime = localTime ? new Date(localTime).toISOString() : "";

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <input type="hidden" name="id" value={post?.id ?? ""} />
      {[...selected].map((id) => (
        <input key={id} type="hidden" name="channelIds" value={id} />
      ))}
      <input type="hidden" name="scheduledAt" value={isoTime} />

      <div className="space-y-6">
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold">Channels</h2>
          {channels.length === 0 ? (
            <p className="text-sm text-zinc-500">No channels connected.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {channels.map((c) => {
                const on = selected.has(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggle(c.id)}
                    aria-pressed={on}
                    className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition ${
                      on ? "border-indigo-500 bg-indigo-50 text-indigo-900" : "border-zinc-200 bg-white text-zinc-500 opacity-70 hover:opacity-100"
                    }`}
                  >
                    <span className="relative">
                      <Avatar src={c.avatarUrl} name={c.displayName} size={26} />
                      <span className="absolute -bottom-1 -right-1">
                        <PlatformIcon platform={c.platform} size={14} />
                      </span>
                    </span>
                    <span className="max-w-40 truncate">{c.displayName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="card p-5">
          <label htmlFor="content" className="mb-3 block text-sm font-semibold">Post</label>
          <textarea
            id="content"
            name="content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={10}
            placeholder="What do you want to share?"
            className="input resize-y text-base leading-relaxed"
          />
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-zinc-500 tabular-nums">{length} characters</span>
            {platforms.map((p) => {
              const limit = PLATFORMS[p].charLimit;
              const over = length > limit;
              return (
                <span
                  key={p}
                  className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 tabular-nums ${over ? "bg-red-50 text-red-700" : "bg-zinc-100 text-zinc-600"}`}
                >
                  <PlatformIcon platform={p} size={14} />
                  {limit - length}
                </span>
              );
            })}
          </div>
          {overLimit.length > 0 && (
            <p className="mt-3 text-sm text-red-600">
              Too long for {overLimit.map((p) => PLATFORMS[p].name).join(", ")}. Shorten it or deselect those channels.
            </p>
          )}
        </section>
      </div>

      <aside className="space-y-6">
        <section className="card space-y-4 p-5">
          <h2 className="text-sm font-semibold">Publish</h2>
          <div>
            <label htmlFor="when" className="label">Schedule for</label>
            <input
              id="when"
              type="datetime-local"
              className="input"
              value={localTime}
              onChange={(e) => setEdited(e.target.value)}
            />
            <p className="mt-1 text-xs text-zinc-500">Your time zone: {tz}</p>
          </div>
          {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              name="intent"
              value="schedule"
              disabled={pending || overLimit.length > 0 || selected.size === 0}
              className="btn-primary"
            >
              Schedule
            </button>
            <button
              type="submit"
              name="intent"
              value="now"
              disabled={pending || overLimit.length > 0 || selected.size === 0}
              className="btn-secondary"
            >
              Publish now
            </button>
            <button type="submit" name="intent" value="draft" disabled={pending} className="btn-ghost">
              Save as draft
            </button>
          </div>
          {pending && <p className="text-xs text-zinc-500">Working…</p>}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold">Preview</h2>
          {selectedChannels.length === 0 ? (
            <p className="text-sm text-zinc-500">Select a channel to preview.</p>
          ) : (
            <div className="space-y-3">
              {selectedChannels.map((c) => (
                <div key={c.id} className="rounded-lg border border-zinc-200 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <Avatar src={c.avatarUrl} name={c.displayName} size={24} />
                    <span className="truncate text-sm font-medium">{c.displayName}</span>
                    <span className="ml-auto"><PlatformIcon platform={c.platform} size={16} /></span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm text-zinc-700">
                    {content || <span className="text-zinc-400">Your post will appear here.</span>}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </aside>
    </form>
  );
}
