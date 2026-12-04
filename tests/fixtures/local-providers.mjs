import assert from "node:assert/strict";

globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  const url = new URL(request.url);
  const gateway = "https://api.mindverse.com/gate/lab";
  if (url.href === gateway + "/api/oauth/token/code") {
    const code = (await request.formData()).get("code");
    if (!["first", "second", "expiring"].includes(code)) throw new Error("Unknown local fixture");
    return Response.json({ code: 0, data: {
      accessToken: "fixture-access-" + code, refreshToken: "fixture-refresh", expiresIn: code === "expiring" ? 1 : 7200,
    } });
  }
  const bearer = request.headers.get("authorization");
  if (url.href === gateway + "/api/secondme/user/info") {
    const id = bearer?.replace("Bearer fixture-access-", "");
    assert.ok(["first", "second", "expiring"].includes(id));
    return Response.json({ code: 0, data: { userId: id, name: "Local user", avatar: "", bio: "x".repeat(10000) } });
  }
  const chat = url.href === gateway + "/api/secondme/chat/stream";
  const act = url.href === gateway + "/api/secondme/act/stream";
  const model = url.href === "https://model.invalid/v1/chat/completions";
  if (chat || act || model) {
    assert.equal(bearer, model ? "Bearer fixture-model" : "Bearer fixture-access-first");
    const content = act ? JSON.stringify({ consensus_reached: true, summary_text: "Local report" }) : "Local proposal";
    const event = JSON.stringify({ choices: [{ delta: { content } }] });
    return new Response(`data: ${event}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  }
  throw new Error("External network disabled for local test");
};
