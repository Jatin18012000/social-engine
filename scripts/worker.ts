// Self-hosted scheduler: `npm run worker`. Checks for due posts every minute.
// Use this when running on your own server/VPS/Raspberry Pi instead of an external cron.
import { runDuePosts } from "../src/lib/publisher";

const INTERVAL_MS = Number(process.env.WORKER_INTERVAL_MS ?? 60_000);

async function tick() {
  try {
    const results = await runDuePosts();
    if (results.length) console.log(new Date().toISOString(), JSON.stringify(results));
  } catch (err) {
    console.error("worker tick failed", err);
  }
}

console.log(`Social Engine worker started (every ${INTERVAL_MS / 1000}s)`);
void tick();
setInterval(tick, INTERVAL_MS);
