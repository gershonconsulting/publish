/**
 * v0.43.0 — the errors this browser just saw, so a bug report carries them without anyone
 * opening developer tools: page crashes, and calls to Publish's own API that failed.
 * Paths only — query strings (they can hold tokens) are dropped. Nothing leaves the browser
 * until a message is sent in Ask Claude.
 */
const KEEP_MS = 15 * 60000;
const MAX = 12;
type Seen = { at: number; text: string };
const seen: Seen[] = [];
let installed = false;

export function describeCall(url: string, status: number, origin: string): string | null {
  if (status < 400) return null;
  try {
    const u = new URL(url, origin);
    // A review or connect link's token is part of the path.
    const path = u.pathname.replace(/\/(?:g[a-z]|k[ic])_[A-Za-z0-9]+|\/[a-f0-9]{24,}/g, "/…");
    return u.origin === origin && path.startsWith("/api/") && !path.startsWith("/api/ask-claude") ? `HTTP ${status} on ${path}` : null;
  } catch {
    return null;
  }
}

function add(text: string, at = Date.now()) {
  const last = seen[seen.length - 1];
  if (last?.text === text) { last.at = at; return; }
  seen.push({ at, text: text.slice(0, 380) });
  if (seen.length > MAX) seen.shift();
}

export function watchPageErrors(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (e) => { if (e.message) add(`Page error: ${e.message}`); });
  window.addEventListener("unhandledrejection", (e) => add(`Page error: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceResourceTiming & { responseStatus?: number })[]) {
        const text = describeCall(e.name, e.responseStatus ?? 0, window.location.origin);
        if (text) add(text, performance.timeOrigin + e.startTime);
      }
    }).observe({ type: "resource", buffered: true });
  } catch { /* old browser: page errors only */ }
}

export function recentPageErrors(now = Date.now()): string[] {
  return seen.filter((s) => now - s.at < KEEP_MS).map((s) => `${new Date(s.at).toLocaleTimeString("en-US", { timeZone: "America/New_York" })} ${s.text}`);
}
