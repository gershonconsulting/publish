# Publish (publish.gershon.ai) — status
Last updated: 2026-12-24 (v0.43.0 Ask Claude)


## v0.43.0 — Ask Claude: report a bug or ask for a change from inside Publish (Olivier 2026-12-24)
- ✅ Button on every signed-in page. Claude answers in French or English, can look up posts, companies, publishing status and earlier reports (read-only), then prepares a report: page, company, post, app version, browser errors, original words
- ✅ Nothing is sent until the person presses "Send report" (name required: the login is shared). It goes to the Reports list and by email to social@ (PUB-220). A report never changes Publish: each fix still needs Olivier's approval
- ✅ Claude API: claude-opus-5-6, fallback claude-opus-5-5, never Fable. lib/ask-claude(-model).ts, lib/app-reports.ts. Stored in org_settings (ask_claude:*, app_report:*), no schema change. Chats kept 30 days; opus-5-6 needs 30-day data retention at Anthropic
- ✅ tests/ask-claude.test.mts (7), tsc clean, next-on-pages build OK
- ❌ ANTHROPIC_API_KEY: not set. Olivier adds it as an Actions secret in the social repo, and deploy-siblings.yml passes it to Pages. Without it the panel says it is not switched on
- ❌ Merge + deploy (Olivier's "ship it"), then one real question and one real report: the live Claude API has not been called yet


## v0.42.1 — Next.js security upgrade + tests gate the deploy (2026-12-24)
- ✅ next / eslint-config-next 15.0.3 -> 15.5.31, next-auth 4.24.11 -> 4.24.15, plain `npm audit fix`. No schema change, no feature change.
- `overrides`: @cloudflare/next-on-pages caps Next at 15.5.2; the override lets the deploy's `npm ci` accept 15.5.31. wrangler pinned to 4.81.1 (already locked): newer 4.x refuses Node 20, which the deploy uses.
- ✅ `npm test` (scripts/run-tests.mjs): 260 tests. It runs as `prebuild`, so a failing test stops the deploy build in the social repo (checked: exit 1). New .github/workflows/ci.yml for PRs and main.
- Checked on Node 20 from a clean copy: npm ci, tsc, tests, next-on-pages build; served locally: /published -> /login, /api/clients 401 without a real session, /login renders.
- ❌ Merge, then deploy from the social repo (branch deploy/publish). ❌ Left: jspdf 2 -> 4 and jspdf-autotable 3 -> 5 (major), build-tool advisories with no fix.

## v0.42.0 — social@ is emailed as soon as a post fails (Olivier 2026-12-23: "une alerte par e-mail automatique à destination de social@ dès qu'un post passe en statut failed")
- ✅ Before: failures were only in PUB-212, once a day from 10:00 New York — a post failing at 11:30 was reported the next morning
- ✅ PUB-219 (lib/failure-alert.ts): sent by the first sweep that sees the failure (every minute while a publishing Chrome is on, else the 15-min cron). Covers extension failure, connected-account failure, never reported back, not published in time. Company, network, time, reason, what to do, link to the post
- ✅ One email per sweep; failures within 10 min of an alert are grouped into the next; once per post, again after a Retry that fails
- ✅ PUB-212 keeps the sign-outs, and any post whose PUB-219 could not be sent for 30 min
- ✅ tests 260/260 (failure-alert 4 new, real sweep()), tsc clean, next build OK; no schema change
- ❌ "Not published in time" is only known after the grace period (default 120 min after the scheduled time)
- ❌ Merge + deploy (Olivier's "ship it"), then check the first real alert.

## v0.41.0 — messages to the client under each post (Aina 2026-12-23: "affiche sous chaque post les commentaires destinés au client … Le client doit pouvoir les lire et y répondre")
- ✅ Post panel: "Internal note" (default) or "To the client". A message to the client = content_comments.kind "client_message" (no schema change), shown with its author's name under the post on every review / approval link, links already sent included
- ✅ The client answers under the post, approved / published posts too; the answer lands in the same thread in Content & review (+ PUB-203 to the team, as before). Status never changes from a reply
- ✅ Comments written before v0.41.0 never said who they were for → they stay internal (Olivier 2026-11-10: internal exchanges never shown). "Show to client" / "Hide from client" on each team comment; no email when sharing
- ✅ Fixed on the way: an internal comment on a post waiting for review was EMAILED to the reviewer, text included. Now only messages to the client are; a new version written from a note is announced without quoting the note. The email opens on that post
- ✅ A message to the client never triggers the AI rewrite
- ❌ Merge + deploy (Olivier's "ship it"), then click "Show to client" on the existing comments meant for the client (Altavia first)

## v0.40.1 — posts shared through Approvals stayed in Draft (Olivier 2026-12-23, Altavia: the client could not approve them on the link)
- ✅ Cause (code): only creating/saving a link submitted its posts. Links older than v0.31.0 never did, and any later edit (text, picture) put a shared post back to Draft
- ✅ lib/approval-sync.ts: drafts of a link go to "Waiting for validation" when the client opens the link and when the team opens Approvals; an edited / re-pictured post on a link returns to the client at once. No email. Same link
- ✅ Left alone: "Changes requested" (team's turn), "Back to draft" pressed by the team, INTERNAL companies (they auto-approve after 48 h), posts not ready — Approvals shows those with the reason
- ✅ An approval carries the version on the client's screen; a post changed meanwhile is refused and reloaded. Team preview shows a disabled Approve button
- ✅ tests/approval-sync.test.mts (real routes, in-memory DB); no schema change
- ❌ Merge + deploy (Olivier's "ship it"), then check the Altavia link

## v0.40.0 — no content for companies we stopped working with (Olivier 2026-12-21: "We can stop creating content for the companies we stop working for")
- ✅ Client dashboard → "We stopped working with <company>" (reason optional) / "Working with them again". Stored in org_settings client_ended:<clientId> — NOT Client.status, so Social (shared table, still watches e.g. Urban Factory) is untouched. lib/client-ended(-model).ts
- ✅ Ended = no Autopilot month, no Fill the gap, no new post, no submit / review-batch email, no approval link, nothing scheduled (scheduleItem refuses); posts scheduled for later go back to Approved with a note (nothing deleted). No inventory warning, reviewer reminder, PUB-215 connection line or PUB-213 expiry for them. All clients views leave them out; menu shows them under "Former clients"; their own dashboard still opens
- ✅ POST /api/matrix-stats/client-ended {secret, clients:[{company,status,emails,end_date,client_no}], dry} — client registry (task project) former/ended → ended "by Client registry"; active undoes only what the registry ended. Same secret as /api/matrix-stats
- ✅ tests 250/250 (client-ended 6 new), tsc clean, next build OK; no schema change
- ❌ Merge + deploy (Olivier's "ship it"), then run the registry sync once (registry 2026-12-21: ended Enzymicals AG, Urban Factory; former APM Music, Ducrocq, Milvue, Narratio AI, EdFlex, Global Snus, Manoeuvre Group) and schedule it daily

## v0.38.0 — "X/Y posts approved" on each approval link (Olivier 2026-12-07: "affiche 3/8 posts approuvés … sans avoir à ouvrir chaque demande")
- ✅ Approvals list (desktop table "Approved" column + mobile cards): badge X/Y, grey 0, amber partial, green all
- ✅ Counted from each post's CURRENT status at every load (lib/approval-links-model.ts approvalProgress): APPROVED, SCHEDULED, PUBLISHED, PARTIAL count; back to validation → stops counting; deleted posts leave both numbers. One query for all links
- ✅ List refreshes every minute and when the tab regains focus
- ✅ tests (approval-links 7/7), tsc clean, next build OK; no schema change
- ✅ Live 2026-12-07 (Olivier "ship it"): merged PR #70 (publish@ef242d2), deployed social deploy/publish@b324545 — /api/ping 0.38.0 build 78
- ❌ Not seen in the Approvals list on live yet (no signed-in Publish browser reachable)

## v0.36.1 — @Altavia found nothing (Olivier 2026-12-02: "No LinkedIn page found with that name", URL after @ did not work either)
- ✅ Cause: the page lookup used ONE LinkedIn connection (could be a personal profile or an expired token) and hid LinkedIn's refusal as "not found"; the URL fallback used the same lookup; numeric page addresses were rejected
- ✅ Fix (lib/mentions.ts): every connection tried in turn (company-page, still valid first; personal last; max 5) until LinkedIn answers; plain vanityName call (v2 `original~` decoration dropped); numeric address → organizationsLookup by id; nothing answers → page's public HTML (name + organization id), best effort
- ✅ Editor says what LinkedIn answered (error / no connection / no page at this address) instead of "not found"
- ✅ tests/mentions.test.mts 8/8 (new: pasted addresses by name / by id), tsc clean
- ❌ Check live with @Altavia once a signed-in Publish browser is reachable

- ❌ 2026-12-02 branch ui/bigger-user-name, PR waiting for Olivier's OK: signed-in name in the header is now bigger/bold/dark (was 13px medium white). CSS only.

## v0.36.0 — @ mentions of company pages in the editor (Olivier 2026-12-01, LinkedIn first; PR #60 approved "All ok" 2026-12-02, merged with main as 0.36.0 because 0.33.0–0.35.0 shipped meanwhile)
- ✅ Post editor (new post + post panel, also used by Approvals → Edit post): type @ + first letters → LinkedIn pages with logo (when LinkedIn gives it) and page address / page id; ↑↓ Enter/Tab to pick, Esc to close
- ✅ Suggestions: pages used before (li_mention_lib) → our companies' @tag pages → pages of every LinkedIn connection → learned page names → LinkedIn organization lookup by page address (vanity guesses from the name, or a pasted linkedin.com/company/… URL). LinkedIn has no public page-name search
- ✅ Picked pages saved per post in org_settings post_mentions:<contentId> (no schema change), kept through draft / edit / schedule; pruned to the @names still in the text
- ✅ Publishing: API route → little-text mention @[Name](urn) for every picked page + company tag (longest name first); Chrome extension route → segments typed and picked from LinkedIn's list (existing extension 0.3.0, matches by name)
- ✅ Editor warnings: @name typed without a pick = plain text on LinkedIn; company tag without page id; post not going to LinkedIn; main text used on X (X tags are @handles)
- ✅ After merging main: tests 231/231 (mentions 7), tsc clean, next build OK
- ❌ Extension route picks by name in LinkedIn's list — two pages with the exact same name may pick the wrong one (API route uses the page id)

## v0.35.0 — each client's own picture library (Olivier 2026-12-02: "for them to store their own library of pictures so we can use their pictures rather than ours. And then we pick and choose from the content which one is the most appropriate" — Altavia first, then all clients)
- ✅ Publish → Picture library (client menu; "Picture libraries" in the workspace menu with counts): add many pictures at once (resized in the browser ≤ 2048 px JPEG + 480 px thumbnail), name / what it shows / words, remove, "used in N posts"
- ✅ Client side: /review/<token>/library ("Your picture library" link on the review page) — same LinkedIn door as the review link; reviewers add / edit / remove; team sees a preview; every change in the Review log (library_added / edited / removed)
- ✅ Picking: the 3 picture options and Autopilot (attachBestPicture, "client asks for another picture") use the client's pictures FIRST, best fit for the post (post words vs tags ×3, description ×2, name ×1; plurals/accents tolerated), least-used first on ties, never the picture the post already has; stock photos only fill empty slots, AI last
- ✅ No words given → Workers AI (llava / uform vision) describes the picture from its thumbnail, words taken from that; marked "described automatically"
- ✅ Stored in org_settings pic_lib:<clientId|ws> (index) + pic_lib_img:<scope>:<id> (bytes) — no schema change; 300 pictures / company, 5 MB / picture
- ✅ lib/picture-library-model.ts (pure, 13 tests), lib/picture-library.ts; tests 224/224, tsc clean, next build OK
- ✅ Live 2026-12-02 (Olivier "Go" + "2"): merged PR #64 (publish@67d1a8f), deployed social deploy/publish@559d862 (build 72; ping still said 0.34.1 because PRODUCT_VERSION was not bumped — fixed in the next deploy). Checked live: /review/<token>/library and /picture-library answer, anonymous calls to both library APIs refused, /picture-library sends to sign-in
- ❌ Not yet tried with a real upload on live (AI descriptions by Workers AI untested in production)
- ❌ Note to Alexandre with his library link: drafted for Olivier 2026-12-02, sent only on his Send. Altavia's photos not loaded yet

## v0.34.0 — review links: LinkedIn sign-in, access check, log (Olivier 2026-12-01: "Approved by Olivier when it is done by the user is confusing … logged in using his LinkedIn connect … validate he has right to access … KEEP a log")
- ✅ /review/ and /kb-review/ pages ask "Sign in with LinkedIn" first (same LinkedIn app + single callback, state mode "reviewer"; signed cookie pub_reviewer, 14 days; no Publish account). The typed "Your name" box is gone — names on approvals/verdicts are the LinkedIn name
- ✅ Access (lib/review-access-model.ts, pure): client link → reviewer email (Connections), anyone at that email's company domain (not gmail & co.), people/emails/domains allowed in Review access. Others → "Access requested", PUB-218 to the team, nothing of the content returned. ki_ links → Gershon team only. A team member signed in to Publish sees a client link as PREVIEW (buttons off)
- ✅ Log per company in org_settings review_log:<clientId|ws> (1000 lines): signed in, opened (once / 30 min), preview, refused, access asked/granted/refused, approved, approved all, changes asked, commented, picture chosen, knowledge correct/changes/edited — with IP country
- ✅ Publish → Review access & log (client menu + workspace): requests (Allow / Refuse), who may open, add email/domain, the log. Approvals show "· signed in with LinkedIn" when verified
- ✅ tests 208/208 (7 new), tsc clean, next build OK; no schema change
- ✅ Live 2026-12-01: build 70 (0.34.0), merged publish@e7753ce, deployed social deploy/publish@faf6127. Checked live: anonymous → 401 sign in (no content), team → preview + POST 403, Altavia log + rules (arouleau@altavia.co, altavia.co)
- ❌ Companies with no reviewer email (e.g. Flying Secoya): their first visitors arrive as requests — allow them in Review access

## v0.33.0 — review emails show the exact post, picture included (Olivier 2026-12-01, Altavia December 2026: "provide the exact post with the design … with the picture not just the text")
- ✅ PUB-101 / PUB-102 / PUB-103: each post rendered as a LinkedIn card — author (person for an /in/ profile, else company), day, full text (PUB-101 used to cut at 1200 chars), picture via /api/media/:id?k=… ; pictures still to choose shown as the 3 options (review-token route); X version when different
- ✅ lib/post-preview-mail.ts (pure, 6 tests), previewPostsFor (picture-choices.ts), previewHtmlFor (publishing-review.ts; falls back to text-only on error)
- ✅ tests 201/201, tsc clean, next build OK; no schema change
- ✅ Live 2026-12-01: build 69 (0.33.0, with 0.32.0), merged publish@af0c263 — applies to every client (Olivier: "the same thing for all clients")

## v0.32.0 — no automatic scheduling of approved posts (Olivier 2026-11-30: "Il faut enlever le schedule automatique des posts approuvés" — Altavia: approved → scheduled next day)
- ✅ Autopilot schedules approved posts by itself for INTERNAL companies only (lib/auto-schedule.ts). A client-approved (CAMPAIGN) post stays "Approved", planned day kept; the team schedules it (post panel → Schedule)
- ✅ Posts the system had scheduled by itself (CAMPAIGN, Autopilot, no "scheduled" event by a person, >15 min ahead) go back to "Approved" on the next Autopilot run, with a note on the post
- ✅ 4 tests (tests/auto-schedule.test.mts); no schema change

## v0.31.0 — Aina's Approvals requests (2026-11-27)
- ✅ Approvals → "Edit" on every link: change name and selected posts; same URL. "Edit post" on each post opens the post editor in place (text, X text, picture)
- ✅ Creating/saving a link puts its "To do" / "Changes requested" posts straight in "Waiting for approval" (IN_REVIEW, batch = link name), no email; not-ready posts (no picture…) listed with the reason. Approved/published keep their status
- ✅ Client comments / change requests are NEVER rewritten automatically any more (Intelligence was unreliable): logged, team emailed "edit in Publish and send the new version"; review page wording updated
- ✅ tests 191/191, tsc clean; no schema change

## v0.30.0 — Approvals: named, reusable links with an exact content selection
- Approvals in the global and client menus: Create approval link, request name, client or workspace, search and optional status filter. All posts are selectable, including old published posts; filtering keeps checked selections.
- Each request saves immutable post IDs in `org_settings` (`approval_link:ga_<random token>`). No schema change, status mutation or email on creation. Existing automated review links retain their behavior.
- The saved link displays exactly its selection regardless of later status/date/batch changes. Deleted posts are omitted without falling back to other content. Full previews remain readable after approval.
- History includes name, client/workspace, creation date and selected count, with Open link and Copy link returning the original URL. Link actions and picture choices are bounded by saved IDs and workspace ownership.
- Validation: 19 targeted approval/review/feature-status tests passed, TypeScript clean, production build passed, browser smoke test with fixture content (create, filters, copy, open, approve, reload). Pending merge/deploy and live validation.

## v0.29.0 — content folder link in the Knowledge Base (Olivier 2026-11-26: "In knowledge base, we need a link to a folder to upload content from.")
- ✅ KB → company → "Content folder": up to 10 links (Google Drive, Dropbox, SharePoint, OneDrive, Box, any https), name + "Open folder"; first = main
- ✅ "Open content folder" button next to the title on every KB section of that company; menu shows the count, amber dot when empty
- ✅ Stored in kb:<clientId> JSON (folders[]) — no schema change; invalid links refused (lib/kb-folders.ts, 3 tests)
- ❌ Add each client's folder link (team, from what the client shared)

## v0.28.1 — all free photo libraries (Olivier 2026-11-25: "What about all options unsplash pixabay etc")
- ✅ Picture options search Unsplash, Pexels, Pixabay (each only when its key is set) + Openverse; best 3 real photos across all, AI only for empty slots
- ✅ Unsplash download_location is called when a photo is used (Unsplash API guidelines); photographer credit kept
- ✅ No key set → that source is skipped silently (Openverse + AI as before); tests 173/173, tsc clean, next build OK; no schema change
- ❌ HELD: keys to add as Cloudflare Pages env (project gershon-publish, production): UNSPLASH_ACCESS_KEY, PIXABAY_API_KEY — Charles; Olivier OK on stock photos in client posts (licence/credit); PEXELS_API_KEY when Pexels reopens

## v0.28.0 — Altavia feedback (Olivier 2026-11-25)
- ✅ Review link shows only the posts of the email (batch / post); bare link = waiting posts + their batch. No "other posts" toggle, never PUBLISHED/PARTIAL posts (lib/review-focus reviewScope, applied in /api/review/:token)
- ✅ Deleting a planned post records its NY day in org_settings skip_days:<clientId>; Autopilot (coveredDays), Fill the gap (fillGaps + gaps list) skip it — holidays no longer refilled (lib/skip-days*.ts)
- ✅ tests 172/172, tsc clean, next build OK; no schema change
- ❌ Days deleted BEFORE v0.28.0 are not remembered — delete those posts once more
- ❌ No UI yet to "release" a kept-empty day (releaseDays exists) — a post created by hand on that day works anyway

## v0.27.0 — the client chooses the picture (Olivier 2026-11-25: "Give us the option to load 3 pictures for the client to validate")
- ✅ Post panel → "Let the client choose": load up to 3 pictures (files), or "Let the client choose among these 3" from the picture options
- ✅ Review link: "Choose the picture for this post" with 3 pictures; the chosen one becomes the post's picture (others dropped), logged in the thread
- ✅ Approve blocked until a picture is chosen; "Approve all" approves the others and says how many still need a picture choice
- ✅ Pictures to choose count as "the picture" for Send for review (requireImage)
- ✅ Stored in org_settings pic_choices:<postId> (no schema change); public bytes at /api/review/<token>/picture/<post>/<id> (token-scoped)
- ✅ lib/picture-choices-model.ts (pure, 5 tests); tests 168/168, tsc clean, next build OK
- ❌ Pexels: new API keys paused by Pexels (2026-11-25) — v0.26.0 runs on Openverse + AI fallback

## v0.26.0 — 3 picture options per post, real photos first (Olivier 2026-11-25: "not satisfied with the pictures … offer the user 3 options of as less as possible AI generated pictures … the user will select one before submitting for validation")
- ✅ Post panel → "Choose the picture (3 options)": 3 cards, each labelled Real photo · <source> (credit + licence link) or AI-generated; "3 others"; own search words
- ✅ Sources best first: Pexels (only if env PEXELS_API_KEY) → Openverse StockSnap/rawpixel CC0 (shorter searches) → Openverse Flickr/Wikimedia (commercial use) → Workers AI only for empty slots. Logos/stickers/vectors skipped
- ✅ Options kept in org_settings pic_options:<postId> (no schema change); choice logged on the post with the credit
- ✅ Autopilot semi mode + Fill the gap: no AI picture attached any more — the 3 options are prepared, the team picks before "Send for review" (requireImage still blocks review without one). Team email says so
- ✅ No one to choose (Autopilot auto mode, client asks for another picture): best real photo attached, AI only as last resort
- ✅ lib/picture-options.ts (pure, 8 tests), lib/picture-options-db.ts, API /api/publishing/content/:id/picture-options; tests 163/163, tsc clean, next build OK
- ❌ Without a Pexels key the real-photo choice is thin for niche topics (biotech, cyber) → AI fills; add PEXELS_API_KEY to the Pages project


## v0.25.2 (was PR #40 v0.23.2) — client review emails show the posts; new subject (Olivier 2026-11-23)
- ✅ "No content in the email!": PUB-102 (batch) and PUB-103 (Autopilot month) listed only titles like "10-12" → now each post's day (New York) + full text (lib/publishing-mail postsDigestHtml)
- ✅ Subject = "Publish by Gershon.AI - <Company (First name)> - <Month YYYY>" (was "Gershon Consulting Publish …")
- ✅ tests 138/138, tsc clean, next build OK; no schema change
- ❌ social repo has an identical publishing-mail.ts (old subject) — align it next time Social is touched

## v0.25.1 — review link = the posts of the email (Olivier 2026-11-24, Amphasys PUB-102 December: "Les posts affichés … ne correspondent pas aux posts sélectionnés pour review")
- ✅ Cause: /review/<token> listed every post of the company (60 for Amphasys) with the old "October 2026" batch (26 posts, still IN_REVIEW) on top; "Approve all" approved all 38 waiting posts
- ✅ Emails now link to /review/<token>?batch=<name> (PUB-102, PUB-103) or ?post=<id> (PUB-101; grouped PUB-101s drop it). Page shows only those posts, others behind "Show the other N posts"; Approve all sends the ids shown
- ✅ API reads waiting posts (take 300) separately from history (take 100) — a batch can no longer fall off the list
- ✅ lib/review-focus.ts (pure, 7 tests); tsc clean; no schema change
- ❌ Amphasys: 26 posts of "Amphasys — October 2026" still IN_REVIEW with November dates already passed — decide: withdraw or keep

## v0.25.0 — weekly feature status PUB-217 (Olivier 2026-11-24: "Send the status of all features to social@ … Red started, Orange pending validation, Green done weekly")
- ✅ Every Monday (New York) the daily cron emails social@gershonconsulting.com (env FEATURE_STATUS_TO overrides): 🔴 started · 🟠 pending validation · 🟢 done (NEW = changed in last 7 days; greens >30 days folded into a count)
- ✅ Once per Monday (OrgSetting feature_status_week + Resend Idempotency-Key). Preview: GET /api/publishing/feature-status (?format=html); send now: cron POST ?featureStatus=1
- ✅ RULE: update src/lib/feature-status-data.ts in the SAME commit as any feature work (state + since date) — the email is only as true as that list
- ✅ lib/feature-status-model.ts (pure, 4 tests); no schema change

## v0.24.1 — no weekend publishing, any client (Olivier 2026-11-24: "We don't publish content during week-ends for any clients")
- ✅ Working days only is no longer a setting — always on (scheduleItem, Autopilot plan, Fill the gap)
- ✅ Weekend cleanup (clearWeekends) runs for EVERY company each Autopilot step, Autopilot on or off
- ✅ Sweep moves any SCHEDULED delivery on Sat/Sun (NY) to Monday, same time, before publishing (moveWeekendDeliveries)
- ✅ API route and extension never publish on Sat/Sun NY; "Retry" on a weekend waits for Monday
- ✅ weekend-off tests 3/3; no schema change

## v0.24.1 — Calendar: posts are clickable (Olivier 2026-11-24: "The posts are not clickable on the calendar view") ✅
- Each post line inside a day box on /publishing/calendar opens the post panel directly (before, the day box was one button that only selected the day).
- Day box is now a div role=button (no nested buttons); Enter/Space still selects the day.

## v0.24.0 — real @company tag on the browser route (Olivier 2026-11-24, option "2")
- ✅ /api/extension/publish/due sends `segments` for LinkedIn posts carrying the company tag (lib/company-tag.ts liSegments, 3 tests)
- ✅ Extension 0.3.0: pastes the plain pieces, TYPES "@Name", picks the company in LinkedIn's suggestion list → real tag; no suggestion → plain "@Name", post still goes out; 3rd try = old plain paste
- ✅ Result reports `tags`; the post history says "tagged (linked to the page)" or "stayed plain text"
- ✅ tsc clean, tests 138/138, next build OK (public/publish-extension-v0.3.0.zip); no schema change; older extensions ignore `segments`
- ❌ Extension folder on Olivier's computer (publish-chrome-extension) must get the 0.3.0 files — self-update then reloads it
- ❌ First live LinkedIn post through the browser: check the tag is a link (LinkedIn's suggestion list selectors are a best guess)

## v0.23.1 — monthly client email ONCE per client per month (nightly 2026-11-20, HOLD: client-facing)
- Resend: arouleau@altavia.co got 4 emails "Gershon Consulting Publish - Altavia (Alexandre) - November 2026":
  11-17 19:53Z PUB-103 (month, 10 posts) · 11-18 18:01Z PUB-105 (new v4) · 18:24Z PUB-101 (same v4 again) · 19:23Z PUB-103 AGAIN
- ✅ Cause 1: autopilot submitMonth() had no "sent" marker + random Idempotency-Key → every step that found new month drafts re-sent PUB-103
- ✅ Fix: org_settings `monthly_sent:<YYYY-MM>:<clientId>` claimed atomically before sending (released on failure) + Resend Idempotency-Key `publish-monthly-<clientId>-<YYYY-MM>` (lib/monthly-once.ts, monthly-once-db.ts)
- ✅ Cause 2: a version already announced by PUB-105 was announced again by PUB-101 → marker `client_announced:<item>@<version>#<pictures>`; a new picture still notifies
- ✅ tests 135/135 (monthly-once 10/10 reproduces the 2x PUB-103), tsc clean, next build OK; no schema change
- ❌ Not merged / not deployed — on Olivier's OK list. Posts Autopilot adds to an already-announced month are on the same review page, no second month email

## v0.23.0 — Knowledge links for every client (Olivier 2026-11-19: "Complete the knowledge Base for everyone… share a dedicated link to all clients so they can validate")
- ✅ Workspace → Knowledge links (/knowledge-links): one line per company — empty sections, client progress, client link (copy/open), "Copy all client links"
- ✅ "Fill empty sections" drafts missing parts with Intelligence (overwrite:false — never replaces written text); style/brand retried alone so their reason shows
- ✅ Client link can be opened without the internal check: POST /api/knowledge-base/links {release:"all"|clientId}, POST …/<id>/validation {release:true}; state.releasedBy recorded; internal link keeps working
- ✅ GET /api/knowledge-base/links; Validation tab shows "Still empty" + "Open the client link now"
- ✅ Brand from websites ignores WordPress/Bootstrap/test colours and icon fonts (FRAMEWORK_COLORS, isIconFont)
- ✅ No schema change (OrgSetting JSON); tsc clean, tests 125/125, next build OK
- ❌ Writing style needs the company's pre-takeover posts in social.gershon.ai; brand needs a readable website — companies without either stay incomplete until the client shares material

## v0.22.0 — semi-autopilot, working days only, @company tag (Olivier 2026-11-19)
- ✅ Autopilot mode "semi" (default): the written month stays DRAFT; ONE PUB-216 email per company/month to the team
  with a link to its Content & review; the team sends it to the client ("Send for review"). "Full" = old behaviour
- ✅ Working days only: Autopilot plans Mon–Fri; scheduleItem moves any Sat/Sun post to Monday same NY time;
  runway slots capped at 5/week; Intelligence "Fill the gap" skips weekends; Autopilot objective 7 → 5
- ✅ Existing weekend posts (daily Autopilot step): moved to the next free weekday; unseen Autopilot/Intelligence
  drafts with no free day that week are deleted (≤40 per run)
- ✅ @company: tag added when a post is sent for review (reviewer sees it), when Autopilot/Intelligence write it, and
  at scheduling; never on the company's own page/X account. LinkedIn API → real mention when the page number is known
  (Connections → company → "Company tag"); browser route → plain "@Name" text
- ✅ tsc clean, tests 114/114, next build OK
- ❌ Set Altavia's tag: LinkedIn page number + X handle (Alexandre posts as himself → Altavia tagged)


## v0.21.0 — Weekly connections report PUB-215 (Olivier 2026-11-19: "Warning of lack of connections weekly by email to report")
- ✅ Every Monday (New York) the daily cron emails report@gershonconsulting.com (env CONN_REPORT_TO overrides):
  per company 🔴 not connected / expired / stopped working, 🟠 posts elsewhere / expires ≤14 days / no destination, 🟢 OK; + this week's connection changes
- ✅ Once per Monday (OrgSetting conn_report_week + Resend Idempotency-Key); LinkedIn groups = extension only, not a gap
- ✅ Preview: GET /api/publishing/conn-report (?format=html); send now: cron POST ?connReport=1
- ✅ lib/conn-report-model.ts (pure, 8 tests), lib/conn-report.ts; no schema change; tsc clean, 117/117, build OK

## v0.20.0 — Connection history per company (Olivier 2026-11-17: "I don't know when these pages were disconnected")
- ✅ Every change to a company's direct connections (LinkedIn page, personal LinkedIn, X) is logged with date + who:
  connected / reconnected / disconnected / stopped working / working again / expired / page changed
- ✅ Store: OrgSetting `connlog:<clientId>` (plain JSON, no tokens, last 300 events); hook in saveLinked (lib/conn-log.ts)
- ✅ Expiries nobody saves are written by the daily cron and on every read, dated at the real expiry
- ✅ Before today: current connections logged with their own connect date ("reconstructed"); "last post through the
  connection" and "last failed post" shown as proof of when it last worked
- ✅ UI: company Connections → "Connection history"; All connections → one line per company (latest LinkedIn/X event)
- ✅ GET /api/publishing/conn-log[?clientId=]; tests 109/109 (after main 0.19.3 merge), tsc clean, next build OK
- ✅ 2026-11-18 merged PR #31 (main db37aba, approved by Olivier "All 10"); npm ci, tsc clean, 109/109, build OK; deploy line 12:48Z → live 0.20.0 at 12:51Z (ping commit e80c822). No schema/migration step (OrgSetting JSON only)
- ❌ Past disconnections (before 2026-11-17) were never recorded — only the evidence above can date them

## v0.19.3 — one PUB-203 / PUB-204 per burst (nightly 2026-11-18)
- ✅ Resend 2026-11-17: [PUB-203] Altavia x4 in 2 min to social@ → now ONE email (held on arrival, sent when quiet 10 min, cap 60 min), like PUB-202
- ✅ PUB-204 also held on arrival (2026-11-10 x4 replay: 2 → 1); same Idempotency-Key per (post version, comment)
- ✅ Recipients: team inbox only (alertEmail / social@gershonconsulting.com); client emails unchanged
- ✅ tsc clean, tests 101/101, npm run build OK
- ✅ v0.19.2 went live 2026-11-18 02:5xZ (build 42, social@7a2250b) after a 2nd deploy line; the 02:21Z request (build 41) never went live

## v0.19.2 — clickable Connections (Olivier 2026-11-17)
- ✅ X + personal LinkedIn connect cards: company name → its Connections; account → x.com / linkedin.com/in profile; connect link shown as a link
- ❌ Duplicate "Amphasys Bioprocessing" (created 2026-11-16, 0 posts, not connected) next to "Amphasys" (52 posts, @Amphasys + Markus connected) — archive only on Olivier's OK

## v0.19.1 — Connections split (Olivier 2026-11-17)
- ✅ Picked company → Connections shows only that company: its LinkedIn/X lines with ✅/❌, its personal LinkedIn + X connect links
- ✅ "All connections" (every company, Chromes, your pages, API) moved to Workspace, above Intelligence
- ✅ tsc clean, tests 97/97, next build passes

## v0.19.0 — clickable links to published posts (Olivier 2026-11-17)
- ✅ Client dashboard: "Published" card — every post that went out in the window, newest first, "Open on LinkedIn/X"
- ✅ lib/published-links.ts: post URL → X status id → page/profile it was posted on; "Link not recorded" otherwise
- ✅ "Went out" tile jumps to the list; tsc clean, tests 97/97, next build OK

## v0.18.6 — Resend retry (PR #28, merged 2026-11-16)
- ✅ lib/resend-send.ts: every Resend send retries network/429/5xx 3x (1s/4s/10s) with the same Idempotency-Key; 4xx not retried; final failure logged
- ✅ tsc clean, tests 92/92, next build passes
- ✅ Merged 2026-11-16 (publish@d9775cd); deploy requested via social deploy/publish (see /api/ping for the live version)

## v0.18.5 on main — merged 2026-11-14 (Olivier 03:24 ET: "Do them, release them. I test tomorrow")
- ✅ #25 v0.18.3: no more "<!DOCTYPE … is not valid JSON" — lib/api-call.ts callApi() retries once on HTML/429/5xx,
  then a plain sentence; POST /api/publishing/content idempotent (10 min); picture upload always replace=true
- ✅ #26 v0.18.4: a burst of PUB-202 validations = ONE email (flush only when quiet 10 min, cap 60 min;
  lone validation held; batches / notify-ready go at once; deleted posts drop their held rows)
- ✅ #24 email templates in brand red (#FE1B04 / #d11200 / #fff5f5)
- ✅ #27 v0.18.5: colour leftovers in the app UI -> brand red; LinkedIn blue only on LinkedIn icon/badge/buttons
- ✅ Checks on the merged result: npx tsc --noEmit clean, npx tsx --test tests/*.test.mts 88/88
- ❌ Not confirmed: Cloudflare-side root cause of the HTML answers (no Pages logs access)
- ❌ Olivier tests: load Amphasys posts (no JSON error), validate several posts (one PUB-202), colours in app + emails

## Deploy route
Merge to `main` does NOT deploy. Deploy = add a line to `.deploy/publish.txt` on
social repo branch `deploy/publish` (workflow "Deploy sibling platform").
Check live: GET https://publish.gershon.ai/api/ping (version + build).

## v0.18.2 — email floods (live before this push? check /api/ping)
- ✅ Resend Idempotency-Key per (email no., NY day, event) on PUB-101/102/202/203/204/214 (lib/mail-dedupe.ts)
- ✅ Burst grouping per (email, company) in org_settings mailq:* (lib/mail-burst.ts), no migration

## v0.18.0 — Brand identity in the Knowledge Base (live 2026-11-10, build 33)
- ✅ KB → company → "Brand": colours, fonts, logo, rules; "Read from website"; client upload wins over website
- ❌ "Read from website" on each client and check the colours; load brand books clients shared

## v0.17.0 — Knowledge validation, two levels
- ✅ /kb-review/<token> internal (ki_) then client (kc_) links; PUB-214 on "Needs changes"; no migration
- ❌ Mint Flying Secoya links and check them live
- ❌ Nicolette reviews Flying Secoya; then the client link goes to Pauline and Charles (Olivier sends)

## v0.16.x — client review page / client email subject
- ✅ Client review page shows only the external exchange (lib/review-thread.ts)
- ✅ Client emails PUB-101…106 subject "Gershon Consulting Publish - <Company> (<first name>) - <Month>"

## v0.14.0 — posting on personal LinkedIn profiles
- ✅ Person connect link + PUB-213 to the team before expiry (daily cron); Publish never emails the person
- ❌ Alexandre opens his link and clicks Allow; first post verified on his profile
- ❌ Roll out to the other person accounts (WALLIX → Jean-Noël de Galzain)

## Other open items
Full history: HANDOFF.txt and git log. Project knowledge base: claude/Publish platform — knowledge base.md.

- ✅ 2026-12-07 (Olivier: "Don't create report for week-ends"): publishing-daily sends no team digest and no reviewer reminders on Saturday/Sunday (New York). Connection upkeep, LinkedIn expiry alerts and the Monday reports unchanged. ?weekend=1 overrides.
