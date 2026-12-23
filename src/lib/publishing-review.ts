/**
 * The copywriter ↔ client review loop (v4.37.0, CloudCampaign-style).
 *
 * Team side: submitForReview() sends an item to the client and emails the
 * client's reviewer their private link. Client side (no account, just the
 * link): clientAction() comments, requests changes or approves — each one is
 * written to the item's thread and emailed to the team.
 */
import prisma from "@/lib/db-raw";
import { endedRefusal } from "@/lib/client-ended";
import type { ReviseResult } from "@/lib/publishing-revise";
import {
  addEvent, alertTeamBurst, burstSend, mediaCount, withCompanyTags, esc, getSettings, getTarget, notifyReadyForPublishing, quote, reviewToken, reviewUrl, sendMail, textProblems, validatorOf,
} from "@/lib/publishing";
import { PUBLISH_MAILS, PUBLISH_ORIGIN, clientSubject, plural, postsDigestHtml, pubSubject, publishLink } from "@/lib/publishing-mail";
import { markSent } from "@/lib/mail-burst";
import { claimAnnouncement, dbOnceStore, releaseAnnouncement } from "@/lib/monthly-once-db";
import { nyMonthKey, sendOncePerDayKind } from "@/lib/client-mail-day";
import { focusedReviewUrl } from "@/lib/review-focus";
import { choiceCount, choicesFor, clientChoosePicture, offerOptionsToClient, previewPostsFor } from "@/lib/picture-choices";
import { postsPreviewHtml, previewAuthor } from "@/lib/post-preview-mail";
import { approveAllNote, approveBlock, pictureCount } from "@/lib/picture-choices-model";

/** v0.33.0 — posts rendered as LinkedIn cards (author, full text, picture) for client emails. */
export async function previewHtmlFor(
  orgId: string,
  clientId: string,
  company: string | null | undefined,
  token: string,
  items: { id: string; title?: string | null; text: string; textX?: string | null; platforms?: string | null; scheduledAt?: Date | null }[],
): Promise<string> {
  try {
    const t = await getTarget(orgId, clientId);
    const who = previewAuthor(company, t.reviewerName, t.linkedinUrl);
    return postsPreviewHtml(await previewPostsFor(orgId, items), { origin: PUBLISH_ORIGIN, reviewToken: token, ...who });
  } catch (e) {
    console.warn("[review] preview failed, text only", e);
    return postsDigestHtml(items);
  }
}

/** Default batch name, CloudCampaign-style: "<Company> — <Month YYYY>". */
export function batchName(client: string, when = new Date()): string {
  return `${client.replace(/\s+/g, " ").trim()} — ${when.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" })}`;
}

