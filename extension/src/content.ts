// Starts on the U-WIN page, practice or real: shows the assistant and connects her to the work.

import { EMPTY, toQueueItem, type Draft } from "./draft.ts";
import { dateOnPage, isPractice } from "./look.ts";
import { make } from "./make.ts";
import { createPanel } from "./panel.ts";
import { shrink } from "./photos.ts";
import { createReview } from "./review.ts";
import { cardDone, chat, getCards, login, readCard, whoAmI, type ChatMessage } from "./server.ts";
import { hideAadhaar } from "./text.ts";
import type { QueueItem } from "./types.ts";
import { Stopped, work, type Filled } from "./work.ts";

let cards: QueueItem[] = []; // from the website, and the made-up practice cards
let uploaded: QueueItem[] = []; // cards from her photos
let owner = 0; // the id of the ANM whose cards these are
const SLOW_AFTER = 25_000; // milliseconds, before she is offered the backup AI
let working = false;
let stopped = false;
let orders: string[] = []; // what she typed while a card is being filled
let ready = false; // signed in, with the queue on screen

const panel = createPanel({
  onOpen: () => {
    if (!ready) showHome();
  },
  onLogin: async (username, password) => {
    try {
      await login(username, password);
      await showHome();
    } catch (error) {
      panel.showLogin();
      panel.say((error as Error).message);
    }
  },
  onStart: start,
  onPhotos: addCard,
  onStop: () => {
    stopped = true;
    panel.cancelQuestion();
  },
  onTyped: async (text) => {
    if (!ready) return panel.say("Please sign in first.");
    if (working) {
      if (/^(please )?(stop|ruko)[.!]?$/i.test(text)) stopped = true;
      else orders.push(text); // the work loop asks the AI what she means
    } else if (/^(fill |start |open )?(the )?(next|agla)( card| record| one)?[.!]?$/i.test(text)) {
      // This needs no AI, so it is instant.
      const done = await doneCards();
      const next = queue().find((item) => !done.includes(item.id));
      if (next) start(next);
      else panel.say("Every card in your queue is done.");
    } else {
      askAgents(text);
    }
  },
});

const queue = () => [...uploaded, ...cards];

let talk: ChatMessage[] = []; // the last messages, so "yes" or "today" makes sense
let thinking = false;

/** The agents on the server understand her sentence. They only choose; work.ts does the work. */
async function askAgents(typed: string) {
  if (thinking) return panel.say("One moment, I am still thinking.");
  thinking = true;
  const { shown, aadhaar } = hideAadhaar(typed); // the number never leaves this tab
  panel.setMood("searching");
  try {
    const answer = await chat(shown.slice(0, 500), talk, queue(), await doneCards(), dateOnPage());
    talk = [
      ...talk,
      { who: "user" as const, text: shown.slice(0, 500) },
      { who: "assistant" as const, text: answer.reply.slice(0, 500) },
    ].slice(-6);
    if (working) return; // she pressed Start while I was thinking
    panel.setMood("ready");
    const item = queue().find((card) => card.id === answer.start_card);
    if (item) {
      talk = [];
      start(item);
    } else if (answer.draft) {
      talk = [];
      panel.say(answer.reply);
      const draft = { ...EMPTY, ...answer.draft, aadhaar: aadhaar ?? "" };
      review({ photos: [], draft, unsure: ["child_name"] });
    } else {
      panel.offer(answer.reply, answer.options);
    }
  } catch (error) {
    if (!working) panel.setMood("ready");
    panel.say((error as Error).message);
  } finally {
    thinking = false;
  }
}

async function showHome() {
  try {
    const user = await whoAmI();
    if (user.id !== owner) {
      // Someone else signed in, so nothing of the last ANM may stay here.
      owner = user.id;
      cards = [];
      uploaded = [];
      talk = [];
      ready = false;
      panel.allowPhotos(false);
      panel.clear();
    }
    if (user.role !== "anm") {
      panel.showLogin();
      panel.say("Only an ANM can enter vaccine records.");
      return;
    }
    await loadCards();
    uploaded = await savedUploads();
    ready = true;
    panel.allowPhotos(true);
    panel.clear();
    panel.say(
      isPractice()
        ? `Namaste, ${user.full_name}! Press "Add card" to upload a photo, or start a practice ` +
            "card in your queue. Use made-up cards only, because Google's AI reads the photo."
        : `Namaste, ${user.full_name}! ⚠️ This is the REAL U-WIN. Use only the card of a child who ` +
            "came to the session you open. I go by that session's date, not today's date. " +
            "I search, add the child, skip the OTP and tick the card's doses. " +
            "You tick the OTP box and press Verify, Save and Vaccinate.",
    );
    panel.showQueue(queue(), await doneCards());
  } catch (error) {
    panel.showLogin();
    panel.say((error as Error).message);
  }
}

async function loadCards() {
  // The made-up practice cards must never be used on the real site.
  cards = (await getCards()).filter((item) => isPractice() || item.on_server);
  // If the server missed that a card is done, tell it again, so it is never filled twice.
  const done = await doneCards();
  for (const item of cards) if (item.on_server && done.includes(item.id)) await cardDone(item.id);
}

// She may check more cards on the website and then come back to this tab.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !ready || working) return;
  const before = cards.map((item) => item.id);
  try {
    if ((await whoAmI()).id !== owner) return showHome();
    await loadCards();
  } catch {
    return; // the next thing she does will show the problem
  }
  const added = cards.filter((item) => !before.includes(item.id));
  if (!added.length || working) return;
  panel.say(`${added.length} new card(s) from the website.`);
  panel.showQueue(added, await doneCards());
});

