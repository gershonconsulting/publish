/**
 * The front door of Publish (publish.gershon.ai) — an INTERNAL Gershon platform.
 *
 * Three-platform split, phase 1 (2026-10-26, see THREE-PLATFORM-SPLIT.md):
 * Publish and Social Tracking are for the Gershon team only. Being signed in
 * is not enough: the account must belong to the primary (Gershon Consulting)
 * workspace. A client who is an admin of their own Social workspace is refused
 * here, on pages AND on the API — hiding the menu is not a control.
 *
 * Open without a session:
 *   - sign-in (/login, /api/auth/*)
 *   - /review/ (token / secret in the URL or route is the access)
 *   - /connect/ (token / secret in the URL or route is the access)
 *   - /api/review/ (token / secret in the URL or route is the access)
 *   - /api/media/ (token / secret in the URL or route is the access)
 *   - /api/connect/ (token / secret in the URL or route is the access)
 *   - /x-connect/ + /api/x-connect/ (v0.8.1: a client connects its own X account; gx_ token in the URL)
 *   - /api/publishing/oauth/x/callback (v0.10.1: where x.com sends the client back
 *     after "Allow". The client has no Gershon session; the single-use OAuth
 *     state minted by /api/x-connect/:token/start or by a signed-in team member
 *     is the access, checked by takeState in the route.)
 *   - /li-connect/ + /api/li-connect/ + /api/publishing/oauth/linkedin/callback
 *     (v0.14.0: a person connects their OWN LinkedIn profile; gl_ token in the
 *     URL, then the single-use OAuth state checked by takeState is the access)
 *   - /kb-review/ + /api/kb-review/ (v0.16.0: Knowledge validation, internal then client;
 *     ki_/kc_ token in the URL is the access, checked in the route)
 *   - /api/review-auth/ (v0.34.0: a client reviewer's "Sign in with LinkedIn" — start + sign-out;
 *     review pages and their APIs then check the LinkedIn identity against the company)
 *   - /api/cron/ (Bearer CRON_SECRET, checked in each route)
 *   - /api/matrix-stats (Client Platform Matrix feed; its secret is SHA-256-checked in the route)
 *   - /api/extension/version (public: the popup's update check)
 *   - /api/extension/publish/ (Publish's own Chrome extension: no session
 *     cookie; its workspace token — Gershon workspace only — or gp_ key is
 *     checked in each route, lib/publish-extension-caller.ts)
 *
 * /api/extension/bind and /api/extension/seen are called by signed-in pages,
 * so they stay behind the session + Gershon-workspace gate below.
 *
 * Everything else: signed in + member of the primary workspace, or 401/redirect.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { neon } from "@neondatabase/serverless";

/** Pages and API prefixes that do not need a Gershon session. */
const OPEN_PAGES = ["/login", "/review/", "/kb-review/", "/connect/", "/x-connect/", "/li-connect/"];
// v0.5.0: the publishing engine moved here from Social. These routes check
// their own credential (Bearer CRON_SECRET, or the extension's workspace /
// gp_ token) and fail closed without it. v0.6.0: + the extension version check.
// 2027-01-01: + /api/weekly (weekly board; only the board's signature opens it, lib/dash-auth.ts).
// v0.11.1: + /api/matrix-stats (Client Platform Matrix feed; SHA-256-checked secret in the route).
const OPEN_API = ["/api/auth/", "/api/ping", "/api/matrix-stats", "/api/weekly", "/api/review/", "/api/kb-review/", "/api/review-auth/", "/api/media/", "/api/connect/", "/api/x-connect/", "/api/li-connect/", "/api/cron/", "/api/extension/version", "/api/extension/publish/", "/api/publishing/oauth/x/callback", "/api/publishing/oauth/linkedin/callback"];

function startsWithAny(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => (p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(p + "/")));
}

/** id of the primary (Gershon Consulting) organization, cached per isolate. */
let primaryOrgId: string | null = null;
let primaryCheckedAt = 0;

async function getPrimaryOrgId(): Promise<string | null> {
  if (primaryOrgId && Date.now() - primaryCheckedAt < 10 * 60 * 1000) return primaryOrgId;
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  try {
    const sql = neon(url) as unknown as (t: string, p: unknown[]) => Promise<{ id: string }[]>;
    const rows = await sql(`SELECT id FROM organizations WHERE "isPrimary" = true ORDER BY "createdAt" ASC LIMIT 1`, []);
    primaryOrgId = rows[0]?.id ?? null;
    primaryCheckedAt = Date.now();
    return primaryOrgId;
  } catch {
    return null;
  }
}

/** The organization a user belongs to — read fresh, the token may predate a move. */
async function getUserOrgId(userId: string): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  try {
    const sql = neon(url) as unknown as (t: string, p: unknown[]) => Promise<{ organizationId: string | null; pendingApproval: boolean }[]>;
    const rows = await sql(`SELECT "organizationId", "pendingApproval" FROM users WHERE id = $1 LIMIT 1`, [userId]);
    const r = rows[0];
    if (!r || r.pendingApproval) return null;
    return r.organizationId;
  } catch {
    return null;
  }
}

function deny(req: NextRequest, status: 401 | 403, reason: string) {
  const isApi = req.nextUrl.pathname.startsWith("/api/");
  if (isApi) return NextResponse.json({ success: false, error: reason }, { status });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = status === 403 ? "?error=internal_only" : "";
  return NextResponse.redirect(url);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (startsWithAny(pathname, OPEN_API)) return NextResponse.next();
  if (!pathname.startsWith("/api/") && startsWithAny(pathname, OPEN_PAGES)) return NextResponse.next();
  // Static files served from /public.
  if (/\.(png|svg|ico|jpg|jpeg|webp|txt|xml|json|zip)$/.test(pathname)) return NextResponse.next();

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET as string });
  if (!token?.id) return deny(req, 401, "Not signed in");

  // Fail closed: if the primary workspace or the user's workspace can't be
  // read, nobody gets in.
  const [primary, userOrg] = await Promise.all([getPrimaryOrgId(), getUserOrgId(String(token.id))]);
  if (!primary || !userOrg || userOrg !== primary) {
    return deny(req, 403, "Publish is for the Gershon team only");
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
