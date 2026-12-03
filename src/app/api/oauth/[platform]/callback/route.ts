import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { logSecurityEvent } from "@/lib/security/events";
import { exchangeCode, fetchProfile, type OAuthPlatform } from "@/lib/providers/oauth";

export async function GET(req: Request, ctx: RouteContext<"/api/oauth/[platform]/callback">) {
  const { platform } = await ctx.params;
  if (platform !== "linkedin" && platform !== "x") return new Response("Unknown platform", { status: 404 });
  const p = platform as OAuthPlatform;
  const back = (q: string) => NextResponse.redirect(new URL(`/channels?${q}`, req.url));

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));

  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get(`oauth_${p}`)?.value;
  jar.delete({ name: `oauth_${p}`, path: "/api/oauth" });
  if (url.searchParams.get("error")) return back(`error=${encodeURIComponent(url.searchParams.get("error")!)}`);

  let saved: { state: string; verifier: string; uid: string } | null = null;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {}
  const code = url.searchParams.get("code");
  if (!saved || !code || saved.uid !== user.id || saved.state !== url.searchParams.get("state")) {
    return back("error=invalid-state");
  }

  try {
    const tokens = await exchangeCode(p, code, saved.verifier);
    const profile = await fetchProfile(p, tokens.accessToken);
    const values = {
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl ?? null,
      accessToken: encrypt(tokens.accessToken),
      refreshToken: tokens.refreshToken ? encrypt(tokens.refreshToken) : null,
      tokenExpiresAt: tokens.expiresAt ?? null,
      meta: { profileUrl: profile.profileUrl },
      lastError: null,
    };
    await db
      .insert(schema.channels)
      .values({ userId: user.id, platform: p, accountId: profile.accountId, ...values })
      .onConflictDoUpdate({
        target: [schema.channels.userId, schema.channels.platform, schema.channels.accountId],
        set: values,
      });
    await logSecurityEvent(user.id, "channel_connected");
    return back(`connected=${p}`);
  } catch (err) {
    console.error(`${p} oauth failed`, err);
    return back("error=oauth-failed");
  }
}
