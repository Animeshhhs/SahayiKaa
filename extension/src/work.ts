// The loop: look at the page, ask the rules for one step, do it, look again.

import { act } from "./act.ts";
import { all, find, pause, press, pressButton, readOptions } from "./dom.ts";
import { findPage, forget, look, waitKey } from "./look.ts";
import type { Panel } from "./panel.ts";
import { applyOrder, isPlainReply, useReply } from "./reply.ts";
import { giveOrder, nextStep } from "./server.ts";
import { hideAadhaar } from "./text.ts";
import type { Answers, Card, Doses, QueueItem, Row, Screen, Step } from "./types.ts";

// For these questions, U-WIN's own list has the possible answers.
const LISTS: Record<string, string> = { village: "LGD Village", asha: "Asha" };
const ANOTHER_NUMBER = "Try another phone number";

/** Thrown when she presses Stop, so the loop ends wherever it is. */
export class Stopped extends Error {}

/**
 * Work on one card. Returns the card with every dose that U-WIN now has, only if the saved
 * record was read back.
 */
export async function work(
  item: QueueItem,
  panel: Panel,
  isStopped: () => boolean,
  orders: string[] = [], // what she typed while I was busy
): Promise<Filled | null> {
  const card = structuredClone(item.card);
  const answers: Answers = {};
  let aadhaar = item.aadhaar; // in U-WIN's boxes, and at the end in her Google Sheet
  let older: Doses = {}; // what U-WIN already had, for the ASHA's list
  let lastAction = "";
  let tries = 0;
  let seen: Screen | null = null;

  /** She wrote an order or a question. The AI finds out what she means. */
  const follow = (text: string, step?: Step) => followOrder(text, step, seen, card, answers, panel);

  forget();
  await closeFinishedRecord();

  while (true) {
    if (isStopped()) throw new Stopped();
    if (orders.length) {
      if ((await follow(orders.shift()!)).stop) return null;
      continue;
    }
    let step: Step;
    try {
      const screen = await look();
      seen = screen;
      screen.tries = tries;
      if (screen.page === "vaccination") {
        const hidden = screen.greyed_out.map((dose) => [dose, null]); // saved, date not shown
        older = { ...Object.fromEntries(hidden), ...screen.saved };
        // Kept with the card, so it is still right if she stops and starts the card again.
        // The birth date shows that this is not another child's record.
        if (screen.person_birth_date === card.birth_date) item.before ??= Object.keys(older);
      }
      if (screen.page === "search_results" && screen.searched_for === "Aadhaar Card") {
        // Remember that the mother is in U-WIN, so she is never registered twice.
        const adult = (row: Row) => !["Infant", "Children"].includes(row.type!);
        answers.mother = screen.results.find(adult) ?? null;
      }
      step = await nextStep(card, answers, screen);
      if (step.child_key) answers.child_key = step.child_key;
      if (step.progress) panel.setProgress(step.progress);
      if (isStopped()) throw new Stopped();

      if (step.kind === "act") {
        // While I was thinking, she may have pressed the button herself. Then look again.
        if (findPage() !== screen.page) {
          await pause(150);
          continue;
        }
        panel.setMood("searching");
        panel.say(step.message);
        const action = JSON.stringify([screen.page, step.action, step.values]);
        tries = action === lastAction ? tries + 1 : 0;
        lastAction = action;
        await act(step, screen, aadhaar);
        // If this tick is gone later, the ANM took it away. A new form starts again.
        if (step.action === "tick_otp_box") answers.otp_ticked = true;
        if (step.action === "skip_otp") answers.otp_ticked = false;
        await pause(150);
        continue;
      }
    } catch (error) {
      if (error instanceof Stopped) throw error;
      step = problem((error as Error).message);
    }
    tries = 0;
    lastAction = "";

    if (step.kind === "done") {
      panel.setMood("saved");
      panel.say(step.message);
      const left = Object.entries(card.doses).filter(
        ([dose]) => !answers.leave_out?.includes(dose) && !answers.keep_saved?.includes(dose),
      );
      const entered = left.map(([dose]) => dose).filter((dose) => !item.before?.includes(dose));
      // U-WIN's own name is the same at every visit, so the server finds the same child again.
      const child_name = seen?.person_name || card.child_name;
      const doses = { ...older, ...Object.fromEntries(left) };
      return { card: { ...card, child_name, doses }, entered };
    }

    if (step.kind === "wait") {
      panel.setMood("your-turn");
      panel.say(step.message);
      const before = waitKey();
      while (waitKey() === before && !orders.length) {
        await pause(300);
        if (isStopped()) throw new Stopped();
      }
      await pause(150);
      continue;
    }

    if (step.kind === "stop") {
      panel.setMood("needs-help");
      step.options = ["Continue", "Leave this card"];
      let reply = await panel.ask(step.message, step.options);
      if (reply && !isPlainReply(step, reply)) {
        const order = await follow(reply, step);
        if (order.stop) return null;
        reply = order.choose;
      }
      if (reply === "Leave this card") return null;
      if (reply === "Continue") {
        forget(); // read everything again
        if (step.question === "wrong_child" && answers.child_key) {
          // The birth date was wrong, so she chooses the child herself this time.
          Object.assign(answers, { child_key: null, wrong_child: true, different_name_ok: false });
        }
      }
      continue;
    }

    // What is left is a question.
    panel.setMood("your-turn");
    const list = LISTS[step.question];
    const choices = list ? await readOptions(list) : step.options;
    step.options = choices;
    let reply = await panel.ask(step.message, choices);
    if (!reply) continue; // she pressed Stop

    const typed = hideAadhaar(reply);
    if (typed.aadhaar) {
      aadhaar = item.aadhaar = typed.aadhaar;
      card.has_aadhaar = true;
      panel.say("I will search with that Aadhaar number. I have hidden it in our chat.");
      if (find("button", "Cancel")) await pressButton("Cancel"); // start the search again
      continue;
    }
    if (!isPlainReply(step, reply)) {
      const order = await follow(reply, step);
      if (order.stop) return null;
      if (!order.choose) continue; // look again, with the changed card
      reply = order.choose;
    }
    const isNumber = reply === ANOTHER_NUMBER;
    if (list && !choices.includes(reply)) {
      if (!isStopped()) panel.say("Please press one of the buttons.");
      continue;
    }
    const result = isNumber
      ? useReply(
          { ...step, question: "phone" },
          await panel.ask("What is the other phone number?", []),
          card,
          answers,
        )
      : useReply(step, reply, card, answers);
    if (result.problem) panel.say(result.problem);
    if (result.giveUp) {
      panel.say("All right, I have stopped. Nothing more will be filled for this card.");
      return null;
    }
  }
}