export async function submitForReview(
  orgId: string,
  itemId: string,
  by: string,
  /** preparePictures: false — never look for picture options here (a page is loading, or the team is editing). */
  opts: { notify?: boolean; batch?: string | null; preparePictures?: boolean } = {},
): Promise<string | null> {
  const item = await prisma.contentItem.findFirst({ where: { id: itemId, organizationId: orgId } });
  if (!item) return "Content not found.";
  if (!item.clientId) return "Pick the client first — the review goes to their reviewer.";
  const ended = await endedRefusal(orgId, item.clientId); // v0.40.0
  if (ended) return ended;
  if (!["DRAFT", "CHANGES_REQUESTED", "IN_REVIEW"].includes(item.status)) return "This content is already approved.";
  // v0.37.0 (Olivier 2026-12-02: "We now suggest 3 pictures per post and the user selects one"):
  // a post going to the client with no picture yet gets its 3 options (1 AI, 1 real photo,
  // 1 of the client's own pictures) as the pictures the client chooses from on the review link.
  const media = await mediaCount(item.id);
  let choices = await choiceCount(orgId, item.id);
  if (media === 0 && choices === 0 && opts.preparePictures !== false) choices = await offerOptionsToClient(orgId, item.id, { prepare: true }).catch(() => 0);
  // v0.27.0: pictures loaded for the client to choose from count as the picture.
  const problems = textProblems(item, await getSettings(orgId), pictureCount(media, choices));
  if (problems.length) return problems.join(" ");

  // v0.22.0: the company tag (@) is in the text the reviewer approves.
  const tagged = await withCompanyTags(orgId, item.clientId, { text: item.text, textX: item.textX }, item.platforms).catch(() => null);
  const tagData = tagged && (tagged.text !== item.text || tagged.textX !== item.textX) ? { text: tagged.text, textX: tagged.textX } : {};
  if (tagged) Object.assign(item, tagData);
  await prisma.contentItem.update({ where: { id: item.id }, data: { status: "IN_REVIEW", submittedAt: new Date(), ...tagData } });
  // The "submitted" event carries the batch name; the review page groups by it.
  await addEvent(orgId, item.id, item.version, "submitted", "team", by, opts.batch ? `batch:${opts.batch}` : null);
  if (opts.notify === false) return null;

  const v = await validatorOf(orgId, item.clientId);
  const target = { reviewerEmail: v.email, reviewerName: v.name };
  const token = await reviewToken(orgId, item.clientId);
  // v0.23.1: a version the client was already told about (PUB-105 / an earlier PUB-101)
  // is not announced again (Altavia 2026-11-18: PUB-105 18:01Z then PUB-101 v4 18:24Z).
  if (target.reviewerEmail && (await claimAnnouncement(orgId, item.id, item.version, "PUB-101"))) {
    const client = await prisma.client.findFirst({ where: { id: item.clientId }, select: { name: true } });
    const hi = target.reviewerName ? `Hi ${esc(target.reviewerName.split(/\s+/)[0])},` : "Hello,";
    const subject = clientSubject(client?.name, v.isTeam ? null : target.reviewerName, item.scheduledAt);
    // v0.18.2: one key per post version; posts sent one by one within 10 minutes are grouped.
    // v0.36.2 (HELD): and at most ONE such mail per recipient + company + month + day (the review link lists every post).
    const to1: string = target.reviewerEmail;
    const cid1: string = item.clientId;
    const once = await sendOncePerDayKind(dbOnceStore(orgId), { kind: "review", clientId: cid1, recipient: to1, monthKey: nyMonthKey(item.scheduledAt) }, async () => burstSend(orgId, cid1, "REVIEW_ONE", to1, {
      subject,
      subjectMany: subject,
      intro: `<p>${hi}</p>`,
      html: `<p>A new post is ready for your review${item.version > 1 ? ` (version ${item.version})` : ""} — exactly as it will appear:</p>${await previewHtmlFor(orgId, cid1, client?.name, token, [item])}
       <p>You can comment, ask for changes, or approve it — nothing is published before you approve.</p>`,
      // v0.25.1: the link opens on this post (it was the whole company).
      cta: { href: focusedReviewUrl(reviewUrl(token), { post: item.id }), label: "Review the post" },
      audience: v.isTeam ? "internal" : "client",
    }, [item.id, item.version]));
    if (once === "already_sent") console.warn(`[publish] PUB-101 ${client?.name} ${target.reviewerEmail}: a review mail already went today - not sent again`);
    if (once === "failed") await releaseAnnouncement(orgId, item.id, item.version);
  }
  return null;
}

/**
 * Send several posts of one company for review together (v4.41.0) — ONE email
 * to the reviewer listing them, like a CloudCampaign approval batch. Posts that
 * are not ready (no picture, too long for X…) are skipped and reported.
 */
