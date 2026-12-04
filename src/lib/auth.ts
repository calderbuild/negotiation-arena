import { getCache } from "@vercel/functions";
import { randomBytes } from "node:crypto";
import { openState, sealState, sessionIndex } from "./protected-state";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const SECONDME_BASE = "https://api.mindverse.com/gate/lab";
const SECONDME_OAUTH_URL = "https://go.second-me.cn/oauth/";
const COOKIE_NAME = "secondme_session";
const sessionCache = getCache({
  namespace: `negotiation-arena:${process.env.VERCEL_ENV ?? "local"}:sessions:v1`,
  // The index is already a 256-bit HMAC. Preserve all its bits in the cache key.
  keyHashFunction: key => key,
});

export interface SecondMeUser {
  userId: string;
  name: string;
  avatar: string;
}

export interface SessionData {
  accessToken: string;
  user: SecondMeUser;
  expiresAt: number;
}

/**
 * Build the SecondMe OAuth authorization URL.
 * `state` is a random CSRF token stored in a short-lived cookie.
 */
export function getLoginUrl(redirectUri: string, state: string): string {
  const clientId = process.env.SECONDME_CLIENT_ID;
  if (!clientId) throw new Error("SECONDME_CLIENT_ID not configured");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    state,
  });

  return `${SECONDME_OAUTH_URL}?${params.toString()}`;
}

/**
 * Exchange an authorization code for access + refresh tokens.
 */
export async function exchangeCode(
  code: string,
  redirectUri: string,
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
  const clientId = process.env.SECONDME_CLIENT_ID;
  const clientSecret = process.env.SECONDME_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("SecondMe OAuth credentials not configured");
  }

  const res = await fetch(`${SECONDME_BASE}/api/oauth/token/code`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Token exchange failed (${res.status})`);
  }

  const json = await res.json();

  // SecondMe returns HTTP 200 even for errors, with error in the `code` field
  if (json.code && json.code !== 0) {
    throw new Error(`Token exchange error (${json.code})`);
  }

  return json.data ?? json;
}

/**
 * Fetch the authenticated user's profile from SecondMe.
 */
export async function fetchUserInfo(accessToken: string): Promise<SecondMeUser> {
  const res = await fetch(`${SECONDME_BASE}/api/secondme/user/info`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch user info (${res.status})`);
  }

  const json = await res.json();

  if (json.code && json.code !== 0) {
    throw new Error(`User info error (${json.code})`);
  }

  const data = json.data ?? json;
  const id = data.userId ?? data.user_id ?? data.id;
  if ((typeof id !== "string" && typeof id !== "number") || !String(id).trim() || String(id).length > 128) {
    throw new Error("SecondMe user ID missing or invalid");
  }
  const name = data.name ?? data.username;
  const avatar = data.avatar ?? data.avatarUrl;
  return {
    userId: String(id),
    name: typeof name === "string" ? name.slice(0, 80) : "User",
    avatar: typeof avatar === "string" && avatar.length <= 384 ? avatar : "",
  };
}

/**
 * Read the session from the cookie. Returns null if not logged in.
 */
export async function getSession(): Promise<SessionData | null> {
  const store = await cookies();
  const index = sessionIndex(store.get(COOKIE_NAME)?.value);
  if (!index) return null;
  const stored = await sessionCache.get(index).catch(() => null);
  const session = openState("login", stored);
  return session?.index === index ? session : null;
}

/**
 * Store the provider token server-side and give the browser a random session ID.
 */
export async function setSession(data: SessionData): Promise<void> {
  const store = await cookies();
  if (!data.user.userId || typeof data.accessToken !== "string" || !data.accessToken ||
      !Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now()) {
    throw new Error("Invalid SecondMe session");
  }
  const id = randomBytes(32).toString("base64url");
  const index = sessionIndex(id)!;
  const ttl = Math.min(7200, Math.ceil((data.expiresAt - Date.now()) / 1000));
  const encoded = sealState("login", { ...data, index });
  await sessionCache.set(index, encoded, { ttl, name: "negotiation-session" });
  if (await sessionCache.get(index) !== encoded) throw new Error("Session storage unavailable");
  store.set(COOKIE_NAME, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ttl,
  });
}

/**
 * Clear the session cookie.
 */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  const index = sessionIndex(store.get(COOKIE_NAME)?.value);
  if (index) {
    // A missing cache read can also mean an outage. Confirm an inert replacement first.
    await sessionCache.set(index, "revoked", { ttl: 7200, name: "negotiation-session" });
    if (await sessionCache.get(index) !== "revoked") throw new Error("Session revocation unavailable");
    await sessionCache.delete(index);
  }
  store.delete(COOKIE_NAME);
}

/**
 * Set the CSRF state cookie for OAuth flow.
 */
export async function setStateCookie(state: string): Promise<void> {
  const store = await cookies();
  store.set("oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 300, // 5 minutes
  });
}

/**
 * Read and consume the CSRF state cookie.
 */
export async function consumeStateCookie(): Promise<string | null> {
  const store = await cookies();
  const value = store.get("oauth_state")?.value ?? null;
  if (value) store.delete("oauth_state");
  return value;
}

/**
 * Helper: create a redirect response (Next.js route handlers).
 */
export function redirect(url: string): NextResponse {
  return NextResponse.redirect(url);
}
