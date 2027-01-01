// The page cannot call our backend itself, so it asks background.ts to do it.

import type { DoseRow, Draft } from "./draft.ts";
import type { Answers, Card, Doses, QueueItem, Screen, Step } from "./types.ts";

export type ServerCall = { path: string; body?: unknown };
export type ServerReply = { status: number; data: any };

async function call(path: string, body?: unknown): Promise<any> {
  // After the extension is reloaded, a page that was already open is cut off from it.
  if (!chrome.runtime?.id) throw new Error("I was updated. Please refresh this page.");
  const reply: ServerReply = await chrome.runtime.sendMessage({ path, body });
  if (reply.status === 200) return reply.data;
  if (reply.status === 401) {
    const wrong = path === "/api/login";
    throw new Error(wrong ? "Wrong username or password." : "Please sign in to Sahayika.");
  }
  if (reply.status === 403) throw new Error("Only an ANM can use this.");
  if (reply.data?.blocked) {
    throw new Error(
      "Chrome is blocking me from the Sahayika server. Open chrome://extensions, press Details " +
        'on Sahayika, and under "Site access" choose "On all sites" or allow localhost:8000.',
    );
  }
  if (reply.status === 0) throw new Error("I cannot reach the Sahayika server. Is it running?");
  if (typeof reply.data?.detail === "string") throw new Error(reply.data.detail);
  throw new Error(`The Sahayika server had a problem (${reply.status}).`);
}

export const whoAmI = (): Promise<{ id: number; full_name: string; role: string }> => call("/api/me");
export const login = (username: string, password: string) =>
  call("/api/login", { username, password });
export const getCards = (): Promise<QueueItem[]> => call("/api/anm/cards");
/** `card` is as it was filled in U-WIN, so the ASHA's list also gets the new doses. The Aadhaar
 * number and the doses that were `entered` now are for the ANM's Google Sheet. */
export const cardDone = (id: string, card?: Card, aadhaar = "", entered: string[] = []) =>
  call("/api/anm/cards/done", { id, card, aadhaar, entered });
export const nextStep = (card: Card, answers: Answers, screen: Screen): Promise<Step> =>
  call("/api/anm/next-step", { card, answers, screen });

type CardResult = {
  reading: Draft & { unsure: string[] };
  pretend: boolean; // no AI key yet, so the details are made up
  backup: boolean;
};

/** Reading can take half a minute, so ask until it is ready. The server gives up after a minute. */
export async function readCard(photos: string[], backup: boolean): Promise<CardResult> {
  const started = await call("/api/anm/read-card", { photos, backup });
  while (true) {
    const result: CardResult | null = await call("/api/anm/read-card/result", started);
    if (result) return result; // null: still reading. The server waits before it says so.
  }
}

export type ChatMessage = { who: "user" | "assistant"; text: string };
export type ChatAnswer = {
  reply: string;
  options: string[];
  start_card: string; // the id of the card to fill now, or ""
  draft: { child_name: string; phone: string; doses: DoseRow[] } | null;
};

/** The agents see only these details of her cards. The Aadhaar number is never among them. */
export const chat = (
  text: string,
  history: ChatMessage[],
  items: QueueItem[],
  done: string[],
  sessionDate: string | null,
): Promise<ChatAnswer> =>
  call("/api/anm/chat", {
    text,
    history,
    session_date: sessionDate, // "today" in the chat means this date
    cards: items.map(({ id, card }) => ({
      id,
      child_name: card.child_name,
      phone: card.phone,
      birth_date: card.birth_date,
      doses: Object.keys(card.doses),
      done: done.includes(id),
    })),
  });

/** What she is doing right now, so the AI understands "yes" or "add mr1". No Aadhaar number. */
export type Work = Pick<Screen, "dose_states"> & {
  question: string;
  options: string[];
  doses: Doses;
  saved: string[];
};
export type Order = {
  reply: string;
  add: Doses;
  leave_out: string[];
  choose: string; // one of the buttons, or ""
  stop: boolean;
};

export const giveOrder = (text: string, work: Work, sessionDate: string | null): Promise<Order> =>
  call("/api/anm/order", { text: text.slice(0, 500), work, session_date: sessionDate });
