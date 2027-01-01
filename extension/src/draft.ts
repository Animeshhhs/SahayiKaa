// Checks what the AI read, before the card may be used. No AI here, only plain rules.

import type { Doses, QueueItem } from "./types.ts";
import { VACCINES } from "./vaccines.ts";

export type DoseRow = { dose: string; date: string };

/** The card while the ANM is checking it. Everything is text, as in the boxes. */
export type Draft = {
  child_name: string;
  birth_date: string;
  gender: string;
  mother_name: string;
  phone: string;
  aadhaar: string;
  doses: DoseRow[];
};

export const EMPTY: Draft = {
  child_name: "",
  birth_date: "",
  gender: "",
  mother_name: "",
  phone: "",
  aadhaar: "",
  doses: [],
};

/** Cards often have a short year. "14/06/26" -> "14/06/2026". Other text stays as it is. */
export function fullYear(text: string): string {
  return text.trim().replace(/^(\d{1,2}[/.-]\d{1,2}[/.-])(\d{2})$/, "$120$2");
}

/** "5/4/2026" or "5/4/26" -> "2026-04-05". Null if it is not a real date, such as 31/02/2026. */
export function parseDay(text: string): string | null {
  const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(fullYear(text));
  if (!parts) return null;
  const iso = `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

const isNotKnown = (text: string) => /^not known$/i.test(text.trim());
const digits = (text: string) => text.replace(/[ -]/g, "");

// The last Aadhaar digit is a check digit, made with the "Verhoeff" method from these tables.
const TURN = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const SWAP = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** True if the check digit fits. It catches almost every number with one wrong digit. */
export function checkDigitFits(number: string): boolean {
  const last = [...number].reverse().reduce((sum, d, i) => TURN[sum][SWAP[i % 8][+d]], 0);
  return last === 0;
}

/** True if she should look at this number again. Only a hint: she decides, and it never stops her. */
export function worthChecking(aadhaar: string): boolean {
  // Real numbers start with 2 to 9. Made-up ones start with 1 and have no check digit.
  return /^[2-9]\d{11}$/.test(digits(aadhaar)) && !checkDigitFits(digits(aadhaar));
}

/**
 * Everything that must be corrected first: field name, or "dose 3" -> what is wrong.
 * With a session open, its date is the last possible day. On the website there is no session,
 * so there it is today.
 */
export function findProblems(
  draft: Draft,
  today: string,
  sessionDate: string | null = null,
): Record<string, string> {
  const lastDay = sessionDate ?? today;
  const tooLate = sessionDate
    ? `This is after the session's date (${sessionDate.split("-").reverse().join("/")}).`
    : "This is in the future.";
  const problems: Record<string, string> = {};
  const phone = digits(draft.phone);
  const aadhaar = digits(draft.aadhaar);
  const born = parseDay(draft.birth_date);

  if (!phone && !aadhaar) problems.phone = "I need the phone or Aadhaar number to search.";
  else if (phone && !/^\d{10}$/.test(phone)) problems.phone = "A phone number has 10 digits.";

  if (aadhaar && !/^\d{12}$/.test(aadhaar)) problems.aadhaar = "An Aadhaar number has 12 digits.";

  if (!born) problems.birth_date = "Write the date as DD/MM/YYYY.";
  else if (born > lastDay) problems.birth_date = tooLate;

  const dates: Record<string, string> = {};
  draft.doses.forEach(({ dose, date }, i) => {
    const day = parseDay(date);
    const key = `dose ${i}`;
    if (draft.doses.findIndex((other) => other.dose === dose) !== i) {
      problems[key] = "This dose is here twice. Remove one.";
    } else if (isNotKnown(date)) {
      return;
    } else if (!date.trim()) {
      problems[key] =
        'I cannot read this date. Type it, write "not known", or press ✕ if it was not given.';
    } else if (!day) {
      problems[key] = "Write the date as DD/MM/YYYY.";
    } else if (born && day < born) {
      problems[key] = "This is before the child was born.";
    } else if (day > lastDay) {
      problems[key] = `${tooLate} If it is only planned, press ✕.`;
    } else {
      dates[dose] = day;
    }
  });
  if (!draft.doses.length) problems.doses = "I found no doses. Add the ones that were given.";

  // OPV-2 must be later than OPV-1, and so on.
  for (const series of Object.values(VACCINES)) {
    const given = series.filter((dose) => dates[dose]);
    given.slice(1).forEach((dose, i) => {
      if (dates[dose] > dates[given[i]]) return;
      const key = `dose ${draft.doses.findIndex((row) => row.dose === dose)}`;
      problems[key] = `This must be later than ${given[i]}.`;
    });
  }
  return problems;
}

/** The checked card, ready for the queue. */
export function toQueueItem(draft: Draft, id: string): QueueItem {
  const aadhaar = digits(draft.aadhaar);
  const doses: Doses = {};
  for (const { dose, date } of draft.doses) doses[dose] = parseDay(date); // null: not known
  return {
    id,
    note: "From your photo.",
    aadhaar, // kept apart from the card, because the card is sent to our server
    card: {
      child_name: draft.child_name.trim(),
      birth_date: parseDay(draft.birth_date),
      gender: draft.gender,
      mother_name: draft.mother_name.trim(),
      phone: digits(draft.phone),
      has_aadhaar: aadhaar !== "",
      village: "", // not on the card, so she is asked
      asha: "",
      doses,
    },
  };
}
