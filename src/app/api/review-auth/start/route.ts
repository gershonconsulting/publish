export const runtime = "edge";
/**
 * GET /api/review-auth/start?next=/review/<token> — v0.34.0 "Sign in with LinkedIn"
 * for a client reviewer (Olivier 2026-12-01). Same LinkedIn app and the same single
 * registered redirect URL as the team sign-in (/api/auth/linkedin/callback); the state
 * says mode "reviewer" and where to come back. No Publish account is created.
 */
import { NextRequest, NextResponse } from "next/server";
import { appUrl, connectRedirectUri, LOGIN_SCOPES } from "@/lib/linkedin-auth";
import { safeNext } from "@/lib/review-access-model";

export async function GET(req: NextRequest) {
  const next = safeNext(req.nextUrl.searchParams.get("next"));
  const clientId = process.env.LINKEDIN_CLIENT_ID;
  if (!next) return NextResponse.json({ success: false, error: "Bad request" }, { status: 400 });
  if (!clientId) return NextResponse.json({ success: false, error: "LinkedIn sign-in is not configured." }, { status: 500 });
  const state = btoa(JSON.stringify({ mode: "reviewer", nonce: crypto.randomUUID(), next }));
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", connectRedirectUri());
  u.searchParams.set("state", state);
  u.searchParams.set("scope", LOGIN_SCOPES);
  const res = NextResponse.redirect(u.toString());
  res.cookies.set("li_rev_state", state, { httpOnly: true, secure: appUrl().startsWith("https://"), sameSite: "lax", path: "/", maxAge: 900 });
  return res;
}
