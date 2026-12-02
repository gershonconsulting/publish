// v0.35.0 — the client's own picture library, on their review link. Same LinkedIn door
// as the review page (see /api/review/[token]/library).
import type { Metadata } from "next";
import { ReviewLibraryClient } from "./page-client";

export const runtime = "edge";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Picture library", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ReviewLibraryClient token={token} />;
}
