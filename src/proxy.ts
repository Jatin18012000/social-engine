import { NextResponse, type NextRequest } from "next/server";
import { looksLikeSessionToken, SESSION_COOKIE } from "@/lib/session";

const PUBLIC = ["/login", "/signup"];

// Optimistic check only: no session cookie -> go to /login. Every page and action
// still validates the session against the database (see lib/auth.ts).
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = looksLikeSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  const isPublic = PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!hasSession && !isPublic) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico)$).*)"],
};
