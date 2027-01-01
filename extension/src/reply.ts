// Puts the ANM's reply in the right place, so the same question is not asked again.

import { parseDay } from "./draft.ts";
import { readDate } from "./text.ts";
import type { Answers, Card, Doses, Step } from "./types.ts";

type Result = { problem?: string; giveUp?: boolean };

const CARD_TEXT = ["child_name", "mother_name", "gender", "village", "asha"] as const;

export function useReply(step: Step, reply: string, card: Card, answers: Answers): Result {
  const text = reply.trim();
  const yes = text.toLowerCase().startsWith("yes");

  switch (step.question) {
    case "phone":
    case "phone_ok":
      if (!/^\d{10}$/.test(text)) return { problem: "A mobile number has 10 digits." };
      card.phone = text;
      answers.phone_ok = true;
      answers.not_listed = false; // another number shows other children
      return {};

    case "birth_date":
      card.birth_date = parseDay(text);
      return card.birth_date ? {} : { problem: "Write the date as DD/MM/YYYY." };

    case "child_key":
    case "aadhaar_child": {
      // A button gives "Rohan Kumar|0102". She may also type the name, if only one child has it.
      const same = step.options.filter(
        (option) => option.split("|")[0].toLowerCase() === text.toLowerCase(),
      );
      const choice = step.options.includes(text) ? text : same.length === 1 ? same[0] : "";
      if (!choice) return { problem: "Please press the button with the child's name." };
      if (choice === "None of these children") answers.not_listed = true;
      else if (choice === "None of these, search by mobile") answers.not_in_aadhaar = true;
      else answers.child_key = choice;
      answers.different_name_ok = false;
      return {};
    }

    case "register_family": // the mother first, then the child
    case "register_child":
      if (!yes) return { problem: "Please press one of the buttons." };
      answers.child_is_new = true;
      answers.parent_is_new = step.question === "register_family";
      return {};

    case "different_name_ok":
      answers.different_name_ok = yes;
      if (!yes) answers.child_key = null;
      return {};

    case "guardian_key":
      if (text === "Not in this list") answers.parent_is_new = true;
      else answers.guardian_key = text;
      return {};

    case "parent_birth_year":
      if (!/^(19|20)\d{2}$/.test(text)) return { problem: "Write the year with 4 digits." };
      answers.parent_birth_year = text;
      answers.parent_is_new = true;
      return {};

    case "parent_birth_date": {
      const date = readDate(text);
      if (!date) return { problem: "Write the date as DD/MM/YYYY." };
      if (!date.startsWith(answers.parent_birth_year ?? "")) {
        return { problem: `The year must be ${answers.parent_birth_year}, as you told me.` };
      }
      answers.parent_birth_date = date;
      return {};
    }

    case "guardian_is_mother":
    case "outside_village":
      answers[step.question] = yes;
      return {};

    case "pvtg":
      answers[step.question] = yes ? "Yes" : "No";
      return {};

    case "only_card": // eligible doses that are not on the card
      if (!yes) answers.only_card = true;
      else for (const [dose, day] of Object.entries(step.values)) card.doses[dose] = readDate(day!);
      return {};

    case "keep_saved":
      if (!yes) return { giveUp: true };
      answers.keep_saved = [...(answers.keep_saved ?? []), ...Object.keys(step.values)];
      return {};

    case "leave_out":
      if (!text.startsWith("Leave out ")) return { giveUp: true };
      leaveOut(text, answers);
      return {};

    case "doses": {
      if (text.startsWith("Leave out ")) {
        leaveOut(text, answers);
        return {};
      }
      const given = /^Yes, (.+) was given$/.exec(text);
      if (!given) return { giveUp: true }; // the card itself must be corrected
      card.doses[given[1]] = null;
      return {};
    }
  }

  const field = CARD_TEXT.find((name) => name === step.question);
  if (!field || !text) return { problem: "Please write an answer." };
  card[field] = text;
  return {};
}

function leaveOut(text: string, answers: Answers) {
  const doses = text.replace("Leave out ", "").split(", ");
  answers.leave_out = [...(answers.leave_out ?? []), ...doses];
}

/** True if the reply can be used as it is. Anything else goes to the AI, which finds out more. */
export function isPlainReply(step: Step, reply: string): boolean {
  const text = reply.trim().toLowerCase();
  if (!step.options.length) return true; // she was asked to write something
  if (step.options.some((option) => [option, option.split("|")[0]].includes(reply.trim())))
    return true;
  if (/^\d{10}$/.test(text)) return step.question === "phone_ok";
  return /^(yes|no)[.!]?$/.test(text) && step.options.some((option) => /^(yes|no)\b/i.test(option));
}

/** Change the card as she ordered, after she said yes. */
export function applyOrder(
  order: { add: Doses; leave_out: string[] },
  card: Card,
  answers: Answers,
) {
  Object.assign(card.doses, order.add);
  const left = [...(answers.leave_out ?? []), ...order.leave_out];
  answers.leave_out = left.filter((dose) => !(dose in order.add));
}
