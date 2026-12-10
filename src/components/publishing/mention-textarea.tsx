"use client";

/**
 * v0.33.0 (Olivier, 2026-12-01): "@" + the first letters of a page name →
 * the matching LinkedIn pages (name, logo when LinkedIn gives it, page address
 * or id to tell similar names apart). Picking one writes "@Page Name" in the
 * text and keeps the page with the post; at publishing it becomes a real,
 * clickable LinkedIn tag. Under the box: which "@…" will be real tags and
 * which will only be plain text.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AtSign, Loader2 } from "lucide-react";
import { callApi } from "@/lib/api-call";
import {
  activeQuery, mentionReport, usedMentions, type MentionCandidate, type PageMention,
} from "@/lib/mentions-model";

type Net = "LINKEDIN" | "TWITTER";

const SOURCE_LABEL: Record<MentionCandidate["source"], string> = {
  used: "used before", client: "our company", connected: "connected page", learned: "known page", linkedin: "found on LinkedIn",
};

/** The company's own @tag (from Accounts) — real tag only when its page id is set. */
export function useCompanyTag(clientId: string | null | undefined): { name: string; urn: string | null } | null {
  const [company, setCompany] = useState<{ name: string; urn: string | null } | null>(null);
  useEffect(() => {
    if (!clientId) { setCompany(null); return; }
    let live = true;
    void callApi(`/api/publishing/mentions?clientId=${encodeURIComponent(clientId)}`, { cache: "no-store" }).then((j) => {
      if (live) setCompany(j.success ? ((j.data as { company: { name: string; urn: string | null } | null }).company) : null);
    });
    return () => { live = false; };
  }, [clientId]);
  return company;
}

