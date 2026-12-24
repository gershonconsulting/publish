/**
 * v0.43.0 — Ask Claude, server side: the Claude API connection, what Claude may look up in
 * this workspace, and one conversation turn. Rules and prompt: lib/ask-claude-model.ts.
 *
 * The key is ANTHROPIC_API_KEY on the server (Cloudflare Pages secret); it never reaches the
 * browser. Conversations: org_settings ask_claude:<userId>:<id>, removed after 30 days.
 */
import Anthropic from "@anthropic-ai/sdk";
import prisma from "@/lib/db-raw";
import { z } from "zod";
import {
  ASK_FALLBACKS, ASK_MODEL, MAX_PICTURES_PER_CHAT, MAX_QUESTIONS_PER_CHAT, NEW_CHAT, PROMPT_HASH, ReportInput, SYSTEM, TOOLS, TOOL_LABEL,
  contextBlock, historyFor, questionContent, withPictures, type Chat, type Draft, type Picture, type Shown, type Turn,
} from "@/lib/ask-claude-model";
import { listReports } from "@/lib/app-reports";
import { ITEM_STATUSES, PUBLISHING_CLIENT_WHERE, getTarget, nyTime } from "@/lib/publishing";
import { dashboard } from "@/lib/publish-dashboard";
import { factsOf } from "@/lib/intelligence";
import { getKB } from "@/lib/knowledge-base";
import { endedInfo } from "@/lib/client-ended";

export function askClaudeReady(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY || "").trim();
}

export function newId(prefix: string): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

// ── Conversations ───────────────────────────────────────────────────────────

const KEEP_MS = 30 * 86400000;
const CHAT_ID = /^chat_[a-f0-9]{18}$/;
const base = (userId: string | null) => `ask_claude:${userId || "unknown"}:`;
const chatWhere = (orgId: string, userId: string | null, id: string) => ({ organizationId_key: { organizationId: orgId, key: base(userId) + id } });

export async function loadChat(orgId: string, userId: string | null, id: string): Promise<Chat | null> {
  if (!CHAT_ID.test(id)) return null;
  const row = await prisma.orgSetting.findUnique({ where: chatWhere(orgId, userId, id) });
  try {
    const c = JSON.parse(row?.value || "") as Chat;
    return c?.v === 1 ? c : null;
  } catch {
    return null;
  }
}
export async function saveChat(orgId: string, userId: string | null, id: string, chat: Chat): Promise<void> {
  const value = JSON.stringify(chat);
  await prisma.orgSetting.upsert({ where: chatWhere(orgId, userId, id), create: { organizationId: orgId, key: base(userId) + id, value }, update: { value } });
}
async function dropOldChats(orgId: string): Promise<void> {
  await prisma.orgSetting.deleteMany({ where: { organizationId: orgId, key: { startsWith: "ask_claude:" }, updatedAt: { lt: new Date(Date.now() - KEEP_MS) } } }).catch(() => null);
}

// ── What Claude can look up (read only, this workspace only) ────────────────

async function companiesLike(orgId: string, name: string | null | undefined) {
  return prisma.client.findMany({
    where: { organizationId: orgId, ...PUBLISHING_CLIENT_WHERE, archivedAt: null, ...(name ? { name: { contains: name, mode: "insensitive" as const } } : {}) },
    select: { id: true, name: true, clientType: true },
    orderBy: { name: "asc" },
    take: 60,
  });
}
type D = { platform: string; status: string; scheduledAt: Date; postedAt: Date | null; postUrl: string | null; lastError: string | null };
const delivery = (d: D) => ({
  network: d.platform === "TWITTER" ? "X" : "LinkedIn", result: d.status, planned: nyTime(d.scheduledAt),
  ...(d.postedAt ? { posted: nyTime(d.postedAt), link: d.postUrl } : {}), ...(d.lastError ? { error: d.lastError.slice(0, 400) } : {}),
});

const FindPosts = z.object({
  company: z.string().trim().max(120).nullish(),
  status: z.enum(ITEM_STATUSES).nullish(),
  text: z.string().trim().max(200).nullish(),
  limit: z.number().int().nullish(),
});

