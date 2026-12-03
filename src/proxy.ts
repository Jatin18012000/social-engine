import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

const PUBLIC = ["/login", "/signup"];

// Optimistic auth check only; pages still verify the user against the database.
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const signedIn = (await verifySession(req.cookies.get(SESSION_COOKIE)?.value)) !== null;
  const isPublic = PUBLIC.some((p) => pathname.startsWith(p));
  if (!signedIn && !isPublic) return NextResponse.redirect(new URL("/login", req.url));
  if (signedIn && (isPublic || pathname === "/")) return NextResponse.redirect(new URL("/dashboard", req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico)$).*)"],
};