export function MentionTextarea({
  value, onChange, mentions, onMentionsChange, disabled, rows = 8, className, placeholder, platforms, hasXVersion, clientId,
}: {
  value: string;
  onChange: (v: string) => void;
  mentions: PageMention[];
  onMentionsChange: (m: PageMention[]) => void;
  disabled?: boolean;
  rows?: number;
  className?: string;
  placeholder?: string;
  platforms: Net[];
  /** An X version is written (the main text is then not used on X). */
  hasXVersion: boolean;
  clientId?: string | null;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [q, setQ] = useState<{ start: number; query: string } | null>(null);
  const [list, setList] = useState<MentionCandidate[]>([]);
  const [search, setSearch] = useState<"ok" | "no-connection" | "error" | "skipped">("skipped");
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const company = useCompanyTag(clientId);

  // Look the typed letters up (debounced).
  useEffect(() => {
    if (!q) { setList([]); return; }
    let live = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const j = await callApi(`/api/publishing/mentions?q=${encodeURIComponent(q.query)}`, { cache: "no-store" });
      if (!live) return;
      setLoading(false);
      if (j.success) {
        const d = j.data as { suggestions: MentionCandidate[]; linkedinSearch: "ok" | "no-connection" | "error" | "skipped"; linkedinError?: string | null };
        setList(d.suggestions);
        setSearch(d.linkedinSearch);
        setSearchError(d.linkedinError || null);
        setSel(0);
      }
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [q?.query]); // eslint-disable-line react-hooks/exhaustive-deps

  function track(el: HTMLTextAreaElement) {
    if (disabled) return;
    setQ(activeQuery(el.value, el.selectionStart ?? el.value.length));
  }

  function pick(c: MentionCandidate) {
    const el = ref.current;
    if (!el || !q) return;
    const caret = el.selectionStart ?? value.length;
    const ins = `@${c.name}`;
    const after = value.slice(caret);
    const next = value.slice(0, q.start) + ins + (/^\s/.test(after) ? "" : " ") + after;
    onChange(next);
    const page: PageMention = { name: c.name, urn: c.urn, network: "LINKEDIN", vanity: c.vanity || null, logo: c.logo || null };
    onMentionsChange([...mentions.filter((m) => m.name.toLowerCase() !== c.name.toLowerCase()), page]);
    setQ(null);
    const pos = q.start + ins.length + 1;
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(pos, pos); });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!q || !list.length) { if (e.key === "Escape") setQ(null); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => (s + 1) % list.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => (s - 1 + list.length) % list.length); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); pick(list[sel]); }
    else if (e.key === "Escape") { e.preventDefault(); setQ(null); }
  }

  const extra: PageMention[] = company?.urn ? [{ name: company.name, urn: company.urn, network: "LINKEDIN" }] : [];
  const report = useMemo(() => mentionReport(value, usedMentions(value, mentions), extra), [value, mentions, company?.urn]); // eslint-disable-line react-hooks/exhaustive-deps
  const companyNoId = company && !company.urn && report.plain.some((p) => company.name.toLowerCase().startsWith(p.toLowerCase()));
  const toLinkedIn = platforms.includes("LINKEDIN");
  const mainOnX = platforms.includes("TWITTER") && !hasXVersion;

  return (
    <div className="relative">
      <textarea
        ref={ref}
        disabled={disabled}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); track(e.target); }}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => { if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) track(e.currentTarget); }}
        onClick={(e) => track(e.currentTarget)}
        onBlur={() => setTimeout(() => setQ(null), 150)}
        className={className}
      />
      {q && (
        <div className="absolute z-30 left-2 right-2 -mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-72 overflow-y-auto text-sm">
          <div className="px-3 py-1.5 text-[11px] text-gray-500 border-b border-gray-100 flex items-center gap-1.5">
            <AtSign size={11} /> LinkedIn page to tag{q.query ? <> — “{q.query}”</> : " — type the first letters"}
            {loading && <Loader2 size={11} className="animate-spin ml-auto" />}
          </div>
          {list.map((c, i) => (
            <button
              key={c.urn}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); pick(c); }}
              onMouseEnter={() => setSel(i)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-left ${i === sel ? "bg-sky-50" : "hover:bg-gray-50"}`}
            >
              {c.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.logo} alt="" className="w-7 h-7 rounded object-contain border border-gray-100 bg-white" />
              ) : (
                <span className="w-7 h-7 rounded bg-gray-100 text-gray-500 text-xs font-semibold flex items-center justify-center">{c.name.slice(0, 1).toUpperCase()}</span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-gray-900 truncate">{c.name}</span>
                <span className="block text-[11px] text-gray-500 truncate">
                  {c.vanity ? `linkedin.com/company/${c.vanity}` : `Page id ${c.urn.split(":").pop()}`} · {SOURCE_LABEL[c.source]}
                </span>
              </span>
            </button>
          ))}
          {!loading && !list.length && (
            <div className="px-3 py-2 text-[12px] text-gray-500">
              {q.query.length < 3
                ? "Keep typing the page name…"
                : search === "error"
                  ? `LinkedIn could not look this page up (${searchError || "no answer"}). Reconnect a company page on Connections, or paste the page address after @ (e.g. @linkedin.com/company/altavia).`
                  : search === "no-connection"
                    ? "No known page matches and no LinkedIn connection can look it up. Paste the page address after @ (e.g. @linkedin.com/company/altavia)."
                    : /linkedin\.com\//i.test(q.query)
                      ? "LinkedIn has no page at this address. Check the address (linkedin.com/company/…)."
                      : "No LinkedIn page found with that name. Paste the page address after @ (e.g. @linkedin.com/company/altavia)."}
            </div>
          )}
        </div>
      )}
      {(report.linked.length > 0 || report.plain.length > 0) && (
        <div className="mt-1 space-y-1 text-[11px]">
          {report.linked.length > 0 && toLinkedIn && (
            <div className="text-emerald-700">
              Real LinkedIn tags (clickable): {report.linked.map((m) => `@${m.name}`).join(", ")}
            </div>
          )}
          {report.plain.length > 0 && toLinkedIn && (
            <div className="rounded-md bg-amber-50 text-amber-800 px-2 py-1">
              {report.plain.map((p) => `@${p}`).join(", ")} — no page picked from the list, so {report.plain.length > 1 ? "these appear" : "this appears"} as plain text on LinkedIn, without an active tag.
              {companyNoId ? " The company's own tag has no LinkedIn page id yet (Connections → company → tag)." : " Retype @ and pick the page to make it a real tag."}
            </div>
          )}
          {report.linked.length > 0 && !toLinkedIn && (
            <div className="rounded-md bg-amber-50 text-amber-800 px-2 py-1">
              Page tags work on LinkedIn only — this post is not going to LinkedIn, so {report.linked.map((m) => `@${m.name}`).join(", ")} will be plain text.
            </div>
          )}
          {report.linked.length > 0 && mainOnX && (
            <div className="rounded-md bg-amber-50 text-amber-800 px-2 py-1">
              On X this text shows {report.linked.map((m) => `@${m.name}`).join(", ")} as plain text (X tags are @handles). Write the X version with the page&apos;s X @handle to tag it there.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
