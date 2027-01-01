/** Content stock and publishing of one week, in the weekly board's format. Pure. */
export type StockRow = { name: string; days: number; level: "ok" | "low" | "critical"; needed: number; published: number; failed: number };
const TONE = { ok: "green", low: "amber", critical: "red" } as const;

export function stockWeekly(rows: StockRow[]) {
  const n = (l: StockRow["level"]) => rows.filter((r) => r.level === l).length;
  const sum = (k: "published" | "failed") => rows.reduce((t, r) => t + r[k], 0);
  return {
    metrics: [
      { label: "Clients with content stock", value: `${n("ok")} of ${rows.length}`, tone: n("critical") ? "red" : n("low") ? "amber" : "green", hint: "7 days ready or more" },
      { label: "Posts published", value: sum("published"), tone: "grey" },
      { label: "Posts failed or missed", value: sum("failed"), tone: sum("failed") ? "red" : "green" },
    ],
    table: {
      columns: ["Client", "Days ready", "Posts missing in 7 days", "Published", "Failed"],
      rows: [...rows].sort((a, b) => a.days - b.days || a.name.localeCompare(b.name)).map((r) => [r.name, { v: r.days, tone: TONE[r.level] }, r.needed, r.published, { v: r.failed, tone: r.failed ? "red" : "grey" }]),
    },
    sourceNote: "approved and scheduled posts against each client's objective, counted today",
  };
}
