# Publish — email catalogue (v4.65.0 Social / v0.4.0 Publish, 2026-10-26)

Rule (Olivier, 2026-10-26): every Publish email says it comes from **publish.gershon.ai**,
carries a **number**, and has **direct links** into the platform to validate the content.
Two families: **1xx = client emails**, **2xx = internal emails**. Code: `src/lib/publishing-mail.ts`
(identical in the social and publish repos).

- From (internal): `"GC Publish · publish.gershon.ai" <publish@gershon.ai>`
- From (client):   `"GC Publish · publish.gershon.ai" <publish@gershon.ai>` (v0.11.2; was `"Gershon Consulting · publish.gershon.ai"`)
- Reply-To: social@gershonconsulting.com · BCC audit copy: social@gershonconsulting.com
- Subjects (v0.34.1, Gershon.AI email subject standard, Olivier "OK all" 2026-12-01) — EVERY email:
  `Publish by Gershon.AI - <CLIENT> - <What the email is about> - <el1 · el2>`.
  CLIENT = company, never a person (the person is an element); `All clients` for multi-client mail,
  `Gershon Consulting` for Gershon's own operations. Problems start the elements with `⚠ `.
  No prefixes: the PUB-xxx number is only in the body header/footer.
  e.g. client `Publish by Gershon.AI - Altavia - December 2026 posts for review - Alexandre · 6 posts`,
  internal `Publish by Gershon.AI - All clients - Posts not published Dec 1 - ⚠ 13 posts`.
  Built by `pubSubject()` / `clientSubject()` in lib/publishing-mail.ts on top of lib/ga-subject.js
  (identical copy of gershonconsulting/radar supabase/functions/_shared/ga-subject.js).
- Header + footer name publish.gershon.ai, the number and Client/Internal; every link opens publish.gershon.ai
  on the right client (`?client=`) and post (`?item=`). Client review pages: `publish.gershon.ai/review/<token>`.

| No. | Audience | Email | Direct link |
|---|---|---|---|
| PUB-101 | Client | New post to review | client review page |
| PUB-102 | Client | Batch of posts to review | client review page |
| PUB-103 | Client | Autopilot month to validate | client review page |
| PUB-104 | Client | Reminder: posts waiting for approval (after 2 days) | client review page |
| PUB-105 | Client | New version of your post | client review page |
| PUB-106 | Client | New reply on your post review | client review page |
| PUB-201 | Internal | Content inventory (daily, 08:50 NY) — since v0.7.5 sent **only when the state changed** since the last one sent (which companies need attention + level + overdue flags; key `content_inventory_sig:team` in org_settings) | per client: Validate in Publish + Client review page |
| PUB-202 | Internal | Validated — ready for publishing | each post + calendar |
| PUB-203 | Internal | Client commented on a post | the post |
| PUB-204 | Internal | Client asked for changes | the post |
| PUB-205 | Internal | Scheduled post did not go out — **since v0.7.5 a row in PUB-212, not sent alone** | the post (calendar) |
| PUB-206 | Internal | Post may not have gone out — **since v0.7.5 a row in PUB-212, not sent alone** | the post (calendar) |
| PUB-207 | Internal | Post failed to publish (Chrome extension) — **since v0.7.5 a row in PUB-212, not sent alone** | the post (calendar) |
| PUB-208 | Internal | Post failed to publish (connected account) — **since v0.7.5 a row in PUB-212, not sent alone** | the post (calendar) |
| PUB-209 | Internal | Network signed out — posts on hold — **since v0.7.5 a row in PUB-212, not sent alone** | calendar |
| PUB-210 | Internal | Autopilot rewrote posts from comments | Publishing |
| PUB-211 | Internal | Autopilot could not schedule posts | Connections |
| PUB-212 | Internal | **Posts that did not go out (digest)** — one per sweep run: `[PUB-212] N posts did not go out today` (+ "— X signed out"), or `[PUB-212] LinkedIn signed out — N scheduled posts are on hold` when only sign-outs. Table: company, network, what happened, reason, direct link (v0.7.5) | each post (calendar, `?client=&item=`) + calendar |
| PUB-213 | Internal | Personal LinkedIn connection expiring (v0.14.0) | Connections |
| PUB-214 | Internal | Knowledge validation update (v0.16.0): a section was marked "Needs changes" (internal or client check), or every section passed one level. Publish never emails the review links themselves. | Knowledge Base |
| PUB-215 | Internal | Weekly connections report (v0.21.0), Mondays (New York), to report@gershonconsulting.com: companies with no direct LinkedIn/X connection, expired/broken ones, one posting elsewhere, or expiring within 14 days, plus the week's connection changes. | Connections |
| PUB-219 | Internal | **Post failed to publish (immediate alert)** (v0.42.0), to social@gershonconsulting.com (+ the workspace alert address when different): sent by the first sweep after a post fails or misses its window — company, network, scheduled time, reason, what to do. Failures within 10 minutes of an alert are grouped into the next one; once per post, again after a Retry that fails. | each post (calendar, `?client=&item=`) |

PUB-212 (v0.7.5): misses (205), stuck posts (206), failures from the Chrome extension (207) or a connected
account (208) and sign-outs (209) found in one sweep go out as ONE email. Each post is reported once (ledger
`post_alert_ledger` in org_settings): again only after a Retry that fails again, or after 7 days; a sign-out
once per sign-out. Recipient and sender are unchanged (team alert address, internal From).

v0.42.0: 205–208 now go out at once in PUB-219. PUB-212 keeps the sign-outs (209), plus any post whose PUB-219
could not be sent for 30 minutes.

PUB-101/102/103 go to the team (labelled Internal, same number) when the company has no reviewer.
Never reuse or renumber a code. The jobs that send these still run from Social's scheduled workflows
(publishing-daily, publish-sweep, autopilot) until the cron cutover; the emails already identify Publish.
