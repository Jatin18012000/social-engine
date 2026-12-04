import { timingSafeEqual } from "node:crypto";
import { runDuePosts } from "@/lib/publisher";

export const maxDuration = 300;

const MIN_SECRET_LENGTH = 32;

function misconfigured() {
  const secret = process.env.CRON_SECRET;
  return !secret || secret.length < MIN_SECRET_LENGTH;
}

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET!;
  const header = req.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Called every few minutes by a free scheduler (GitHub Actions, cron-job.org, Vercel Cron, or scripts/worker.ts).
async function handle(req: Request) {
  if (misconfigured()) {
    // Weak or missing secrets are refused, loudly, so it isn't mistaken for a wrong token.
    console.error(`[cron] CRON_SECRET is missing or shorter than ${MIN_SECRET_LENGTH} characters; refusing to run.`);
    return Response.json({ error: "server misconfigured: CRON_SECRET must be at least 32 characters" }, { status: 500 });
  }
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const results = await runDuePosts();
  return Response.json({ ok: true, processed: results.length, results });
}

export const GET = handle;
export const POST = handle;
