/**
 * Every new account sends one internal email to report@gershonconsulting.com
 * (Olivier 2026-12-30: "I need to know when a new person register to one of these platforms").
 *
 * Never throws and gives up after 5 s: a failed alert must not block a sign-in.
 */
export const SIGNUP_ALERT_TO = "report@gershonconsulting.com";

export type SignupAlert = {
  id: string;
  name: string;
  email: string;
  pending?: boolean;
  country?: string | null;
};

const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|ymail|icloud|me|mac|aol|gmx|proton|protonmail|orange|free|wanadoo|laposte|sfr)\./;

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const esc = (v: unknown) =>
  clean(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** The CLIENT part of the subject is a company, never a person: the email's domain, unless it is a personal mailbox. */
export function signupCompany(email: string): string {
  const domain = clean(email).toLowerCase().split("@")[1] || "";
  return !domain || FREE_MAIL.test(domain) ? "Unknown company" : domain;
}

export function buildSignupAlert(tool: string, site: string, u: SignupAlert, at: Date = new Date()) {
  const name = clean(u.name) || clean(u.email);
  const when = at.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const rows: Array<[string, string]> = [
    ["Platform", `${tool} (${site})`],
    ["Name", name],
    ["Email", clean(u.email)],
    ["Country", clean(u.country) || "Not known"],
    ["Registered", `${when} New York time`],
    ["Access", u.pending ? "Waiting for approval in Admin > Users" : "Active"],
  ];
  return {
    from: `GC ${tool} <reports@gershon.ai>`,
    to: [SIGNUP_ALERT_TO],
    subject: [`${tool} by Gershon.AI`, signupCompany(u.email), "New registration", name].join(" - "),
    text: `New registration on ${tool}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#172033"><h2 style="color:#FE1B04;margin:0 0 12px">New registration on ${esc(tool)}</h2><table cellpadding="6">${rows
      .map(([k, v]) => `<tr><td style="color:#667085">${esc(k)}</td><td><strong>${esc(v)}</strong></td></tr>`)
      .join("")}</table></div>`,
  };
}

export async function sendSignupAlert(
  tool: string,
  site: string,
  u: SignupAlert,
  apiKey: string | undefined = process.env.RESEND_API_KEY,
): Promise<boolean> {
  if (!apiKey) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `signup-${u.id}`,
      },
      body: JSON.stringify(buildSignupAlert(tool, site, u)),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) console.error(`[signup-alert] ${tool}: Resend answered ${r.status}`);
    return r.ok;
  } catch (e) {
    console.error(`[signup-alert] ${tool}: ${e instanceof Error ? e.message : "failed"}`);
    return false;
  }
}