async function lookUp(orgId: string, name: string, input: unknown): Promise<unknown> {
  switch (name) {
    case "find_posts": {
      const q = FindPosts.parse(input);
      const companies = await companiesLike(orgId, q.company);
      if (q.company && !companies.length) return { posts: [], note: `No company matches "${q.company}".` };
      const names = new Map(companies.map((c) => [c.id, c.name]));
      const where = {
        organizationId: orgId, clientId: { in: [...names.keys()] },
        ...(q.status ? { status: q.status } : {}),
        ...(q.text ? { OR: [{ text: { contains: q.text, mode: "insensitive" as const } }, { title: { contains: q.text, mode: "insensitive" as const } }] } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.contentItem.count({ where }),
        prisma.contentItem.findMany({ where, include: { deliveries: true }, orderBy: { updatedAt: "desc" }, take: Math.min(30, Math.max(1, q.limit || 12)) }),
      ]);
      return {
        total,
        posts: rows.map((p) => ({
          id: p.id, company: names.get(p.clientId || ""), status: p.status, version: p.version, title: p.title, starts: p.text.slice(0, 140),
          planned: p.scheduledAt ? nyTime(p.scheduledAt) : null, networks: p.deliveries.map(delivery),
        })),
      };
    }
    case "get_post": {
      const { id } = z.object({ id: z.string().max(60) }).parse(input);
      const p = await prisma.contentItem.findFirst({
        where: { id, organizationId: orgId },
        include: { deliveries: true, comments: { orderBy: { createdAt: "desc" }, take: 20 }, _count: { select: { media: true } } },
      });
      if (!p) return { note: "No post with this id." };
      const company = p.clientId ? await prisma.client.findFirst({ where: { id: p.clientId, organizationId: orgId }, select: { name: true } }) : null;
      return {
        id: p.id, company: company?.name ?? null, title: p.title, status: p.status, version: p.version, writtenFor: p.platforms, text: p.text, xVersion: p.textX,
        pictures: p._count.media, planned: p.scheduledAt ? nyTime(p.scheduledAt) : null, sentForReview: p.submittedAt ? nyTime(p.submittedAt) : null,
        approved: p.approvedAt ? `${nyTime(p.approvedAt)} by ${p.approvedBy}` : null, lastChanged: nyTime(p.updatedAt), networks: p.deliveries.map(delivery),
        history: p.comments.reverse().map((c) => ({ when: nyTime(c.createdAt), who: c.authorName, side: c.authorRole, kind: c.kind, version: c.version, ...(c.body && c.kind !== "previous_version" ? { text: c.body.slice(0, 600) } : {}) })),
      };
    }
    case "get_company": {
      const { name: wanted } = z.object({ name: z.string().trim().min(1).max(120) }).parse(input);
      const found = await companiesLike(orgId, wanted);
      const c = found.find((x) => x.name.toLowerCase() === wanted.toLowerCase()) ?? found[0];
      if (!c) return { note: `No company matches "${wanted}".`, companies: (await companiesLike(orgId, null)).map((x) => x.name) };
      const [target, kb, ended, counts] = await Promise.all([
        getTarget(orgId, c.id), getKB(orgId, c.id), endedInfo(orgId, c.id),
        prisma.contentItem.groupBy({ by: ["status"], where: { organizationId: orgId, clientId: c.id }, _count: { _all: true } }),
      ]);
      return {
        id: c.id, name: c.name, type: c.clientType, stoppedWorkingWithThem: !!ended,
        linkedin: target.linkedinUrl, x: target.xHandle ? `@${target.xHandle}` : null, reviewer: target.reviewerName, reviewerEmailSet: !!target.reviewerEmail,
        posts: Object.fromEntries(counts.map((x) => [x.status, x._count._all])),
        knowledgeBase: { valueProposition: kb.valueProp.text.slice(0, 800) || null, icps: kb.icps.map((i) => i.name), houseStyle: kb.style.text.slice(0, 500) || null, folders: kb.folders.length },
        ...(found.length > 1 ? { otherMatches: found.filter((x) => x.id !== c.id).map((x) => x.name) } : {}),
      };
    }
    case "where_we_stand": {
      const { company } = z.object({ company: z.string().trim().max(120).nullish() }).parse(input);
      let clientId: string | null = null;
      if (company) {
        clientId = (await companiesLike(orgId, company))[0]?.id ?? null;
        if (!clientId) return { note: `No company matches "${company}".` };
      }
      return factsOf(await dashboard(orgId, { window: "week", clientId }));
    }
    case "list_reports":
      return { reports: await listReports(orgId, 40) };
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

// ── One turn ────────────────────────────────────────────────────────────────

export type AskEvent =
  | { t: "text"; d: string }
  | { t: "status"; s: string }
  | { t: "done"; chatId: string; message: Shown; drafts: Draft[] }
  | { t: "error"; error: string };

/** A sentence the person can act on. */
export class AskError extends Error {}

const MAX_STEPS = 8;

export async function ask(
  orgId: string,
  userId: string | null,
  q: { chatId: string | null; text: string; pictures: Omit<Picture, "id">[]; turn: Turn },
  emit: (e: AskEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const existing = q.chatId ? await loadChat(orgId, userId, q.chatId) : null;
  const chat = existing ?? NEW_CHAT();
  const chatId = existing ? q.chatId! : newId("chat_");
  if (!existing) await dropOldChats(orgId);
  if (chat.shown.filter((s) => s.role === "user").length >= MAX_QUESTIONS_PER_CHAT || chat.pictures.length + q.pictures.length > MAX_PICTURES_PER_CHAT) {
    throw new AskError("This conversation is full. Start a new one with the + button; reports already sent are kept.");
  }

  const pictures: Picture[] = q.pictures.map((p) => ({ ...p, id: newId("p") }));
  const allPictures = [...chat.pictures, ...pictures];
  const context = contextBlock(q.turn, new Date(), chat.sent);
  // Append-only: earlier messages are never edited, or Claude's reasoning blocks stop being valid.
  const history = [...historyFor(chat, PROMPT_HASH), { role: "user" as const, content: questionContent(context, q.text, pictures) }];
  const drafts = chat.drafts.map((d) => ({ ...d }));
  const made: string[] = [];

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY!.trim() });
  let final: Anthropic.Beta.BetaMessage | null = null;
  for (let step = 0; step < MAX_STEPS; step++) {
    const stream = client.beta.messages.stream(
      {
        model: ASK_MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: ASK_FALLBACKS,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: SYSTEM,
        tools: TOOLS,
        messages: withPictures(history, allPictures),
      },
      { signal },
    );
    stream.on("text", (d) => emit({ t: "text", d }));
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") throw new AskError("Claude declined to answer this message. Try saying it differently.");
    history.push({ role: "assistant", content: message.content });
    if (message.stop_reason !== "tool_use") { final = message; break; }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of message.content) {
      if (call.type !== "tool_use") continue;
      emit({ t: "status", s: TOOL_LABEL[call.name] || "Working…" });
      try {
        let out: unknown;
        if (call.name === "prepare_report") {
          const { replaces, ...body } = ReportInput.parse(call.input);
          const old = replaces ? drafts.find((d) => d.id === replaces && !chat.sent.some((s) => s.id === d.id)) : null;
          if (old) old.superseded = true;
          const draft: Draft = { ...body, id: newId("rep_"), turn: q.turn, pictures: allPictures.map((p) => p.id) };
          drafts.push(draft);
          made.push(draft.id);
          out = { id: draft.id, shown: true, sent: false, note: "The card is on screen. It is sent only when the person presses Send." };
        } else {
          out = await lookUp(orgId, call.name, call.input);
        }
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(out) });
      } catch (e) {
        const why = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : "Publish could not read this right now.";
        if (!(e instanceof z.ZodError)) console.error("ask-claude tool failed", call.name, e instanceof Error ? e.message : e);
        results.push({ type: "tool_result", tool_use_id: call.id, is_error: true, content: why });
      }
    }
    history.push({ role: "user", content: results });
  }
  if (!final) throw new AskError("This took too many steps. Ask about one thing at a time.");

  const text = final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  const live = made.filter((id) => !drafts.find((d) => d.id === id)?.superseded);
  if (!text && !live.length) throw new AskError("Claude's answer came back empty. Send your message again.");
  const answer: Shown = {
    role: "assistant",
    text: text + (final.stop_reason === "max_tokens" ? "\n\n(The answer was cut because it was too long.)" : ""),
    ...(live.length ? { drafts: live } : {}),
  };
  // A call left without its result can't be replayed: carry on from the plain text instead.
  const clean = !final.content.some((b) => b.type === "tool_use");
  // Something sent from another tab while Claude was answering stays marked as sent.
  const latest = existing ? await loadChat(orgId, userId, chatId) : null;
  await saveChat(orgId, userId, chatId, {
    v: 1, history: clean ? history : null, promptHash: PROMPT_HASH,
    shown: [...chat.shown, { role: "user", text: q.text, context, ...(pictures.length ? { pictures: pictures.map((p) => p.id) } : {}) }, answer],
    pictures: allPictures, drafts, sent: latest?.sent ?? chat.sent,
  });
  emit({ t: "done", chatId, message: answer, drafts });
}

/** What the person reads when the Claude API refuses or fails. */
export function askFailure(e: unknown): string {
  if (e instanceof AskError) return e.message;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "Publish's Claude API key was refused. Olivier needs to check it in the Claude Console.";
  if (e instanceof Anthropic.RateLimitError) return "The Claude API limit was reached. Wait a minute, then send your message again.";
  if (e instanceof Anthropic.APIConnectionError) return "Publish could not reach Claude. Send your message again.";
  if (e instanceof Anthropic.APIError) {
    if (e.type === "billing_error" || /credit balance/i.test(e.message)) return "The Claude API account has no credit left. Olivier needs to add some in the Claude Console.";
    if ((e.status ?? 500) >= 500) return "Claude is overloaded right now. Send your message again in a minute.";
    return "Claude could not process this message. Start a new conversation with the + button.";
  }
  return "Something went wrong. Send your message again.";
}
