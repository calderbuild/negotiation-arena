export async function* readStreamLines(res: Response): AsyncGenerator<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response body");

  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    yield* lines;
  }
}

export async function readChatText(res: Response, source: string): Promise<string> {
  let result = "";
  for await (const line of readStreamLines(res)) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6).trim();
    if (data === "[DONE]") continue;

    try {
      const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
      if (delta) result += delta;
    } catch {
      // Ignore malformed data frames.
    }
  }

  if (!result) throw new Error(`Empty response from ${source}`);
  return result;
}
