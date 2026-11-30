/**
 * v0.32.0 (Olivier 2026-11-30): "Il faut enlever le schedule automatique des posts
 * approuvés" — on Altavia an approved post was put on the calendar for the next day
 * on its own, when it should go out later.
 *
 * Rule: a post a CLIENT approves is never scheduled by the system. It stays
 * "Approved" (its planned day kept as a suggestion) until the team picks the time
 * (post panel → Schedule). Only Gershon's own INTERNAL companies in Autopilot keep
 * automatic scheduling (nobody approves those by hand).
 */
export type AutoScheduleClientType = "INTERNAL" | "CAMPAIGN" | string | null | undefined;

/** Does Autopilot put this company's approved posts on the calendar by itself? */
export function autoSchedules(clientType: AutoScheduleClientType): boolean {
  return clientType === "INTERNAL";
}

/**
 * A post the system scheduled by itself before v0.32.0 is released back to
 * "Approved": not INTERNAL, made by Autopilot, still waiting to go out (more than
 * 15 minutes ahead) and never scheduled by a person (no "scheduled" event).
 */
export function shouldRelease(p: {
  clientType: AutoScheduleClientType;
  status: string;
  scheduledAt: Date | null;
  scheduledByTeam: boolean;
  now: number;
}): boolean {
  if (autoSchedules(p.clientType)) return false;
  if (p.status !== "SCHEDULED" || p.scheduledByTeam || !p.scheduledAt) return false;
  return p.scheduledAt.getTime() > p.now + 15 * 60000;
}
