/**
 * v0.25.0 — the list behind the weekly feature-status email (PUB-217).
 * Olivier 2026-11-24: "Send the status of all features to social@gershonconsulting.com
 * when development. Red started, Orange pending validation, Green done — weekly."
 *
 * KEEP THIS UP TO DATE IN THE SAME COMMIT AS THE WORK (rule in STATUS.md):
 *   started    🔴 work has begun, not built / not finished
 *   validation 🟠 built — waiting for Olivier's OK, a merge/deploy, or a live check
 *   done       🟢 live on publish.gershon.ai
 * `since` = the date (YYYY-MM-DD, New York) the feature reached its current status.
 */
export type FeatureState = "started" | "validation" | "done";
export type Feature = { id: string; title: string; version?: string; state: FeatureState; since: string; note?: string };

export const FEATURES: Feature[] = [
  // 🔴 started
  { id: "personal-li-rollout", title: "Posting on people's own LinkedIn profiles — every person account", state: "started", since: "2026-11-09",
    note: "Altavia: Alexandre has to click Allow on his link, then first post checked; WALLIX (Jean-Noël) next" },
  { id: "brand-every-client", title: "Brand section (colours, fonts, logo) filled for every client", state: "started", since: "2026-11-10",
    note: "\"Read from website\" per client + brand books clients shared" },
  { id: "kb-every-client", title: "Knowledge Base complete and validated by every client", state: "started", since: "2026-11-19",
    note: "Client links opened; Flying Secoya contact emails still missing" },
  { id: "altavia-tag", title: "Altavia @company tag", state: "started", since: "2026-11-19",
    note: "LinkedIn page number + X handle still to set" },

  // 🟠 pending validation
  { id: "ask-claude", title: "Ask Claude on every page — ask a question, or say what is wrong or should change; Claude looks into it and prepares a report for the team", version: "0.43.0", state: "validation", since: "2026-12-24",
    note: "Olivier 2026-12-24, for Aina. French or English, screenshots, page and errors added automatically. Reports are emailed (PUB-220) and listed under Ask Claude → Reports with their status. It changes nothing: every change to Publish still needs Olivier's approval" },
  { id: "failed-post-alert", title: "Email to social@ as soon as a post fails to publish — reason, what to do, direct link", version: "0.42.0", state: "validation", since: "2026-12-23",
    note: "Olivier 2026-12-23. PUB-219; replaces waiting for the next daily digest (PUB-212). Failures within 10 minutes of an alert are grouped" },
  { id: "client-thread", title: "Messages to the client under each post on the review / approval links — the client answers there, the team sees it in Content & review", version: "0.41.0", state: "validation", since: "2026-12-23",
    note: "Aina 2026-12-23. The team picks \"Internal note\" or \"To the client\"; older comments stay internal until someone clicks \"Show to client\"; internal notes are no longer emailed to the client" },
  { id: "approvals-waiting", title: "Posts shared through Approvals never stay in Draft — \"Waiting for validation\", Approve button for the client, counter follows", version: "0.40.1", state: "validation", since: "2026-12-23",
    note: "Olivier 2026-12-23 (Altavia). Links already sent are repaired when the client opens them or the team opens Approvals; an edited post goes back to the client; Approvals says why a post can't be approved yet" },
  { id: "client-ended", title: "No content for companies we stopped working with — \"We stopped working with them\" on the client dashboard, synced from the client registry", version: "0.40.0", state: "validation", since: "2026-12-21",
    note: "Olivier 2026-12-21. Autopilot, Fill the gap, new posts, review emails, approval links and scheduling stop; posts scheduled for later go back to Approved; reminders and reports leave them out; undo with \"Working with them again\"" },
  { id: "approval-counter", title: "Approvals list — \"X/Y posts approved\" on every link, from the posts' current status", version: "0.38.0", state: "validation", since: "2026-12-07",
    note: "Olivier 2026-12-07. Already-approved posts count; a post sent back to validation stops counting; scheduled/published count as approved; refreshes every minute and when the tab comes back" },
  { id: "page-mentions", title: "@ mentions of company pages in the post editor (LinkedIn) — suggestions, saved with the post, real clickable tag when published", version: "0.36.1", state: "validation", since: "2026-12-02",
    note: "Olivier 2026-12-01 (PR #60, OK 2026-12-02). Warning in the editor when an @name was typed without picking a page (plain text on LinkedIn) or the network can't tag it. 0.36.1: lookup fixed (every LinkedIn connection tried, real error shown, page URL by name or id)" },
  { id: "client-picture-library", title: "Each client's own picture library — their photos used first for their posts, best fit picked per post", version: "0.35.0", state: "validation", since: "2026-12-02",
    note: "Olivier 2026-12-02 (Altavia first). Publish → Picture library (team) + /review/<token>/library (client reviewers, LinkedIn sign-in, logged). 3 picture options + Autopilot use the library before stock/AI. Live 2026-12-02 (PR #64); waiting for the first real uploads to validate" },
  { id: "review-linkedin-signin", title: "Review links need a LinkedIn sign-in, an access check per company, and a log (sign-ins, openings, approvals)", version: "0.34.0", state: "done", since: "2026-12-01",
    note: "Olivier 2026-12-01 (\"Approved by Olivier when it is done by the user is confusing\"). Posts + Knowledge links; reviewer email & its company domain let in, others ask → PUB-218; team sees a preview only; Publish → Review access & log" },
  { id: "review-email-preview", title: "Client review emails show each post as it will look on LinkedIn — picture included, full text", version: "0.33.0", state: "done", since: "2026-12-01",
    note: "PUB-101/102/103: author line, full text (no 1200-char cut), picture or the 3 picture options, X version" },
  { id: "no-auto-schedule", title: "Approved client posts are no longer scheduled automatically — the team picks the date", version: "0.32.0", state: "validation", since: "2026-11-30",
    note: "Olivier 2026-11-30 (Altavia: approved post went out the next day). Posts the system had already scheduled go back to Approved; INTERNAL Autopilot companies unchanged" },
  { id: "approvals-editable", title: "Approvals editable (name, posts, edit a post in place); posts in a link go straight to \"Waiting for approval\"; no automatic rewrite from client comments", version: "0.31.0", state: "validation", since: "2026-11-30",
    note: "Aina's requests (2026-11-27)" },
  { id: "saved-approval-links", title: "Approvals — named links with a fixed selection of posts in any status, plus reusable link history", version: "0.30.0", state: "validation", since: "2026-11-27",
    note: "Create approval link; selected posts remain visible after status changes. History keeps the original link. Awaiting merge/deploy and live validation." },
  { id: "kb-content-folder", title: "Knowledge Base: link to the client's content folder (Drive, Dropbox, SharePoint…) to load content from", version: "0.29.0", state: "validation", since: "2026-11-26",
    note: "Knowledge Base → company → Content folder; \"Open content folder\" on every section" },
  { id: "client-picture-choice", title: "Client chooses the picture — team loads up to 3, client picks one on the review link", version: "0.27.0", state: "validation", since: "2026-11-25",
    note: "Approve is blocked until the client picks; \"Approve all\" skips posts still waiting for a picture choice" },
  { id: "picture-options", title: "3 picture options per post — real photos first, AI only when nothing matched", version: "0.26.0", state: "validation", since: "2026-11-25",
    note: "Live 2026-11-25. v0.28.1 adds Unsplash + Pixabay — active once UNSPLASH_ACCESS_KEY / PIXABAY_API_KEY are set on Cloudflare (Pexels keys paused)" },
  { id: "company-tag-browser", title: "Real @company tag when posting through the Chrome extension", version: "0.24.0", state: "validation", since: "2026-11-24",
    note: "Live since build 55; extension 0.3.0 on Olivier's computer, then check the first live post" },

  // 🟢 done (live)
  { id: "review-link-sent-only", title: "Review link shows only the posts sent for review — never last month's published posts", version: "0.28.0", state: "done", since: "2026-11-25" },
  { id: "deleted-day-stays-empty", title: "A deleted post's day stays empty — Autopilot / Fill the gap no longer re-create it (holidays)", version: "0.28.0", state: "done", since: "2026-11-25" },
  { id: "client-email-posts", title: "Client review emails show the posts + subject \"Publish by Gershon.AI - <Company> - <Month>\"", version: "0.25.2", state: "done", since: "2026-11-24" },
  { id: "review-link-focus", title: "Review link opens on the posts of the email (batch or post); \"Approve all\" approves only those", version: "0.25.1", state: "done", since: "2026-11-24" },
  { id: "feature-status-email", title: "Weekly feature-status email to social@ (this email)", version: "0.25.0", state: "done", since: "2026-11-24" },
  { id: "no-weekends", title: "No weekend publishing for any client", version: "0.24.1", state: "done", since: "2026-11-24" },
  { id: "calendar-clickable", title: "Calendar: posts are clickable", version: "0.24.1", state: "done", since: "2026-11-24" },
  { id: "monthly-once", title: "Monthly client email sent once per client per month", version: "0.23.1", state: "done", since: "2026-11-23" },
  { id: "knowledge-links", title: "Knowledge links — one link per client to validate what we know", version: "0.23.0", state: "done", since: "2026-11-19" },
  { id: "semi-autopilot", title: "Semi-autopilot (team checks before the client), working days only, @company tag", version: "0.22.0", state: "done", since: "2026-11-19" },
  { id: "conn-report", title: "Weekly connections report to report@ (PUB-215)", version: "0.21.0", state: "done", since: "2026-11-19" },
  { id: "conn-history", title: "Connection history per company", version: "0.20.0", state: "done", since: "2026-11-18" },
  { id: "one-email-burst", title: "One email per burst of client comments / change requests", version: "0.19.3", state: "done", since: "2026-11-18" },
  { id: "connections-split", title: "Connections per company + clickable accounts", version: "0.19.2", state: "done", since: "2026-11-18" },
  { id: "published-links", title: "Client dashboard: clickable links to published posts", version: "0.19.0", state: "done", since: "2026-11-17" },
  { id: "email-reliability", title: "Email reliability: no duplicates, retries, brand red", version: "0.18.6", state: "done", since: "2026-11-16" },
  { id: "brand-kb", title: "Brand identity in the Knowledge Base", version: "0.18.0", state: "done", since: "2026-11-10" },
  { id: "kb-validation", title: "Knowledge validation — internal check, then client", version: "0.17.0", state: "done", since: "2026-11-10" },
  { id: "review-external-only", title: "Client review page shows only the exchange with the client", version: "0.16.2", state: "done", since: "2026-11-10" },
  { id: "personal-li-connect", title: "Personal LinkedIn connect links + expiry reminder (PUB-213)", version: "0.14.0", state: "done", since: "2026-11-09" },
  { id: "dashboards", title: "Global dashboard + one dashboard per client", version: "0.13.0", state: "done", since: "2026-11-09" },
];
