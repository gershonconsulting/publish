export const runtime = "edge";
/**
 * POST /api/matrix-stats/client-ended — v0.40.0: the client registry (task project,
 * public.clients.status) tells Publish which companies we stopped working with.
 *
 * Auth: same secret as /api/matrix-stats (cc_health_config.matrix_stats_secret; only its
 * SHA-256 is here). The path is open in the middleware because it carries its own secret.
 *
 * Body: { secret, clients: [{ company, status, emails?, end_date?, client_no? }], dry?: true }
 *   status former / ended (…)  → company marked ended in Publish (by "Client registry")
 *   status active              → un-ended, but only if the registry had ended it (a stop the
 *                                team pressed by hand in Publish is never undone from here)
 * Answer: { ok, dry, results: [{ company, status, publish: name | null, action }] }
 *   action: "ended" | "already ended" | "working again" | "unchanged" | "not on Publish"
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/db-raw";
import { PUBLISHING_CLIENT_WHERE } from "@/lib/publishing";
import { endedMap, markEnded, markWorking } from "@/lib/client-ended";
import { REGISTRY_BY, registryEnded, sameCompany, type RegistryRow } from "@/lib/client-ended-model";

const MATRIX_SECRET_SHA256 = "7031a38bde30c34db677585e85f696f51d78cc417e40d38572d20ebeb1c77569";

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { secret?: unknown; clients?: unknown; dry?: unknown } | null;
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const secret = typeof body?.secret === "string" && body.secret ? body.secret : bearer;
  if (!secret || (await sha256Hex(secret)) !== MATRIX_SECRET_SHA256) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const dry = body?.dry === true;
    const rows: RegistryRow[] = (Array.isArray(body?.clients) ? body!.clients : [])
      .slice(0, 300)
      .filter((r: any) => r && typeof r.company === "string" && typeof r.status === "string")
      .map((r: any) => ({ company: r.company, status: r.status, emails: Array.isArray(r.emails) ? r.emails.filter((e: unknown) => typeof e === "string") : [], end_date: typeof r.end_date === "string" ? r.end_date : null, client_no: typeof r.client_no === "number" ? r.client_no : null }));
    const primary = await prisma.organization.findFirst({ where: { isPrimary: true }, select: { id: true } });
    if (!primary) return NextResponse.json({ ok: false, error: "no primary workspace" }, { status: 500 });
    const orgId = primary.id;
    const clients = await prisma.client.findMany({
      where: { organizationId: orgId, archivedAt: null, status: { not: "ARCHIVED" }, ...PUBLISHING_CLIENT_WHERE },
      select: { id: true, name: true, website: true, clientType: true },
    });
    const ended = await endedMap(orgId);
    const results: { company: string; status: string; publish: string | null; action: string; future?: number }[] = [];
    for (const r of rows) {
      const hits = clients.filter((c) => c.clientType !== "INTERNAL" && sameCompany(r, c));
      if (!hits.length) { results.push({ company: r.company, status: r.status, publish: null, action: "not on Publish" }); continue; }
      for (const cl of hits) {
        const was = ended.get(cl.id);
        if (registryEnded(r.status)) {
          if (was) { results.push({ company: r.company, status: r.status, publish: cl.name, action: "already ended" }); continue; }
          const future = await prisma.contentItem.count({ where: { organizationId: orgId, clientId: cl.id, status: "SCHEDULED", scheduledAt: { gt: new Date() } } });
          if (!dry) {
            const reason = `${r.status}${r.end_date ? ` since ${r.end_date}` : ""} in the client registry${r.client_no ? ` (#${r.client_no})` : ""}`;
            await markEnded(orgId, cl.id, REGISTRY_BY, reason);
          }
          results.push({ company: r.company, status: r.status, publish: cl.name, action: dry ? "would end" : "ended", future });
        } else if (r.status.trim().toLowerCase() === "active" && was && was.by === REGISTRY_BY) {
          if (!dry) await markWorking(orgId, cl.id);
          results.push({ company: r.company, status: r.status, publish: cl.name, action: dry ? "would work again" : "working again" });
        } else {
          results.push({ company: r.company, status: r.status, publish: cl.name, action: was ? "already ended" : "unchanged" });
        }
      }
    }
    return NextResponse.json({ ok: true, dry, as_of: new Date().toISOString(), results });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
