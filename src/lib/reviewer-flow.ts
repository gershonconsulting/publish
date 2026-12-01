/**
 * v0.34.0 — finishes a reviewer's "Sign in with LinkedIn" (state.mode === "reviewer"),
 * which comes back through the single registered callback /api/auth/linkedin/callback.
 * Sets the signed pub_reviewer cookie.
 */
import { NextResponse, type NextRequest } from "next/server";
import { connectRedirectUri, exchangeCode, fetchProfile } from "@/lib/linkedin-auth";
import { REVIEWER_COOKIE, REVIEWER_MAX_AGE, signReviewer } from "@/lib/reviewer-session";
import { safeNext, normEmail, type Identity } from "@/lib/review-access-model";

export async function finishReviewerSignIn(req: NextRequest, code: string, state: string, base: string): Promise<NextResponse> {
  let next: string | null = null;
  try { next = safeNext((JSON.parse(atob(state)) as { next?: string }).next); } catch { /* bad state */ }
  const back = (msg: string) => NextResponse.redirect(`${base}${next || "/login"}${next?.includes("?") ? "&" : "?"}signin_error=${encodeURIComponent(msg)}`);
  if (!next || req.cookies.get("li_rev_state")?.value !== state) return back("Sign-in expired. Please try again.");
  let who: Identity;
  try {
    const p = (await fetchProfile(await exchangeCode(code, connectRedirectUri()))) as Awaited<ReturnType<typeof fetchProfile>> & { email_verified?: boolean };
    // An unverified LinkedIn email is not used to match the company's reviewers.
    who = { sub: p.sub, name: p.name ?? null, picture: p.picture ?? null, email: p.email_verified === false ? null : normEmail(p.email) };
  } catch {
    return back("LinkedIn sign-in failed. Please try again.");
  }
  const res = NextResponse.redirect(`${base}${next}`);
  res.cookies.set(REVIEWER_COOKIE, await signReviewer(who, process.env.NEXTAUTH_SECRET || ""), {
    httpOnly: true, secure: base.startsWith("https://"), sameSite: "lax", path: "/", maxAge: REVIEWER_MAX_AGE,
  });
  res.cookies.set("li_rev_state", "", { path: "/", maxAge: 0 });
  // The sign-in is logged by the review page's first load (lib/review-access viewerOf):
  // this callback stays Prisma-free (cold Prisma on the edge = Error 1102, see v4.26.1).
  return res;
}
