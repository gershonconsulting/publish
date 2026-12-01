"use client";
/**
 * v0.34.0 — the sign-in / access screens of the review pages and the "who is signed in"
 * bar (Olivier 2026-12-01: review links need a LinkedIn sign-in, an access check and a log).
 */
import { useEffect, useState } from "react";
import { Eye, Linkedin, ShieldCheck } from "lucide-react";

export type Viewer = { role: "client" | "team"; name: string; email: string | null; picture: string | null; canAct: boolean };
export type GateState =
  | { kind: "sign_in"; client: string; logoUrl: string | null; agency: string }
  | { kind: "denied"; refused: boolean; client: string; logoUrl: string | null; agency: string; name: string | null; email: string | null };

/** Reads a review API answer: data, or the gate to show instead. */
export function gateOf(j: { needSignIn?: boolean; denied?: boolean; refused?: boolean; data?: { client?: string; logoUrl?: string | null; agency?: string }; signedInAs?: { name: string | null; email: string | null } }): GateState | null {
  const b = { client: j?.data?.client || "", logoUrl: j?.data?.logoUrl ?? null, agency: j?.data?.agency || "" };
  if (j?.needSignIn) return { kind: "sign_in", ...b };
  if (j?.denied) return { kind: "denied", refused: !!j.refused, ...b, name: j.signedInAs?.name ?? null, email: j.signedInAs?.email ?? null };
  return null;
}

function useHere() {
  const [here, setHere] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href);
    setErr(u.searchParams.get("signin_error"));
    u.searchParams.delete("signin_error");
    setHere(u.pathname + (u.search || ""));
  }, []);
  return { here, err };
}

export function GateScreen({ gate, what }: { gate: GateState; what: string }) {
  const { here, err } = useHere();
  const start = `/api/review-auth/start?next=${encodeURIComponent(here)}`;
  const out = `/api/review-auth/signout?next=${encodeURIComponent(here)}`;
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f6f8] px-4">
      <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl p-6 text-center shadow-sm">
        {gate.logoUrl && <img src={gate.logoUrl} alt="" className="w-14 h-14 mx-auto rounded-lg object-contain border border-gray-100 mb-3" />}
        <div className="text-xs text-gray-500">{gate.agency || "Gershon Consulting"} · {what}</div>
        {gate.kind === "sign_in" ? (
          <>
            <h1 className="text-xl font-bold text-gray-900 mt-1">{gate.client ? `${gate.client} — ${what}` : what}</h1>
            <p className="text-sm text-gray-600 mt-3">To keep your content private and to record who approved what, please sign in with your LinkedIn account. We only read your name and email.</p>
            <a href={start} className="mt-5 inline-flex items-center justify-center gap-2 w-full px-4 py-3 rounded-lg bg-[#0A66C2] text-white font-semibold">
              <Linkedin size={18} /> Sign in with LinkedIn
            </a>
            {err && <p className="text-xs text-red-600 mt-3">{err}</p>}
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold text-gray-900 mt-1">{gate.refused ? "Access not granted" : "Access requested"}</h1>
            <p className="text-sm text-gray-600 mt-3">
              You are signed in as <b>{gate.name || "a LinkedIn member"}</b>{gate.email ? ` (${gate.email})` : ""}, who is not on the list of reviewers for {gate.client || "this company"}.
            </p>
            <p className="text-sm text-gray-600 mt-2">
              {gate.refused
                ? "The Gershon team did not grant access to this account. If this is a mistake, reply to the email you received."
                : "We told the Gershon team. As soon as they allow you, this same link will open. You can also reply to the email you received."}
            </p>
            <a href={out} className="mt-4 inline-block text-xs text-gray-500 underline">Not you? Sign in with another LinkedIn account</a>
          </>
        )}
        <p className="text-[11px] text-gray-400 mt-5 inline-flex items-center gap-1"><ShieldCheck size={12} /> Every sign-in and approval on this page is recorded.</p>
      </div>
    </div>
  );
}

export function ViewerBar({ viewer }: { viewer: Viewer | null | undefined }) {
  const { here } = useHere();
  if (!viewer) return null;
  if (viewer.role === "team") {
    return (
      <div className="text-xs rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-3 py-2 inline-flex items-center gap-1.5">
        <Eye size={14} />
        {viewer.canAct
          ? <>Signed in to Publish as <b>{viewer.name}</b> (Gershon team).</>
          : <>Preview as <b>{viewer.name}</b> (Gershon team) — buttons are off. The client approves here; you approve inside Publish.</>}
      </div>
    );
  }
  return (
    <div className="text-xs text-gray-600 inline-flex items-center gap-2">
      {viewer.picture && <img src={viewer.picture} alt="" className="w-6 h-6 rounded-full" />}
      <span>Signed in as <b>{viewer.name}</b> with LinkedIn{viewer.email ? ` · ${viewer.email}` : ""}</span>
      <a href={`/api/review-auth/signout?next=${encodeURIComponent(here)}`} className="underline text-gray-500">Not you?</a>
    </div>
  );
}