export async function submitBatch(
  orgId: string,
  clientId: string,
  ids: string[] | null,
  by: string,
  name?: string | null,
): Promise<{ sent: string[]; skipped: { id: string; title: string; reason: string }[]; batch: string; emailed: boolean }> {
  const client = await prisma.client.findFirst({ where: { id: clientId, organizationId: orgId }, select: { name: true } });
  const items = await prisma.contentItem.findMany({
    where: {
      organizationId: orgId,
      clientId,
      status: { in: ["DRAFT", "CHANGES_REQUESTED"] },
      ...(ids && ids.length ? { id: { in: ids } } : {}),
    },
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
  });
  // v4.61.1: name the batch after the month the posts are FOR (earliest planned
  // date), not the month it is sent — Autopilot sends November content in October.
  const firstPlanned = items.find((i) => i.scheduledAt)?.scheduledAt ?? undefined;
  const batch = (name || "").trim().slice(0, 120) || batchName(client?.name || "Content", firstPlanned ?? new Date());
  const sent: string[] = [];
  const skipped: { id: string; title: string; reason: string }[] = [];
  for (const it of items) {
    const err = await submitForReview(orgId, it.id, by, { notify: false, batch });
    if (err) skipped.push({ id: it.id, title: it.title || it.text.slice(0, 60), reason: err });
    else sent.push(it.id);
  }
  let emailed = false;
  if (sent.length) {
    const v = await validatorOf(orgId, clientId);
    const target = { reviewerEmail: v.email, reviewerName: v.name };
    if (target.reviewerEmail) {
      const token = await reviewToken(orgId, clientId);
      const hi = target.reviewerName ? `Hi ${esc(target.reviewerName.split(/\s+/)[0])},` : "Hello,";
      // v0.23.2: the posts' full text, not just their titles (Olivier 2026-11-23).
      // v0.33.0: each post exactly as it will look — picture included (Olivier 2026-12-01).
      const list = await previewHtmlFor(orgId, clientId, client?.name, token, items.filter((i) => sent.includes(i.id)));
      const onceB = await sendOncePerDayKind(dbOnceStore(orgId), { kind: "review", clientId, recipient: target.reviewerEmail, monthKey: nyMonthKey(firstPlanned) }, (dayKey) => sendMail(
        target.reviewerEmail,
        clientSubject(client?.name, v.isTeam ? null : target.reviewerName, firstPlanned ?? new Date(), [plural(sent.length, "post")]),
        `<p>${hi}</p><p><b>${esc(batch)}</b> is ready for your review — ${sent.length} post${sent.length === 1 ? "" : "s"}:</p>${list}
         <p>Approve them one by one or all at once, comment, or ask for changes. Nothing is published before you approve.</p>`,
        // v0.25.1: the link opens on THIS batch only (Amphasys 2026-11-24 opened on an old October batch).
        { href: focusedReviewUrl(reviewUrl(token), { batch }), label: "Review the content" },
        "REVIEW_BATCH",
        v.isTeam ? "internal" : "client",
        // v0.36.2 (HELD): one review mail per recipient + company + month + day (was: per exact post set).
        { idempotencyKey: dayKey },
      ));
      emailed = onceB === "sent";
      if (onceB === "already_sent") console.warn(`[publish] PUB-102 ${client?.name} ${target.reviewerEmail}: a review mail already went today - not sent again`);
      // PUB-101s that follow within 10 minutes are grouped (same client inbox).
      if (emailed) await markSent(orgId, "REVIEW_BATCH", clientId);
    }
  }
  return { sent, skipped, batch, emailed };
}

export type ClientAction = "comment" | "request_changes" | "approve" | "approve_all" | "choose_picture";

