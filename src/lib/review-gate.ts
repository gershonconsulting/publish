/**
 * v0.34.0 — the JSON a review API answers when the viewer may not see the page yet,
 * and the "viewer" block the page shows ("Signed in as … with LinkedIn").
 */
import { NextResponse } from "next/server";
import type { Viewer } from "@/lib/review-access";

export type Brand = { client: string; logoUrl: string | null; agency: string };

export function gateResponse(v: Viewer, brand: Brand): NextResponse | null {
  if (v.decision.kind === "sign_in") {
    return NextResponse.json({ success: false, needSignIn: true, error: "Sign in with LinkedIn to open this page.", data: brand }, { status: 401 });
  }
  if (v.decision.kind === "denied") {
    return NextResponse.json({
      success: false, denied: true, refused: v.decision.refused,
      error: v.decision.refused ? "Your access to this page was not granted." : "Your access request was sent.",
      signedInAs: { name: v.who?.name ?? null, email: v.who?.email ?? null },
      data: brand,
    }, { status: 403 });
  }
  return null;
}

export function viewerBlock(v: Viewer) {
  const d = v.decision;
  if (d.kind === "team") return { role: "team" as const, name: d.name, email: null, picture: null, canAct: d.canAct };
  if (d.kind === "client") return { role: "client" as const, name: d.name, email: v.who?.email ?? null, picture: v.who?.picture ?? null, canAct: true };
  return null;
}

export const PREVIEW_ONLY = "You are signed in to Publish as the Gershon team: this client page is a preview. Approve or edit the posts inside Publish.";
