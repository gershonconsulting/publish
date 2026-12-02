export const runtime = "edge";
/** GET /api/review-auth/signout?next=/review/<token> — v0.34.0: forget the reviewer's LinkedIn sign-in. */
import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/linkedin-auth";
import { safeNext } from "@/lib/review-access-model";
import { REVIEWER_COOKIE } from "@/lib/reviewer-session";

export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next")) || "/login";
  const res = NextResponse.redirect(`${appUrl()}${next}`);
  res.cookies.set(REVIEWER_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
