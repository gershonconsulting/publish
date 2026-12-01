/**
 * v0.34.0 — the reviewer's LinkedIn sign-in, kept in a signed cookie (HMAC-SHA256).
 *
 * A client reviewer is NOT a Publish user: no account, no workspace. Signing in with
 * LinkedIn only tells us who they are (LinkedIn id, name, verified email); whether they
 * may open a given link is decided per company in lib/review-access-model.ts.
 * Edge- and Node-safe (Web Crypto only). Pure apart from the secret, tested in
 * tests/review-access.test.mts.
 */
import type { Identity } from "./review-access-model";

export const REVIEWER_COOKIE = "pub_reviewer";
export const REVIEWER_MAX_AGE = 14 * 24 * 60 * 60; // 14 days — clients come back to the next batch

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode("publish-reviewer:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function signReviewer(who: Identity, secret: string, now = Date.now()): Promise<string> {
  if (!secret) throw new Error("NEXTAUTH_SECRET is not set");
  const body = b64url(enc.encode(JSON.stringify({ ...who, iat: now, exp: now + REVIEWER_MAX_AGE * 1000 })));
  return `${body}.${b64url(await hmac(secret, body))}`;
}

export async function readReviewer(cookie: string | null | undefined, secret: string, now = Date.now()): Promise<(Identity & { iat: number }) | null> {
  if (!cookie || !secret) return null;
  const [body, sig] = cookie.split(".");
  if (!body || !sig) return null;
  try {
    if (!same(fromB64url(sig), await hmac(secret, body))) return null;
    const v = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (typeof v.sub !== "string" || typeof v.exp !== "number" || v.exp < now) return null;
    return { sub: v.sub, email: v.email ?? null, name: v.name ?? null, picture: v.picture ?? null, iat: Number(v.iat) || 0 };
  } catch {
    return null;
  }
}