/** The card as U-WIN has it now, and the doses that were not there before. */
export type Filled = { card: Card; entered: string[] };

type Followed = { choose: string; stop?: boolean };

async function followOrder(
  text: string,
  step: Step | undefined,
  seen: Screen | null,
  card: Card,
  answers: Answers,
  panel: Panel,
): Promise<Followed> {
  panel.setMood("searching");
  // Only names go to the AI, not the ID digits that are written after them.
  const options = step?.options ?? [];
  const names = options.map((option) => option.split("|")[0]);
  const now = {
    question: (step?.message ?? "").slice(0, 600),
    options: names,
    doses: card.doses,
    saved: Object.keys(seen?.saved ?? {}),
    dose_states: seen?.dose_states ?? {},
  };
  let order;
  try {
    order = await giveOrder(hideAadhaar(text).shown, now, seen?.session_date ?? null);
  } catch (error) {
    panel.say((error as Error).message);
    return { choose: "" };
  }
  if (order.choose) {
    const same = options.filter((_, index) => names[index] === order.choose);
    if (same.length === 1) return { choose: same[0] };
    panel.say("Please press the right button yourself.");
    return { choose: "" };
  }
  if (order.stop || !(Object.keys(order.add).length + order.leave_out.length)) {
    panel.say(order.reply);
    return { choose: "", stop: order.stop };
  }
  // The AI may have misunderstood her, so nothing changes before she says yes.
  panel.setMood("your-turn");
  const reply = await panel.ask(order.reply, ["Yes, that is right", "No"]);
  if (/^yes\b/i.test(reply.trim())) applyOrder(order, card, answers);
  else panel.say("All right, I have changed nothing.");
  return { choose: "" };
}

function problem(message: string): Step {
  return {
    kind: "stop",
    message,
    action: null,
    values: {},
    question: "",
    options: [],
    progress: "",
  };
}

/** After a finished entry, U-WIN leaves its success page open. */
async function closeFinishedRecord() {
  if (!waitKey().startsWith("vaccinated")) return;
  const close = find("aside button", "Close") ?? all("mat-dialog-container .custom-close")[0];
  if (close) await press(close);
}
