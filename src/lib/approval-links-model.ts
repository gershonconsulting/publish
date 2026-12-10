import { z } from "zod";

export const APPROVAL_PREFIX = "approval_link:";
export const approvalInput = z.object({
  name: z.string().trim().min(1, "Give this request a name.").max(160),
  clientId: z.string().min(1).nullable(),
  ids: z.array(z.string().min(1)).min(1, "Select at least one post.").max(2000)
    .transform((ids) => [...new Set(ids)]),
});
export const approvalRecord = approvalInput.extend({
  scopeName: z.string(),
  createdAt: z.string().datetime(),
  createdBy: z.string(),
  // v0.31.0: a link can be edited (name + selection); the URL never changes.
  updatedAt: z.string().datetime().optional(),
  updatedBy: z.string().optional(),
});
/** v0.31.0 (Aina 2026-11-27): edit an existing link — same token, new name and selection. */
export const approvalUpdate = z.object({
  token: z.string().regex(/^ga_[a-f0-9]{48}$/, "Unknown approval link."),
  name: approvalInput.shape.name,
  ids: approvalInput.shape.ids,
});
export type ApprovalRecord = z.infer<typeof approvalRecord>;

/** A persisted selection never depends on status, age, or a submission batch. */
export function approvalScope<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  return ids.flatMap((id) => { const item = byId.get(id); return item ? [item] : []; });
}

/** Never trust client-supplied action IDs to widen the link's selection. */
export function approvalActionIds(selected: string[], requested: string[] | null): string[] {
  return requested === null ? selected : selected.filter((id) => requested.includes(id));
}

/**
 * v0.31.0 (Aina 2026-11-27): posts put in an approval link go straight to "Waiting for
 * approval" so the client sees the Approve button — no more "Send to client" one by one.
 * Only posts the team still holds are submitted; approved / scheduled / published posts
 * keep their status. No email is sent: the team shares the link itself.
 */
export const SUBMITTABLE = ["DRAFT", "CHANGES_REQUESTED"] as const;
export function idsToSubmit<T extends { id: string; status: string }>(items: T[], ids: string[]): string[] {
  return approvalScope(items, ids).filter((i) => (SUBMITTABLE as readonly string[]).includes(i.status)).map((i) => i.id);
}

/**
 * v0.38.0 (Olivier 2026-12-07): "3/8 posts approved" on every approval link in the list.
 * Counted from the posts' CURRENT status every time the list loads — posts already approved
 * when the link was created count too; a post sent back to validation stops counting.
 * Scheduled / published posts were approved first, so they still count.
 * Deleted posts are left out of both numbers (the link no longer shows them).
 */
export const APPROVED_STATUSES = ["APPROVED", "SCHEDULED", "PUBLISHED", "PARTIAL"] as const;
export function approvalProgress<T extends { id: string; status: string }>(items: T[], ids: string[]): { approved: number; total: number } {
  const scoped = approvalScope(items, ids);
  const approved = scoped.filter((i) => (APPROVED_STATUSES as readonly string[]).includes(i.status)).length;
  return { approved, total: scoped.length };
}
