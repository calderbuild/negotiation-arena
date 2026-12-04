import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("OAuth, negotiation, transcript and logout use an authenticated owner", async t => {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, [
    "--import", "./tests/fixtures/local-providers.mjs", "node_modules/next/dist/bin/next",
    "start", "--hostname", "127.0.0.1", "--port", String(port),
  ], { stdio: "ignore", env: {
    PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
    SECONDME_CLIENT_ID: "fixture-client", SECONDME_CLIENT_SECRET: "fixture-secret",
    LLM_API_KEY: "fixture-model", LLM_BASE_URL: "https://model.invalid/v1", LLM_MODEL: "fixture-model",
  } });
  t.after(async () => {
    if (server.exitCode === null && !server.signalCode) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
  });
  const call = (path, cookie, body) => fetch(base + path, {
    method: body === undefined ? "GET" : "POST", redirect: "manual",
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (let n = 0; ; n++) {
    try { if ((await call("/api/auth/me")).ok) break; } catch {}
    assert.ok(n < 100 && server.exitCode === null, "Local production build starts");
    await delay(100);
  }
  const cookieFor = (response, name) => {
    const cookie = response.headers.getSetCookie().find(value => value.startsWith(name + "="));
    assert.ok(cookie, "Expected cookie " + name);
    assert.match(cookie, /httponly/i);
    return cookie.split(";")[0];
  };
  const loginAs = async id => {
    const login = await call("/api/auth/login");
    const url = new URL(login.headers.get("location"));
    assert.equal(url.origin, "https://go.second-me.cn");
    const callbackUrl = new URL(url.searchParams.get("redirect_uri"));
    assert.ok(["localhost", "127.0.0.1"].includes(callbackUrl.hostname));
    assert.equal(callbackUrl.port, String(port));
    assert.equal(callbackUrl.pathname, "/api/auth/callback");
    const callback = await call("/api/auth/callback?code=" + id + "&state=" + url.searchParams.get("state"), cookieFor(login, "oauth_state"));
    assert.equal(new URL(callback.headers.get("location")).pathname, "/negotiate/new");
    return cookieFor(callback, "secondme_session");
  };

  const paths = ["/api/negotiate", "/api/negotiate/local/stream", "/api/negotiate/summary"];
  for (const path of paths) assert.equal((await call(path, null, {})).status, 401);
  const missingState = await call("/api/auth/callback?code=first&state=unused");
  assert.equal(new URL(missingState.headers.get("location")).searchParams.get("error"), "auth_failed");
  const first = await loginAs("first");
  const second = await loginAs("second");
  assert.match(first, /^secondme_session=[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(await (await call("/api/auth/me", first)).json(), {
    logged_in: true, user: { userId: "first", name: "Local user", avatar: "" },
  });
  const created = await call("/api/negotiate", first, {
    topic: "Local test", instance_a_id: "agent-a", instance_b_id: "agent-b", position_a: "A", position_b: "B",
  });
  assert.equal(created.status, 200);
  const room = await created.json();
  assert.deepEqual(Object.keys(room).sort(), ["session_config", "session_id"]);
  assert.match(room.session_config, /^[\w-]+$/);
  const stream = "/api/negotiate/" + room.session_id + "/stream";
  assert.equal((await call(stream, second, { ticket: room.session_config })).status, 403);
  const streamed = await call(stream, first, { ticket: room.session_config });
  assert.equal(streamed.status, 200);
  const events = (await streamed.text()).trim().split("\n\n").map(block => {
    const [type, data] = block.split("\n");
    return { type: type.slice(7), data: JSON.parse(data.slice(6)) };
  });
  assert.equal(events.filter(event => event.type === "message").length, 6);
  const done = events.at(-1);
  assert.equal(done.type, "done");
  const summary = { id: room.session_id, ticket: done.data.summary_ticket };
  assert.equal((await call("/api/negotiate/summary", second, summary)).status, 403);
  assert.equal((await call("/api/negotiate/summary", first, { ...summary, ticket: room.session_config })).status, 403);
  const report = await call("/api/negotiate/summary", first, summary);
  assert.equal(report.status, 200);
  assert.equal((await report.json()).summary_text, "Local report");

  const expiring = await loginAs("expiring");
  await delay(1100);
  assert.equal((await call("/api/negotiate", expiring, {})).status, 401);
  const logout = await call("/api/auth/logout", first);
  assert.match(logout.headers.getSetCookie().join(" "), /secondme_session=;/);
  assert.deepEqual(await (await call("/api/auth/me", first)).json(), { logged_in: false });
  assert.equal((await call("/api/negotiate", first, {})).status, 401);
});
