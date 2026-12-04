import { count } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(200, "Password is too long");

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: passwordSchema,
  timezone: z.string().max(100).optional(),
});

/**
 * Signup is open only while there are no users yet (the first account is the owner),
 * unless ALLOW_SIGNUP=true. ALLOWED_EMAILS (comma separated) further restricts who may sign up.
 */
export async function signupAllowed(email?: string, executor: typeof db | Tx = db): Promise<boolean> {
  const allowList = (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (email && allowList.length && !allowList.includes(email)) return false;
  if (process.env.ALLOW_SIGNUP === "true") return true;
  const [{ n }] = await executor.select({ n: count() }).from(schema.users);
  return n === 0;
}
