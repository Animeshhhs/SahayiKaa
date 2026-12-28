// The loop: look at the page, ask the rules for one step, do it, look again.

import { act } from "./act.ts";
import { find, pause, press, pressButton } from "./dom.ts";
import { forget, look, waitKey } from "./look.ts";
import type { Panel } from "./panel.ts";
import { useReply } from "./reply.ts";
import { nextStep } from "./server.ts";
import { hideAadhaar } from "./text.ts";
import type { Answers, QueueItem, Row, Step } from "./types.ts";

const ANOTHER_NUMBER = "Try another phone number";

/** Thrown when she presses Stop, so the loop ends wherever it is. */
export class Stopped extends Error {}

/** Work on one card. Returns true only if the saved record was read back. */
export async function work(item: QueueItem, panel: Panel, isStopped: () => boolean) {
  const card = structuredClone(item.card);
  const answers: Answers = {};
  let aadhaar = item.aadhaar; // stays here, in this tab's memory
  let lastAction = "";
  let tries = 0;

  forget();
  await closeFinishedRecord();

  while (true) {
    if (isStopped()) throw new Stopped();
    let step: Step;
    try {
      const screen = await look();
      screen.tries = tries;
      if (screen.page === "search_results" && screen.searched_for === "Aadhaar Card") {
        // Remember that the mother is in U-WIN, so she is never registered twice.
        const adult = (row: Row) => !["Infant", "Children"].includes(row.type!);
        answers.mother = screen.results.find(adult) ?? null;
      }
      step = await nextStep(card, answers, screen);
      if (step.progress) panel.setProgress(step.progress);
      if (isStopped()) throw new Stopped();

      if (step.kind === "act") {
        panel.setMood("searching");
        panel.say(step.message);
        const action = JSON.stringify([screen.page, step.action, step.values]);
        tries = action === lastAction ? tries + 1 : 0;
        lastAction = action;
        await act(step, screen, aadhaar);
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
      return true;
    }

    if (step.kind === "wait") {
      panel.setMood("your-turn");
      panel.say(step.message);
      const before = waitKey();
      while (waitKey() === before) {
        await pause(300);
        if (isStopped()) throw new Stopped();
      }
      await pause(150);
      continue;
    }

    if (step.kind === "stop") {
      panel.setMood("needs-help");
      const reply = await panel.ask(step.message, ["Continue", "Leave this card"]);
      if (reply === "Leave this card") return false;
      forget();
      continue;
    }

    // What is left is a question.
    panel.setMood("your-turn");
    const reply = await panel.ask(step.message, step.options);

    const typed = hideAadhaar(reply);
    if (typed.aadhaar) {
      aadhaar = typed.aadhaar;
      card.has_aadhaar = true;
      panel.say("I will search with that Aadhaar number. I have hidden it in our chat.");
      if (find("button", "Cancel")) await pressButton("Cancel"); // start the search again
      continue;
    }
    const isNumber = reply === ANOTHER_NUMBER;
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
      return false;
    }
  }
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
  const close = find("aside button", "Close");
  if (close) await press(close);
}
