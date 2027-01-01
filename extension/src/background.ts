// Runs outside the page. Its only job is to call our own backend, with her login cookie.

import type { ServerCall, ServerReply } from "./server.ts";

const SERVER = "http://localhost:8000";
const ALLOWED = [
  "/api/me",
  "/api/login",
  "/api/anm/cards",
  "/api/anm/chat",
  "/api/anm/cards/done",
  "/api/anm/next-step",
  "/api/anm/order",
  "/api/anm/read-card",
  "/api/anm/read-card/result",
];

// Uploaded cards wait in Chrome's memory, never on the disk. This lets content.ts use it.
chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });

async function callServer({ path, body }: ServerCall): Promise<ServerReply> {
  if (!ALLOWED.includes(path)) return { status: 403, data: null };
  try {
    const response = await fetch(SERVER + path, {
      method: body ? "POST" : "GET",
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  } catch {
    // Either Chrome is blocking us (the ANM can switch off "Site access"), or the server is off.
    const allowed = await chrome.permissions.contains({ origins: [`${SERVER}/*`] });
    return { status: 0, data: { blocked: !allowed } };
  }
}

chrome.runtime.onMessage.addListener((message: ServerCall, _sender, reply) => {
  callServer(message).then(reply);
  return true; // tells Chrome that the reply comes later
});
