import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { promisify } from "node:util";
import { sampleCli } from "./fixtures.mjs";

const run = promisify(execFile);

async function diagnose(...args) {
  try {
    const { stdout, stderr } = await run(process.execPath, [sampleCli, "diagnose", ...args], { timeout: 12000 });
    return { code: 0, stdout, stderr };
  } catch (error) {
    assert.equal(error.killed, false, "diagnose did not exit on its own");
    return error;
  }
}

async function listen(t, reply) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const message = JSON.parse(body);
    requests.push({ method: req.method, path: req.url, message });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    reply(res, message.payload.request_id);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { port: String(server.address().port), requests };
}

function snapshot(id) {
  return {
    request_id: id,
    client_id: "generic.adapter.sample",
    status: "ok",
    security_state: "read_only",
    requires_user_confirmation: false,
    authorization_code: null,
    transfer_status: null,
    message: "private-response"
  };
}

async function check(port, expected) {
  const { code, stdout, stderr } = await diagnose("--port", port);
  assert.equal(stderr, "");
  assert.equal(code, expected === "authorized" ? 0 : 1);
  assert.doesNotMatch(stdout, /private-|authorization_code|request_id/);
  const result = JSON.parse(stdout);
  assert.equal(result.status, expected);
  assert.equal(result.scope, "transfer.status.read");
  assert.equal(result.server_identity, "unverified");
  assert.ok(result.message.length > 0);
}

test("diagnose checks only this adapter's transfer status and keeps the reply private", async (t) => {
  const { port, requests } = await listen(t, (res, id) => res.end(JSON.stringify({
    ...snapshot(id),
    transfer_status: { file_name: "private-transfer" }
  })));
  await check(port, "authorized");
  assert.equal(requests.length, 1);
  const { method, path, message } = requests[0];
  assert.equal(method, "POST");
  assert.equal(path, "/bridge/request");
  assert.equal(message.kind, "transfer.status");
  assert.deepEqual(message.payload, {
    request_id: message.payload.request_id,
    client: { client_id: "generic.adapter.sample", display_name: "Generic Adapter Sample", app_kind: "generic" },
    transfer_id: null
  });
  assert.ok(message.payload.request_id);
});

test("diagnose reports missing permission without starting an authorization request", async (t) => {
  const { port, requests } = await listen(t, (res, id) => res.end(JSON.stringify({
    ...snapshot(id),
    status: "pending_auth",
    security_state: "requires_user_confirmation",
    requires_user_confirmation: true
  })));
  await check(port, "needs_authorization");
  assert.deepEqual(requests.map(({ message }) => message.kind), ["transfer.status"]);
});

test("diagnose rejects unrelated, inconsistent, malformed and oversized replies", async (t) => {
  const replies = [
    (id) => JSON.stringify({ status: "ok", request_id: id }),
    () => JSON.stringify(snapshot("other-request")),
    (id) => JSON.stringify({ ...snapshot(id), client_id: "another.adapter" }),
    (id) => JSON.stringify({ ...snapshot(id), requires_user_confirmation: true }),
    (id) => JSON.stringify({ ...snapshot(id), authorization_code: "private-code" }),
    (id) => JSON.stringify({ ...snapshot(id), security_state: "requires_user_confirmation" }),
    () => "private-response",
    () => "null",
    (id) => JSON.stringify({ ...snapshot(id), message: "x".repeat(65536) })
  ];
  const { port, requests } = await listen(t, (res, id) => res.end(replies.shift()(id)));
  const count = replies.length;
  for (let i = 0; i < count; i++) await check(port, "unexpected_response");
  assert.equal(requests.length, count);
});

test("diagnose rejects a valid-looking body with the wrong HTTP status or media type", async (t) => {
  const failed = await listen(t, (res, id) => {
    res.statusCode = 503;
    res.end(JSON.stringify(snapshot(id)));
  });
  const text = await listen(t, (res, id) => {
    res.setHeader("Content-Type", "text/plain");
    res.end(JSON.stringify(snapshot(id)));
  });
  await check(failed.port, "unexpected_response");
  await check(text.port, "unexpected_response");
});

test("diagnose rejects an HTTP protocol switch", async (t) => {
  const { port } = await listen(t, (res) => {
    res.writeHead(101, { Connection: "Upgrade", Upgrade: "test" });
    res.end();
  });
  await check(port, "unexpected_response");
});

test("diagnose does not follow redirects", async (t) => {
  const other = await listen(t, (res) => res.end());
  const { port } = await listen(t, (res) => {
    res.writeHead(307, { location: `http://127.0.0.1:${other.port}/` });
    res.end("private-response");
  });
  await check(port, "unexpected_response");
  assert.equal(other.requests.length, 0);
});

test("diagnose times out before headers or during a partial reply", async (t) => {
  const silent = await listen(t, () => {});
  const partial = await listen(t, (res) => res.write("{"));
  await Promise.all([check(silent.port, "timeout"), check(partial.port, "timeout")]);
});

test("diagnose reports a refused connection", async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = String(server.address().port);
  await new Promise((resolve) => server.close(resolve));
  await check(port, "connection_refused");
});

test("diagnose requires one explicit port and never echoes invalid arguments", async (t) => {
  const { port, requests } = await listen(t, (res) => res.end());
  const invalid = [
    [], ["--port"], ["--port", "0"], ["--port", "65536"], ["--port", "private-host"],
    ["--port", port + "/private-path"], ["--port", port, "--port", port], ["--port", port, "--host", "private-host"]
  ];
  for (const args of invalid) {
    const { code, stdout, stderr } = await diagnose(...args);
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.doesNotMatch(stderr, /private-/);
    assert.match(stderr, /--port/);
  }
  assert.equal(requests.length, 0);
});
