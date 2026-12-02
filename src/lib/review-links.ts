/**
 * v0.34.0 — what a review link is: workspace, companies, level, a label for the log.
 * Used by the review APIs (access check) and by the LinkedIn sign-in (log line).
 */
import prisma from "@/lib/db-raw";
import { resolveReviewToken } from "@/lib/publishing";
import type { LinkLevel } from "@/lib/review-access-model";

export type ReviewLink = { orgId: string; clientIds: string[]; level: LinkLevel; label: string; company: string; path: string };

export async function postsLinkOf(token: string): Promise<(ReviewLink & { r: NonNullable<Awaited<ReturnType<typeof resolveReviewToken>>> }) | null> {
  const r = await resolveReviewToken(token);
  if (!r) return null;
  let clientIds: string[] = r.clientId ? [r.clientId] : [];
  if (!clientIds.length && r.approval) {
    const rows = await prisma.contentItem.findMany({ where: { organizationId: r.orgId, id: { in: r.approval.ids } }, select: { clientId: true } });
    clientIds = [...new Set(rows.map((x) => x.clientId).filter((x): x is string => !!x))];
  }
  const client = r.clientId ? await prisma.client.findFirst({ where: { id: r.clientId, organizationId: r.orgId }, select: { name: true } }) : null;
  const company = client?.name || r.approval?.scopeName || "Workspace";
  return { r, orgId: r.orgId, clientIds, level: "client", label: r.approval ? `Approval link “${r.approval.name}”` : "Posts review", company, path: `/review/${token}` };
}

export async function kbLinkOf(token: string): Promise<(ReviewLink & { kbLevel: "internal" | "client"; clientId: string }) | null> {
  const { resolveKbReviewToken } = await import("@/lib/kb-validation");
  const r = await resolveKbReviewToken(token);
  if (!r) return null;
  const client = await prisma.client.findFirst({ where: { id: r.clientId }, select: { name: true } });
  return {
    orgId: r.orgId, clientIds: [r.clientId], clientId: r.clientId, level: r.level, kbLevel: r.level,
    label: r.level === "internal" ? "Knowledge review (internal)" : "Knowledge review",
    company: client?.name || "", path: `/kb-review/${token}`,
  };
}
