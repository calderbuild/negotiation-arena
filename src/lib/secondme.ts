import { readChatText, readStreamLines } from "./chat-stream";
import { SecondMeInstance } from "./types";

const PUBLIC_API_BASE = "https://app.secondme.io";
const SECONDME_OAUTH_BASE = "https://app.mindos.com/gate/lab";
const CALL_TIMEOUT_MS = 15_000;
const MAX_TOKENS = 800;

// Validate instance ID to prevent path traversal
function validateInstanceId(id: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(id);
}

/**
 * Fetch list of online Second Me instances from the public API.
 */
export async function listInstances(): Promise<SecondMeInstance[]> {
  const res = await fetch(`${PUBLIC_API_BASE}/api/upload/list?page_size=100`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to list instances: ${res.status}`);
  }
  const json = await res.json();
  const items = json?.data?.items ?? [];
  return items.filter((i: SecondMeInstance) => i.status === "online");
}

/**
 * Call Second Me Chat API and return the complete buffered response.
 * Consumes SSE stream internally, returns full text when done.
 */
export async function chatWithInstance(
  instanceId: string,
  systemPrompt: string,
  userMessage: string,
): Promise<string> {
  if (!validateInstanceId(instanceId)) {
    throw new Error(`Invalid instance ID: ${instanceId}`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    const res = await fetch(
      `${PUBLIC_API_BASE}/api/chat/${instanceId}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userMessage },
          ],
          metadata: {
            enable_l0_retrieval: true,
            role_id: "default_role",
          },
          temperature: 0.7,
          max_tokens: MAX_TOKENS,
          stream: true,
        }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Second Me API error ${res.status}: ${text}`);
    }

    return await readChatText(res, "Second Me");
  } finally {
    clearTimeout(timeout);
  }
}

export interface SecondMeChatResult {
  text: string;
  sessionId: string;
}

/**
 * Call the SecondMe Chat API using an OAuth access token.
 * Creates a new session per call (so systemPrompt takes effect each time).
 * SSE format: `event:session` for sessionId, `data:{choices:[...]}` for content, `data:[DONE]` for end.
 */
export async function chatWithSecondMeOAuth(
  accessToken: string,
  message: string,
  systemPrompt?: string,
): Promise<SecondMeChatResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    const body: Record<string, string> = { message };
    if (systemPrompt) body.systemPrompt = systemPrompt;

    const res = await fetch(
      `${SECONDME_OAUTH_BASE}/api/secondme/chat/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`SecondMe Chat API error ${res.status}: ${text}`);
    }

    return await consumeSecondMeChatStream(res);
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Parse the SecondMe OAuth Chat SSE stream.
 * Handles both `event:session` (sessionId) and `data:{choices}` (content deltas).
 */
async function consumeSecondMeChatStream(res: Response): Promise<SecondMeChatResult> {
  let result = "";
  let sessionId = "";
  let currentEvent = "";
  for await (const line of readStreamLines(res)) {
    if (line === "" || line === "\r") {
      currentEvent = "";
      continue;
    }
    // Track event type
    if (line.startsWith("event:")) {
      currentEvent = line.slice(6).trim();
      continue;
    }

    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") continue;

    // Session event: extract sessionId
    if (currentEvent === "session") {
      try {
        const parsed = JSON.parse(data);
        if (parsed.sessionId) sessionId = parsed.sessionId;
      } catch {
        // Not JSON, might be raw sessionId
        if (data && data !== "[DONE]") sessionId = data;
      }
      currentEvent = "";
      continue;
    }

    // Content delta
    try {
      const parsed = JSON.parse(data);
      const delta = parsed?.choices?.[0]?.delta?.content;
      if (delta) result += delta;
    } catch {
      // Skip malformed chunks
    }
    currentEvent = "";
  }

  if (!result) {
    throw new Error("Empty response from SecondMe Chat API");
  }

  return { text: result, sessionId };
}

/**
 * Call SecondMe Act API for structured JSON output.
 * The Act API constrains model output to valid JSON using the `actionControl` parameter.
 */
export async function actWithSecondMe(
  accessToken: string,
  message: string,
  actionControl: string,
): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(
      `${SECONDME_OAUTH_BASE}/api/secondme/act/stream`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ message, actionControl }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`SecondMe Act API error ${res.status}: ${text}`);
    }

    // Reuse the same SSE consumer -- Act API uses same delta format
    const result = await consumeSecondMeChatStream(res);
    return result.text;
  } finally {
    clearTimeout(timeout);
  }
}
