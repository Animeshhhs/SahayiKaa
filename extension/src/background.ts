// Runs outside the page. Its only job is to call our own backend, with her login cookie.

import type { ServerCall, ServerReply } from "./server.ts";

const SERVER = "http://localhost:8000";
const ALLOWED = ["/api/me", "/api/login", "/api/anm/cards", "/api/anm/next-step"];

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
    return { status: 0, data: null }; // the server is off
  }
}

chrome.runtime.onMessage.addListener((message: ServerCall, _sender, reply) => {
  callServer(message).then(reply);
  return true; // tells Chrome that the reply comes later
});
