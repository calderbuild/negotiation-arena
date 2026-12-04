import { fetchEventSource } from "@microsoft/fetch-event-source";
import { CreateNegotiationRequest, NegotiationMessage, NegotiationSummary } from "./types";

export async function createNegotiation(
  req: CreateNegotiationRequest,
): Promise<string> {
  const res = await fetch("/api/negotiate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  const data = await res.json();
  // Persist session config for serverless cross-instance recovery
  if (data.session_config) {
    try {
      sessionStorage.setItem(`negotiation_${data.session_id}`, data.session_config);
    } catch {
      // sessionStorage unavailable
    }
  }
  return data.session_id;
}

export interface NegotiationCallbacks {
  onSessionInfo?: (data: { topic: string }) => void;
  onStatus: (data: { phase: string; speaker: "A" | "B"; round: number }) => void;
  onMessage: (msg: NegotiationMessage) => void;
  onSummary: (summary: NegotiationSummary) => void;
  onDone: (summaryTicket: string) => void;
  onError: (error: string) => void;
}

export async function streamNegotiation(
  sessionId: string,
  callbacks: NegotiationCallbacks,
): Promise<void> {
  let ticket: string | null = null;
  const storageKey = `negotiation_${sessionId}`;
  try {
    ticket = sessionStorage.getItem(storageKey);
    if (ticket && !/^[\w-]+$/.test(ticket)) {
      sessionStorage.removeItem(storageKey);
      ticket = null;
    }
  } catch {
    // sessionStorage unavailable
  }
  if (!ticket) {
    callbacks.onError("此谈判已失效，请返回首页重新创建");
    return;
  }

  let finished = false;

  try {
    await fetchEventSource(`/api/negotiate/${sessionId}/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
      async onopen(response) {
        if (!response.ok || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || "无法连接谈判");
        }
      },
      openWhenHidden: true,
      onmessage(ev) {
        const data = JSON.parse(ev.data);
        switch (ev.event) {
          case "session_info":
            callbacks.onSessionInfo?.(data);
            break;
          case "status":
            callbacks.onStatus(data);
            break;
          case "message":
            callbacks.onMessage(data);
            break;
          case "summary":
            callbacks.onSummary(data);
            break;
          case "done":
            finished = true;
            callbacks.onDone(data.summary_ticket);
            break;
          case "error":
            finished = true;
            callbacks.onError(data.error);
            break;
        }
      },
      onclose() {
        // Server closed the connection -- throw to prevent retry
        throw new Error("stream closed");
      },
      onerror(err) { throw err; },
    });
  } catch (err) {
    // Expected: onclose/onerror throw to stop fetch-event-source from retrying.
    // Only surface unexpected errors that happened before the stream finished.
    if (!finished) {
      callbacks.onError(err instanceof Error ? err.message : "连接中断");
    }
  }
}

export interface SecondMeInstanceInfo {
  upload_name: string;
  instance_id: string;
  description: string;
  status: string;
}

export async function fetchNegotiationSummary(
  sessionId: string,
  ticket: string,
): Promise<NegotiationSummary> {
  const res = await fetch("/api/negotiate/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: sessionId, ticket }),
  });

  if (!res.ok) {
    throw new Error(`Summary request failed: ${res.status}`);
  }

  return res.json();
}

export async function fetchInstances(): Promise<SecondMeInstanceInfo[]> {
  const res = await fetch("/api/instances");
  const data = await res.json();
  return data.instances || [];
}
