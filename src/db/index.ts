import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pgClient?: ReturnType<typeof postgres> };

// postgres() connects lazily, so a missing DATABASE_URL only fails on the first query.
// prepare:false keeps it compatible with poolers (Neon / Supabase / PgBouncer).
globalForDb.pgClient ??= postgres(
  process.env.DATABASE_URL ?? "postgres://localhost:5432/social_engine",
  { prepare: false, max: 5 },
);

export const db = drizzle({ client: globalForDb.pgClient, schema });
export { schema };
