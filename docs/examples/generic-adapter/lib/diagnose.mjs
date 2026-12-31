import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { CLIENT } from "./contract.mjs";

const MAX_REPLY_BYTES = 64 * 1024;
const TIMEOUT_MS = 3000;
const messages = {
  authorized: "The reply indicates that this adapter can read transfer status.",
  needs_authorization: "Check this adapter's transfer status permission in the desktop app.",
  connection_refused: "Check that the desktop app is running and the Local Bridge port is current.",
  timeout: "Local Bridge did not finish replying within three seconds.",
  unexpected_response: "Could not confirm a transfer status reply. Check the Local Bridge port."
};

export async function diagnose(args) {
  const [flag, port] = args;
  if (args.length !== 2 || flag !== "--port" || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error("Usage: node generic-adapter.mjs diagnose --port PORT (1-65535)");
  }

  const status = await checkTransferStatus(Number(port));
  return {
    status,
    scope: "transfer.status.read",
    server_identity: "unverified",
    message: messages[status]
  };
}

async function checkTransferStatus(port) {
  const requestId = randomUUID();
  const body = JSON.stringify({
    kind: "transfer.status",
    payload: { request_id: requestId, client: CLIENT, transfer_id: null }
  });
  // Cover both the connection and the entire reply, including a stalled body.
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const response = await new Promise((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1",
        port,
        method: "POST",
        path: "/bridge/request",
        agent: false,
        signal,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
      }, resolve);
      // A 101 reply emits "upgrade" instead of "response".
      req.on("upgrade", (_response, socket) => {
        socket.destroy();
        reject(new Error("Unexpected protocol switch"));
      });
      req.on("error", reject);
      req.end(body);
    });
    const reply = await readReply(response);
    return classifyReply(reply, requestId);
  } catch (error) {
    if (signal.aborted) return "timeout";
    if (error.code === "ECONNREFUSED") return "connection_refused";
    return "unexpected_response";
  }
}

async function readReply(response) {
  const type = response.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (response.statusCode !== 200 || type !== "application/json") {
    response.destroy();
    return null;
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > MAX_REPLY_BYTES) return null;
    chunks.push(chunk);
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  return JSON.parse(text);
}

function classifyReply(reply, requestId) {
  // Matching the request helps identify the reply but cannot authenticate the listener.
  if (reply?.request_id !== requestId ||
      reply.client_id !== CLIENT.client_id ||
      reply.authorization_code !== null) {
    return "unexpected_response";
  }
  if (reply.status === "ok" &&
      reply.security_state === "read_only" &&
      reply.requires_user_confirmation === false) {
    return "authorized";
  }
  if (reply.status === "pending_auth" &&
      reply.security_state === "requires_user_confirmation" &&
      reply.requires_user_confirmation === true) {
    return "needs_authorization";
  }
  return "unexpected_response";
}
