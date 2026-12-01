// Review access (v0.34.0) — who may open the client review links, requests, and the log.
import { Header } from "@/components/layout/header";
import { ReviewAccessClient } from "./page-client";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div>
      <Header
        title="Review access & log"
        eyebrow="Review links"
        subtitle="Clients sign in with LinkedIn before they can see or approve anything. Here: who is allowed for each company, who asked for access, and every sign-in, opening and approval."
      />
      <ReviewAccessClient />
    </div>
  );
}