export async function clientAction(
  orgId: string,
  clientId: string | null,
  itemId: string,
  action: ClientAction,
  name: string | null,
  body: string | null,
  out?: { revised?: ReviseResult; note?: string | null },
  onlyIds?: string[] | null,
  /** v0.37.0: who signed in, e.g. "Signed in with LinkedIn (arouleau@altavia.co)." — added to the post's log. */
  identity?: string | null,
): Promise<string | null> {
  const signed = (identity || "").trim();
  if (action === "approve_all") {
    const who0 = (name || "").trim().slice(0, 80) || "Client";
    // v0.25.1: with ids (focused review link) only those posts — never the company's other waiting batches.
    const waiting = await prisma.contentItem.findMany({
      where: { organizationId: orgId, clientId, status: "IN_REVIEW", ...(onlyIds ? { id: { in: onlyIds } } : {}) },
    });
    if (!waiting.length) return "Nothing is waiting for your approval.";
    const now = new Date();
    // v0.27.0: a post whose picture the client still has to choose is not approved by "Approve all".
    const pending = await choicesFor(orgId, waiting.map((w) => w.id));
    const toChoose = waiting.filter((w) => pending[w.id]?.length);
    const ok = waiting.filter((w) => !pending[w.id]?.length);
    if (!ok.length) return approveAllNote(0, toChoose.length);
    for (const w of ok) {
      await prisma.contentItem.update({ where: { id: w.id }, data: { status: "APPROVED", approvedAt: now, approvedBy: who0, approvedRole: "client" } });
      await addEvent(orgId, w.id, w.version, "approved", "client", who0, `Approved with “Approve all”.${signed ? ` ${signed}` : ""}`);
    }
    await notifyReadyForPublishing(orgId, ok.map((w) => w.id), who0, "“Approve all”");
    if (out) out.note = approveAllNote(ok.length, toChoose.length);
    return null;
  }
  const item = await prisma.contentItem.findFirst({ where: { id: itemId, organizationId: orgId, clientId } });
  if (!item) return "Post not found.";
  const who = (name || "").trim().slice(0, 80) || "Client";
  const text = (body || "").trim();
  const client = clientId ? await prisma.client.findFirst({ where: { id: clientId, organizationId: orgId }, select: { name: true } }) : null;
  const label = client?.name || "The client";

  if (action === "comment") {
    if (!text) return "Write a comment first.";
    await addEvent(orgId, item.id, item.version, "comment", "client", who, text);
    // v0.31.0 (Aina 2026-11-27): no automatic rewrite from a client comment — not reliable.
    // The team edits the post in Publish and sends the new version.
    // v0.19.3: same key as before (post version + comment); comments in a burst = ONE PUB-203 (team inbox only).
    await alertTeamBurst(orgId, clientId, "CLIENT_COMMENTED", pubSubject(label, "Client comment on a post", [who]), pubSubject(label, "Client comments on posts", ["{n} comments"]),
      `<p><b>${esc(who)}</b> (${esc(label)}) wrote:</p>${quote(text)}${handEditHtml(item.text)}
       <p><a href="${publishLink("/publishing", { client: clientId, item: item.id })}" style="color:#111">Open this post in Publish</a></p>`,
      { href: publishLink("/publishing", { client: clientId, item: item.id }), label: "Open the post in Publish" },
      [item.id, item.version, text]);
    return null;
  }
  if (action === "request_changes") {
    if (item.status !== "IN_REVIEW") return "This post isn't waiting for your review.";
    if (!text) return "Tell the copywriter what to change.";
    await prisma.contentItem.update({ where: { id: item.id }, data: { status: "CHANGES_REQUESTED" } });
    await addEvent(orgId, item.id, item.version, "changes_requested", "client", who, text);
    // v0.31.0: no automatic rewrite — the team revises by hand (see "comment" above).
    // v0.18.2: one key per (post version, request); requests within 10 minutes are grouped.
    await alertTeamBurst(orgId, clientId, "CLIENT_CHANGES", pubSubject(label, "Changes requested", [who]), pubSubject(label, "Changes requested", ["{n} requests"]),
      `<p><b>${esc(who)}</b> (${esc(label)}) asked for changes:</p>${quote(text)}${handEditHtml(item.text)}
       <p><a href="${publishLink("/publishing", { client: clientId, item: item.id })}" style="color:#111">Open this post in Publish</a></p>`,
      { href: publishLink("/publishing", { client: clientId, item: item.id }), label: "Open the post in Publish" },
      [item.id, item.version, text]);
    return null;
  }
  if (action === "choose_picture") {
    if (!["IN_REVIEW", "CHANGES_REQUESTED"].includes(item.status)) return "This post isn't waiting for your review.";
    return clientChoosePicture(orgId, item.id, text, who, signed || null);
  }
  if (action === "approve") {
    if (item.status !== "IN_REVIEW") return "This post isn't waiting for your review.";
    const block = approveBlock(await choiceCount(orgId, item.id));
    if (block) return block;
    await prisma.contentItem.update({
      where: { id: item.id },
      data: { status: "APPROVED", approvedAt: new Date(), approvedBy: who, approvedRole: "client" },
    });
    await addEvent(orgId, item.id, item.version, "approved", "client", who, [text, signed].filter(Boolean).join("\n") || null);
    await notifyReadyForPublishing(orgId, [item.id], who, text ? `approved with the note “${text.slice(0, 200)}”` : "approved");
    return null;
  }
  return "Unknown action.";
}

// ── v0.31.0: client feedback is handled by the team, never rewritten automatically ──

/** The part of the team email that says what to do with the client's feedback. */
export function handEditHtml(before: string): string {
  return `<p>The post was <b>not</b> changed automatically. Edit it in Publish, then send the new version to the client.</p><p style="color:#6b7280;font-size:12px">Current version:</p>${quote(before)}`;
}
