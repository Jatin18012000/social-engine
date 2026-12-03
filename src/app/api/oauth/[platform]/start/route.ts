import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import { authorizeUrl, isOAuthConfigured, pkcePair, type OAuthPlatform } from "@/lib/providers/oauth";

export async function GET(req: Request, ctx: RouteContext<"/api/oauth/[platform]/start">) {
  const { platform } = await ctx.params;
  if (platform !== "linkedin" && platform !== "x") return new Response("Unknown platform", { status: 404 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (!isOAuthConfigured(platform)) {
    return NextResponse.redirect(new URL(`/channels?error=${platform}-not-configured`, req.url));
  }
  const state = randomToken(24);
  const { verifier, challenge } = pkcePair();
  (await cookies()).set(`oauth_${platform}`, JSON.stringify({ state, verifier, uid: user.id }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/oauth",
    maxAge: 600,
  });
  return NextResponse.redirect(authorizeUrl(platform as OAuthPlatform, state, challenge));
}
