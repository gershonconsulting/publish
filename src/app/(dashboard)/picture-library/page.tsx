// Picture library (v0.35.0) — each client's own pictures, used first for its posts.
import { Header } from "@/components/layout/header";
import { PictureLibraryTeam } from "./page-client";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div>
      <Header
        title="Picture library"
        eyebrow="Pictures"
        subtitle="Each client's own photos. Posts use them first, the best fit for each post, before any stock photo or AI picture. The client's reviewers can add theirs from their own link."
      />
      <PictureLibraryTeam />
    </div>
  );
}
