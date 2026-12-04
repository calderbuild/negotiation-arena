import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import type { SessionData } from "./auth";
import type { NegotiationConfig, NegotiationMessage } from "./types";

type NegotiationTicket = {
  owner: string;
  expiresAt: number;
  config: NegotiationConfig;
};

type State = {
  login: SessionData & { index: string };
  negotiation: NegotiationTicket;
  summary: NegotiationTicket & { messages: NegotiationMessage[] };
};

function keyFor(purpose: keyof State | "session-index") {
  const secret = process.env.SECONDME_CLIENT_SECRET;
  if (!secret) throw new Error("SecondMe OAuth credentials not configured");
  return Buffer.from(hkdfSync("sha256", secret, "negotiation-arena:v1", purpose, 32));
}

export function sessionIndex(id: string | undefined): string | null {
  if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) return null;
  return createHmac("sha256", keyFor("session-index")).update(id).digest("base64url");
}

export function sealState<K extends keyof State>(purpose: K, value: State[K]): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(purpose), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function openState<K extends keyof State>(purpose: K, token: unknown): State[K] | null {
  if (typeof token !== "string" || token.length > 524288 || !/^[\w-]+$/.test(token)) return null;
  try {
    const data = Buffer.from(token, "base64url");
    if (data.length <= 28) return null;
    const cipher = createDecipheriv("aes-256-gcm", keyFor(purpose), data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(12, 28));
    const json = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
    const value: State[K] = JSON.parse(json);
    if (!Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now()) return null;
    return value;
  } catch {
    return null;
  }
}

export function openOwnedTicket<K extends "negotiation" | "summary">(
  purpose: K, token: unknown, owner: string, id: unknown,
): State[K] | null {
  const ticket = openState(purpose, token);
  return ticket && ticket.owner === owner && ticket.config.id === id ? ticket : null;
}
