import assert from "node:assert/strict";
import { test } from "node:test";
import { chatCompletion } from "../src/lib/llm";
import { chatWithInstance, chatWithSecondMeOAuth } from "../src/lib/secondme";

function responseFrom(chunks: Uint8Array[]) {
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  }));
}

test("session and chat text survive every byte boundary", async (t) => {
  const session = 'event: session\r\ndata: {"sessionId":"room-42"}\r\n\r\n';
  const message = 'data: {"choices":[{"delta":{"content":"你好"}}]}\r\n\r\n';
  const bytes = new TextEncoder().encode(session + message + "data: [DONE]\r\n\r\n");
  let chunks: Uint8Array[] = [];
  t.mock.method(globalThis, "fetch", async () => responseFrom(chunks));

  for (let i = 0; i <= bytes.length; i++) {
    chunks = [bytes.slice(0, i), bytes.slice(i)];
    assert.deepEqual(await chatWithSecondMeOAuth("fixture", "hello"), {
      text: "你好",
      sessionId: "room-42",
    }, `split at byte ${i}`);
  }
});

test("public instance streams skip malformed data and reject empty replies", async (t) => {
  const encode = (s: string) => new TextEncoder().encode(s);
  let chunks = [encode('data: broken\n\ndata: {"choices":[{"delta":{"content":"ok"}}]}\n')];
  t.mock.method(globalThis, "fetch", async () => responseFrom(chunks));
  assert.equal(await chatWithInstance("demo", "system", "hello"), "ok");
  chunks = [encode("data: [DONE]\n")];
  await assert.rejects(chatWithInstance("demo", "system", "hello"), /Empty response from Second Me/);
});

test("the LLM client reads fragmented content and retains its empty-response error", async (t) => {
  const previous = process.env.LLM_API_KEY;
  process.env.LLM_API_KEY = "fixture";
  t.after(() => {
    if (previous === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = previous;
  });
  const bytes = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"甲乙"}}]}\n');
  let chunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
  t.mock.method(globalThis, "fetch", async () => responseFrom(chunks));
  assert.equal(await chatCompletion("system", "hello"), "甲乙");
  chunks = [];
  await assert.rejects(chatCompletion("system", "hello"), /Empty response from LLM/);
});
