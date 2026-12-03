import { timingSafeEqual } from "node:crypto";
import { runDuePosts } from "@/lib/publisher";

export const maxDuration = 300;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return false; // refuse weak or missing secrets
  const header = req.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Called every few minutes by a free scheduler (GitHub Actions, cron-job.org, Vercel Cron, or scripts/worker.ts).
async function handle(req: Request) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const results = await runDuePosts();
  return Response.json({ ok: true, processed: results.length, results });
}

export const GET = handle;
export const POST = handle;
