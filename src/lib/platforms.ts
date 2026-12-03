// Client-safe platform metadata (no secrets, no Node imports).
import type { Platform } from "@/db/schema";

export type PlatformInfo = {
  id: Platform;
  name: string;
  charLimit: number;
  /** "credentials" = pasted token/app password; "oauth" = redirect flow */
  connect: "credentials" | "oauth";
  color: string;
  short: string;
  help: string;
};

export const PLATFORMS: Record<Platform, PlatformInfo> = {
  bluesky: {
    id: "bluesky",
    name: "Bluesky",
    charLimit: 300,
    connect: "credentials",
    color: "#1185fe",
    short: "BS",
    help: "Create an app password at bsky.app → Settings → Privacy and security → App passwords.",
  },
  mastodon: {
    id: "mastodon",
    name: "Mastodon",
    charLimit: 500,
    connect: "credentials",
    color: "#6364ff",
    short: "MA",
    help: "On your instance open Preferences → Development → New application with the write:statuses and read:accounts scopes, then copy “Your access token”.",
  },
  telegram: {
    id: "telegram",
    name: "Telegram",
    charLimit: 4096,
    connect: "credentials",
    color: "#229ed9",
    short: "TG",
    help: "Create a bot with @BotFather, add it as an admin of your channel, then enter the bot token and the channel (@name or numeric id).",
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    charLimit: 3000,
    connect: "oauth",
    color: "#0a66c2",
    short: "in",
    help: "Requires LINKEDIN_CLIENT_ID / LINKEDIN_CLIENT_SECRET from a free LinkedIn developer app.",
  },
  x: {
    id: "x",
    name: "X (Twitter)",
    charLimit: 280,
    connect: "oauth",
    color: "#111111",
    short: "X",
    help: "Requires X_CLIENT_ID / X_CLIENT_SECRET from developer.x.com. Check X's current API plan for posting limits.",
  },
};

export const PLATFORM_LIST = Object.values(PLATFORMS);

/** Characters as most platforms count them (grapheme clusters, URLs counted as-is). */
export function countChars(text: string): number {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)).length;
  }
  return [...text].length;
}