async function start(item: QueueItem) {
  if (working) return panel.say("Please finish or stop the current card first.");
  working = true;
  stopped = false;
  orders = [];
  panel.setWorking(true);
  panel.setMood("searching"); // so the last card's "Saved" is not still showing
  panel.say(`Starting ${item.card.child_name || "the baby"}'s card.`);
  try {
    const saved = await work(item, panel, () => stopped, orders);
    if (saved) await markDone(item.id, saved, item.aadhaar);
    else panel.setMood("ready");
  } catch (error) {
    panel.setMood("ready");
    panel.say(error instanceof Stopped ? "Stopped." : (error as Error).message);
  }
  working = false;
  panel.setProgress("");
  panel.setWorking(false);
  panel.showQueue(queue(), await doneCards());
}

/** Read the photos of one child's card and let the ANM check the result. */
async function addCard(files: File[]) {
  if (!ready) return panel.say("Please sign in first.");
  if (files.length > 4) return panel.say("Please add one child at a time, with up to 4 photos.");
  try {
    await read(await Promise.all(files.map(shrink)), false);
  } catch (error) {
    panel.say((error as Error).message); // a file that is not a photo
  }
}

async function read(photos: string[], backup: boolean) {
  if (!working) panel.setMood("searching");
  panel.say(
    backup
      ? "The backup AI is reading the card…"
      : "Reading the card… This usually takes a few seconds.",
  );

  // If Gemini is slow, she may choose the backup. Then Gemini's late answer is ignored.
  let ignore = false;
  const useBackup = make("button", {}, "Use backup AI");
  const offer = make("div", { className: "card" }, "Google's AI is slow today.", useBackup);
  const timer = setTimeout(() => !backup && panel.show(offer), SLOW_AFTER);
  useBackup.onclick = () => {
    ignore = true;
    offer.remove();
    read(photos, true);
  };

  try {
    const { reading, pretend } = await readCard(photos, backup);
    if (ignore) return;
    if (pretend && !isPractice()) {
      throw new Error("The AI is not connected, so I cannot read a real card.");
    }
    if (pretend) {
      panel.say(
        "The AI is not connected yet. These details are made up. They are NOT from your photo.",
      );
    }
    const { unsure, ...draft } = reading;
    review({ photos, draft, unsure, backup });
  } catch (error) {
    if (ignore) return;
    panel.say((error as Error).message);
    panel.say(
      backup
        ? "You can type the details yourself, or cancel and try again."
        : "You can type the details yourself, use the backup AI, or cancel and try again.",
    );
    const onBackup = backup ? undefined : () => read(photos, true);
    review({ photos, draft: EMPTY, unsure: [], onBackup });
  } finally {
    clearTimeout(timer);
    offer.remove();
  }
}

type Review = {
  photos: string[];
  draft: Draft;
  unsure: string[];
  backup?: boolean;
  onBackup?: () => void;
};

function review({ onBackup, ...card }: Review) {
  const form = createReview({
    ...card,
    onBackup:
      onBackup &&
      (() => {
        form.remove();
        onBackup();
      }),
    onCancel: () => {
      form.remove(); // the photo and the numbers go with it
      if (!working) panel.setMood("ready");
      panel.say("Cancelled. Nothing was kept from that photo.");
    },
    sessionDate: dateOnPage,
    onDone: async (checked) => {
      form.remove();
      const item = toQueueItem(checked, crypto.randomUUID());
      uploaded.push(item);
      await saveUploads();
      if (!working) return start(item);
      panel.say("Added to your queue. You can start it after this card.");
    },
  });
  if (!working) panel.setMood("your-turn");
  panel.show(form);
}

// Uploaded cards stay in Chrome's memory, so a page refresh does not lose them. They are gone
// when Chrome is closed, or when another person signs in.
type Saved = { owner: number; items: QueueItem[] };

async function savedUploads(): Promise<QueueItem[]> {
  const saved = (await chrome.storage.session.get("uploaded")).uploaded as Saved | undefined;
  if (owner && saved?.owner === owner) return saved.items;
  await chrome.storage.session.remove("uploaded");
  return [];
}

const saveUploads = () => chrome.storage.session.set({ uploaded: { owner, items: uploaded } });

// Only the queue number is remembered, never a name, phone or Aadhaar number.
async function doneCards(): Promise<string[]> {
  return ((await chrome.storage.local.get("done")).done as string[]) ?? [];
}

async function markDone(id: string, { card, entered }: Filled, aadhaar: string) {
  // First of all, so that a refresh right now does not lose it.
  await chrome.storage.local.set({ done: [...new Set([...(await doneCards()), id])] });
  const fromWebsite = cards.find((item) => item.id === id && item.on_server);
  if (fromWebsite) {
    fromWebsite.aadhaar = ""; // no longer needed
    fromWebsite.card.has_aadhaar = false;
  }
  // The record is already safe in U-WIN. If this fails, loadCards() tells the server later.
  await cardDone(id, card, aadhaar, entered).catch(() => {});
  const item = uploaded.find((card) => card.id === id);
  if (item) {
    item.aadhaar = ""; // no longer needed
    item.card.has_aadhaar = false;
    await saveUploads();
  }
}
