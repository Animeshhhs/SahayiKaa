// The page cannot call our backend itself, so it asks background.ts to do it.

import type { Answers, Card, QueueItem, Screen, Step } from "./types.ts";

export type ServerCall = { path: string; body?: unknown };
export type ServerReply = { status: number; data: any };

async function call(path: string, body?: unknown): Promise<any> {
  const reply: ServerReply = await chrome.runtime.sendMessage({ path, body });
  if (reply.status === 200) return reply.data;
  if (reply.status === 401) throw new Error("Please sign in to Sahayika.");
  if (reply.status === 403) throw new Error("Only an ANM can use this.");
  if (reply.status === 0) throw new Error("I cannot reach the Sahayika server. Is it running?");
  throw new Error(`The Sahayika server had a problem (${reply.status}).`);
}

export const whoAmI = (): Promise<{ full_name: string; role: string }> => call("/api/me");
export const login = (username: string, password: string) =>
  call("/api/login", { username, password });
export const getCards = (): Promise<QueueItem[]> => call("/api/anm/cards");
export const nextStep = (card: Card, answers: Answers, screen: Screen): Promise<Step> =>
  call("/api/anm/next-step", { card, answers, screen });
