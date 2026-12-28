// Starts on the practice U-WIN page: shows the assistant and connects her to the work.

import { createPanel } from "./panel.ts";
import { getCards, login, whoAmI } from "./server.ts";
import type { QueueItem } from "./types.ts";
import { Stopped, work } from "./work.ts";

let cards: QueueItem[] = [];
let working = false;
let stopped = false;
let ready = false; // signed in, with the queue on screen

const panel = createPanel({
  onOpen: () => {
    if (!ready) showHome();
  },
  onLogin: async (username, password) => {
    try {
      await login(username, password);
      await showHome();
    } catch {
      panel.showLogin();
      panel.say("Wrong username or password.");
    }
  },
  onStart: start,
  onStop: () => {
    stopped = true;
    panel.cancelQuestion();
  },
  onTyped: async (text) => {
    // Simple words for now. The AI will understand full sentences later.
    if (working && /\b(stop|ruko)\b/i.test(text)) {
      stopped = true;
    } else if (!working && /\b(next|fill|start)\b/i.test(text)) {
      const done = await doneCards();
      const next = cards.find((item) => !done.includes(item.id));
      if (next) start(next);
      else panel.say("Every card in your queue is done.");
    } else {
      panel.say(working ? 'Type "stop" to stop me.' : 'Type "fill the next record" to begin.');
    }
  },
});

async function showHome() {
  try {
    const user = await whoAmI();
    if (user.role !== "anm") {
      panel.showLogin();
      panel.say("Only an ANM can enter vaccine records.");
      return;
    }
    cards = await getCards();
    ready = true;
    panel.clear();
    panel.say(`Namaste, ${user.full_name}! These cards are in your queue.`);
    panel.showQueue(cards, await doneCards());
  } catch (error) {
    panel.showLogin();
    panel.say((error as Error).message);
  }
}

async function start(item: QueueItem) {
  if (working) return panel.say("Please finish or stop the current card first.");
  working = true;
  stopped = false;
  panel.setWorking(true);
  panel.setMood("searching"); // so the last card's "Saved" is not still showing
  panel.say(`Starting ${item.card.child_name}'s card.`);
  try {
    const saved = await work(item, panel, () => stopped);
    if (saved) await markDone(item.id);
    else panel.setMood("ready");
  } catch (error) {
    panel.setMood("ready");
    panel.say(error instanceof Stopped ? "Stopped." : (error as Error).message);
  }
  working = false;
  panel.setProgress("");
  panel.setWorking(false);
  panel.showQueue(cards, await doneCards());
}

// Only the queue number is remembered, never a name, phone or Aadhaar number.
async function doneCards(): Promise<string[]> {
  return ((await chrome.storage.local.get("done")).done as string[]) ?? [];
}

async function markDone(id: string) {
  await chrome.storage.local.set({ done: [...new Set([...(await doneCards()), id])] });
}
