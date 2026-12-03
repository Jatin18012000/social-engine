import type { Platform } from "@/db/schema";
import type { Provider } from "./types";
import { bluesky } from "./bluesky";
import { mastodon } from "./mastodon";
import { telegram } from "./telegram";
import { linkedin, x } from "./oauth";

export const providers: Record<Platform, Provider> = { bluesky, mastodon, telegram, linkedin, x };
