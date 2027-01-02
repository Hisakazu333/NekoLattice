import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { promisify } from "node:util";
import { sampleCli } from "./fixtures.mjs";

test("generic adapter sample prints local bridge request envelopes", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "send",
      "--bundle-root",
      "/tmp/bundle_adapter_sample",
      "--target-device-id",
      "neko-device-target",
      "--type",
      "workspace"
    ],
    { encoding: "utf8" }
  );

  const request = JSON.parse(stdout);

  assert.equal(request.kind, "bundle.send");
  assert.equal(request.payload.client.client_id, "generic.adapter.sample");
  assert.equal(request.payload.bundle_root, "/tmp/bundle_adapter_sample");
  assert.equal(request.payload.target_device_id, "neko-device-target");
  assert.equal(request.payload.bundle_type, "workspace");
  assert.equal(request.payload.require_trusted_device, true);
});

test("generic adapter sample defaults auth to the smallest read scope", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "auth"
    ],
    { encoding: "utf8" }
  );

  const request = JSON.parse(stdout);

  assert.equal(request.kind, "authorization.request");
  assert.deepEqual(request.payload.requested_scopes, ["bundle.read"]);
});

test("generic adapter sample rejects untrusted sends for sensitive bundle types", () => {
  for (const type of ["skill", "session", "workspace", "agent_profile"]) {
    assert.throws(
      () => execFileSync(
        process.execPath,
        [
          sampleCli,
          "request",
          "send",
          "--bundle-root",
          "/tmp/bundle_adapter_sample",
          "--target-device-id",
          "neko-device-target",
          "--type",
          type,
          "--require-trusted-device",
          "false"
        ],
        { encoding: "utf8", stdio: "pipe" }
      ),
      new RegExp(`${type} bundles require --require-trusted-device true`)
    );
  }

  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "send",
      "--bundle-root",
      "/tmp/bundle_adapter_sample",
      "--target-device-id",
      "neko-device-target",
      "--type",
      "config_snapshot",
      "--require-trusted-device",
      "false"
    ],
    { encoding: "utf8" }
  );
  const request = JSON.parse(stdout);
  assert.equal(request.payload.bundle_type, "config_snapshot");
  assert.equal(request.payload.require_trusted_device, false);
});

test("generic adapter sample prints import and detail request envelopes", () => {
  const detailStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "detail",
      "--staged-bundle-id",
      "bundle_received_1"
    ],
    { encoding: "utf8" }
  );
  const importStdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "import",
      "--staged-bundle-id",
      "bundle_received_1",
      "--type",
      "session",
      "--conflict-strategy",
      "rename"
    ],
    { encoding: "utf8" }
  );

  const detailRequest = JSON.parse(detailStdout);
  const importRequest = JSON.parse(importStdout);

  assert.equal(detailRequest.kind, "bundle.detail");
  assert.equal(detailRequest.payload.client.client_id, "generic.adapter.sample");
  assert.equal(detailRequest.payload.staged_bundle_id, "bundle_received_1");
  assert.equal(importRequest.kind, "bundle.import");
  assert.equal(importRequest.payload.staged_bundle_id, "bundle_received_1");
  assert.equal(importRequest.payload.expected_bundle_type, "session");
  assert.equal(importRequest.payload.conflict_strategy, "rename");
});

test("generic adapter sample prints action result query envelopes", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "results",
      "--action-request-id",
      "adapter-import-001",
      "--after-claimed-at-ms",
      "1234",
      "--limit",
      "5"
    ],
    { encoding: "utf8" }
  );

  const request = JSON.parse(stdout);

  assert.equal(request.kind, "actions.results");
  assert.equal(request.payload.client.client_id, "generic.adapter.sample");
  assert.equal(request.payload.action_request_id, "adapter-import-001");
  assert.equal(request.payload.after_claimed_at_ms, 1234);
  assert.equal(request.payload.limit, 5);
});

test("generic adapter sample prints rollback request envelopes", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "rollback",
      "--bundle-id",
      "bundle_received_1"
    ],
    { encoding: "utf8" }
  );

  const request = JSON.parse(stdout);

  assert.equal(request.kind, "bundle.rollback");
  assert.equal(request.payload.client.client_id, "generic.adapter.sample");
  assert.equal(request.payload.bundle_id, "bundle_received_1");
});

test("generic adapter sample can build action-scoped event poll requests", () => {
  const stdout = execFileSync(
    process.execPath,
    [
      sampleCli,
      "request",
      "events",
      "--request-id",
      "adapter-events-1",
      "--after-event-id",
      "bridge-event-1",
      "--action-request-id",
      "adapter-send-001",
      "--timeout-ms",
      "250"
    ],
    { encoding: "utf8" }
  );

  const request = JSON.parse(stdout);
  assert.equal(request.kind, "events.poll");
  assert.equal(request.payload.after_event_id, "bridge-event-1");
  assert.equal(request.payload.action_request_id, "adapter-send-001");
  assert.equal(request.payload.timeout_ms, 250);
});

const run = promisify(execFile);

async function postEvents(port) {
  return run(process.execPath, [
    sampleCli, "post", "events", "--port", String(port),
    "--request-id", "poll-test", "--timeout-ms", "0"
  ], { timeout: 10000 });
}

async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return server.address().port;
}

test("post sends one request to the current desktop bridge endpoint", async (t) => {
  const requests = [];
  const port = await listen(t, async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, path: req.url, type: req.headers["content-type"], body });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ status: "ok", events: [] }));
  });

  const { stdout } = await postEvents(port);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.method, "POST");
  assert.equal(request.path, "/bridge/request");
  assert.equal(request.type, "application/json");
  const { kind, payload } = JSON.parse(request.body);
  assert.equal(kind, "events.poll");
  assert.equal(payload.request_id, "poll-test");
  assert.equal(payload.timeout_ms, 0);
  assert.deepEqual(JSON.parse(stdout), { status: "ok", events: [] });
});

test("post rejects an invalid port and does not resend a request on redirect", async (t) => {
  let hits = 0;
  const port = await listen(t, (req, res) => {
    hits++;
    if (req.url === "/elsewhere") {
      res.end("{}");
      return;
    }
    res.writeHead(307, { Location: "/elsewhere" });
    res.end("private-reply");
  });

  await assert.rejects(postEvents(port + "/extra"), /--port/);
  assert.equal(hits, 0);
  await assert.rejects(postEvents(port), (error) => {
    assert.match(error.stderr, /HTTP 307/);
    assert.doesNotMatch(error.stderr, /private-reply/);
    return true;
  });
  assert.equal(hits, 1);
});
