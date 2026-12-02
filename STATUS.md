# Publish (publish.gershon.ai) — status
Last updated: 2026-12-02 (v0.35.0 client picture library)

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

## v0.35.0_placeholder
