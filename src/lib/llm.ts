import { readChatText } from "./chat-stream";

const CALL_TIMEOUT_MS = 30_000;
const MAX_TOKENS = 1200;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Call the OpenAI-compatible LLM API with a system+user pair.
 */
export async function chatCompletion(
  systemPrompt: string,
  userMessage: string,
): Promise<string> {
  return chatCompletionMultiTurn([
    { role: "system", content: systemPrompt },
    { role: "user", content: userMessage },
  ]);
}

/**
 * Call the OpenAI-compatible LLM API with a full message array.
 * Used for multi-turn negotiation where agents need conversation history.
 */
export async function chatCompletionMultiTurn(
  messages: ChatMessage[],
): Promise<string> {
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = process.env.LLM_BASE_URL || "https://newapi.deepwisdom.ai/v1";
  const model = process.env.LLM_MODEL || "deepseek-chat";

  if (!apiKey) {
    throw new Error("LLM_API_KEY is not configured");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7,
        max_tokens: MAX_TOKENS,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`LLM API error ${res.status}: ${text}`);
    }

    return await readChatText(res, "LLM");
  } finally {
    clearTimeout(timeout);
  }
}
