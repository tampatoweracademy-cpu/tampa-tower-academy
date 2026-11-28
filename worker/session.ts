// Turnstile verification and short-lived signed chat sessions.
//
// Flow (only when Turnstile is configured):
//   1. The widget renders an invisible/managed Turnstile challenge when the
//      visitor first sends a message, and POSTs the token to /api/chat/session.
//   2. The Worker verifies the token with Cloudflare (siteverify) and returns
//      a signed session token valid for 30 minutes. Nothing is stored server-side.
//   3. Each /api/chat request carries that session token; the Worker checks
//      the HMAC signature and expiry. The random session id is also used as
//      the rate-limit key, so visitors behind a shared IP don't block each other.

import type { Env } from './types';

export const SESSION_TTL_SECONDS = 30 * 60;
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function turnstileEnabled(env: Env): boolean {
  return Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY && env.SESSION_SIGNING_KEY);
}

/** Production sets REQUIRE_TURNSTILE=true so a missing secret fails closed instead of silently disabling protection. */
export function turnstileMisconfigured(env: Env): boolean {
  return env.REQUIRE_TURNSTILE === 'true' && !turnstileEnabled(env);
}

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createSession(secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<{ token: string; expiresAt: number }> {
  const id = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const exp = nowSeconds + SESSION_TTL_SECONDS;
  const payload = `${id}.${exp}`;
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(payload)));
  return { token: `${payload}.${b64url(sig)}`, expiresAt: exp };
}

/** Returns the session id if the token is authentic and unexpired, otherwise null. */
export async function verifySession(secret: string, token: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [id, expStr, sigStr] = parts;
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(id) || !/^\d{1,12}$/.test(expStr)) return null;
  const exp = Number(expStr);
  if (exp < nowSeconds || exp > nowSeconds + SESSION_TTL_SECONDS + 60) return null;
  let sig: Uint8Array;
  try {
    sig = fromB64url(sigStr);
  } catch {
    return null;
  }
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), sig, enc.encode(`${id}.${expStr}`));
  return ok ? id : null;
}

export async function verifyTurnstile(
  secret: string,
  token: string,
  remoteip: string | null,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!token || token.length > 2048) return false;
  const body: Record<string, string> = { secret, response: token, idempotency_key: crypto.randomUUID() };
  if (remoteip) body.remoteip = remoteip;
  try {
    const res = await fetcher(SITEVERIFY, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
