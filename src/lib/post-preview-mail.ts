/**
 * v0.33.0 — the client review email shows each post exactly as it will look on
 * LinkedIn: author line, full text, and the picture (Olivier 2026-12-01, Altavia
 * December 2026: "we should provide the exact post with the design for the user
 * to review it, with the picture not just the text").
 *
 * Pure HTML builder (email-safe: tables, inline styles, absolute image URLs).
 * Pictures come from the public, key-guarded /api/media/:id?k=… route; pictures
 * still to be chosen by the client come from the token-guarded review route.
 */
export type PreviewPost = {
  id: string;
  title?: string | null;
  text: string;
  textX?: string | null;
  platforms?: string | null;
  scheduledAt?: Date | null;
  media?: { id: string; key: string }[];
  choices?: { id: string; label?: string | null }[];
};

export type PreviewOpts = {
  origin: string; // https://publish.gershon.ai
  author: string; // "Alexandre Rouleau" or the company name
  authorSub?: string | null; // e.g. company name under a person
  reviewToken?: string | null; // needed to show pictures the client must choose
  maxChars?: number;
};

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export function mediaUrl(origin: string, m: { id: string; key: string }): string {
  return `${origin}/api/media/${encodeURIComponent(m.id)}?k=${encodeURIComponent(m.key)}`;
}

export function choiceUrl(origin: string, token: string, postId: string, choiceId: string): string {
  return `${origin}/api/review/${encodeURIComponent(token)}/picture/${encodeURIComponent(postId)}/${encodeURIComponent(choiceId)}`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "•";
}

function dayLabel(p: PreviewPost, i: number): string {
  return p.scheduledAt && !isNaN(p.scheduledAt.getTime())
    ? p.scheduledAt.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" })
    : (p.title || "").trim() || `Post ${i + 1}`;
}

/** One post as a LinkedIn-style card (author, text, picture). */
export function postPreviewHtml(p: PreviewPost, i: number, o: PreviewOpts): string {
  const max = o.maxChars ?? 3000;
  const raw = (p.text || "").trim();
  const body = raw.length > max ? `${raw.slice(0, max).trimEnd()}…` : raw;
  const media = p.media || [];
  const choices = p.choices || [];

  let picture = "";
  if (media.length) {
    picture = media
      .slice(0, 4)
      .map((m) => `<img src="${esc(mediaUrl(o.origin, m))}" alt="Post picture" width="552" style="display:block;width:100%;max-width:552px;height:auto;border:0">`)
      .join("");
  } else if (choices.length && o.reviewToken) {
    const w = Math.floor(100 / Math.min(choices.length, 3));
    const cells = choices
      .slice(0, 3)
      .map(
        (c, k) => `<td width="${w}%" style="padding:4px;vertical-align:top;text-align:center">
          <img src="${esc(choiceUrl(o.origin, o.reviewToken as string, p.id, c.id))}" alt="Picture option ${k + 1}" width="176" style="display:block;width:100%;height:auto;border:1px solid #ddd;border-radius:4px">
          <div style="font-size:12px;color:#555;margin-top:4px">Option ${k + 1}${c.label ? ` · ${esc(c.label)}` : ""}</div></td>`,
      )
      .join("");
    picture = `<div style="padding:10px 12px 4px;font-size:13px;font-weight:bold;color:#b45309">Choose the picture for this post (on the review page):</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cells}</tr></table>`;
  } else {
    picture = `<div style="padding:10px 14px;font-size:13px;color:#999;font-style:italic">(no picture)</div>`;
  }

  const xText = (p.textX || "").trim();
  const onX = (p.platforms || "").toUpperCase().includes("TWITTER") && xText && xText !== raw;
  const xBlock = onX
    ? `<div style="margin-top:8px;padding:10px 12px;background:#f7f7f7;border-radius:6px;font-size:13px;color:#333">
        <b>X version</b> (${xText.length} characters):<div style="white-space:pre-wrap;margin-top:4px">${esc(xText)}</div></div>`
    : "";

  return `<div style="margin:18px 0">
  <div style="font-size:13px;font-weight:bold;color:#d11200;margin-bottom:6px">${i + 1}. ${esc(dayLabel(p, i))}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:552px;border:1px solid #dcdcdc;border-radius:8px;border-collapse:separate;background:#fff;font-family:Arial,Helvetica,sans-serif">
    <tr><td style="padding:12px 14px 6px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle"><div style="width:44px;height:44px;border-radius:22px;background:#0a66c2;color:#fff;font-weight:bold;font-size:16px;line-height:44px;text-align:center">${esc(initials(o.author))}</div></td>
        <td style="vertical-align:middle;padding-left:10px">
          <div style="font-size:14px;font-weight:bold;color:#111">${esc(o.author)}</div>
          ${o.authorSub ? `<div style="font-size:12px;color:#666">${esc(o.authorSub)}</div>` : ""}
          <div style="font-size:12px;color:#666">LinkedIn · ${esc(dayLabel(p, i))} · 🌐</div>
        </td></tr></table>
    </td></tr>
    <tr><td style="padding:6px 14px 12px;font-size:14px;line-height:1.45;color:#191919;white-space:pre-wrap">${esc(body) || "<i>(no text)</i>"}</td></tr>
    <tr><td style="padding:0;border-top:1px solid #eee">${picture}</td></tr>
    <tr><td style="padding:8px 14px;border-top:1px solid #eee;font-size:13px;color:#666">👍 Like &nbsp;&nbsp; 💬 Comment &nbsp;&nbsp; 🔁 Repost &nbsp;&nbsp; ✉️ Send</td></tr>
  </table>
  ${xBlock}
</div>`;
}

export function postsPreviewHtml(posts: PreviewPost[], o: PreviewOpts): string {
  return posts.map((p, i) => postPreviewHtml(p, i, o)).join("");
}

/** Who the post appears from: the person for a personal /in/ profile, else the company. */
export function previewAuthor(company: string | null | undefined, reviewerName: string | null | undefined, linkedinUrl: string | null | undefined): { author: string; authorSub: string | null } {
  const co = (company || "").trim() || "Company";
  if (linkedinUrl && /linkedin\.com\/in\//i.test(linkedinUrl) && (reviewerName || "").trim()) {
    return { author: (reviewerName as string).trim(), authorSub: co };
  }
  return { author: co, authorSub: null };
}
