// Which vaccines U-WIN shows for a child, and the state of each dose.
//
// SEEN in the recording: the names, their order, the three states, that only the
// next dose is "Eligible", and that finished vaccines turn grey.
// ASSUMED: the exact ages and gaps below. They follow the printed card and give the
// same result as the recording, but U-WIN's own rules are not known.

import { daysBetween } from "./dates.ts";

const WEEK = 7;
const MONTH = 30.44;

type Dose = { code: string; minAge: number; minGap: number }; // both in days
// startAge and maxAge: the child's age in days between which the vaccine is listed.
export type Vaccine = { name: string; doses: Dose[]; startAge?: number; maxAge?: number };
export type Given = Record<string, string>; // dose code -> date, "" if unknown
export type DoseRow = { code: string; state: "done" | "eligible" | "upcoming"; date?: string };

const dose = (code: string, minAge: number, minGap = 4 * WEEK): Dose => ({ code, minAge, minGap });

// Shown under Current only while the child is young enough to get them.
export const BIRTH_VACCINES: Vaccine[] = [
  { name: "Bacillus Calmette Guerin (BCG)", doses: [dose("BCG", 0)], maxAge: 365 },
  { name: "Oral Polio Vaccine (OPV) - 0", doses: [dose("OPV-0", 0)], maxAge: 15 },
  { name: "Hepatitis B-Birth dose", doses: [dose("Hep B-0", 0)], maxAge: 1 },
];

const LATER_VACCINES: Vaccine[] = [
  {
    name: "Oral Polio Vaccine (OPV)",
    doses: [
      dose("OPV-1", 6 * WEEK),
      dose("OPV-2", 10 * WEEK),
      dose("OPV-3", 14 * WEEK),
      dose("OPV - Booster", 16 * MONTH),
    ],
  },
  {
    name: "Rotavirus(RVV)",
    doses: [dose("RVV-1", 6 * WEEK), dose("RVV-2", 10 * WEEK), dose("RVV-3", 14 * WEEK)],
  },
  {
    name: "Fractional dose of Inactivated Polio Vaccine(fIPV)",
    doses: [dose("fIPV-1", 6 * WEEK), dose("fIPV-2", 14 * WEEK), dose("fIPV-3", 9 * MONTH)],
  },
  {
    name: "Pneumococcal Conjugate Vaccine (PCV)",
    doses: [dose("PCV-1", 6 * WEEK), dose("PCV-2", 14 * WEEK), dose("PCV-Booster", 9 * MONTH)],
  },
  {
    name: "Pentavalent",
    doses: [dose("Penta-1", 6 * WEEK), dose("Penta-2", 10 * WEEK), dose("Penta-3", 14 * WEEK)],
  },
  {
    name: "Measles and Rubella (MR)",
    doses: [dose("MR-1", 9 * MONTH), dose("MR-2", 16 * MONTH, 6 * MONTH)],
  },
  {
    name: "Japanese Encephalitis(JE)",
    doses: [dose("JE-1", 9 * MONTH), dose("JE-2", 16 * MONTH, 6 * MONTH)],
  },
  // Always grey in the recording, so its doses are not known.
  { name: "Diphtheria,Pertussis and Tetanus(DPT)", doses: [], startAge: 16 * MONTH },
  {
    name: "Diphtheria,Pertussis and Tetanus(DPT)-Booster",
    doses: [dose("DPT Booster-1", 16 * MONTH), dose("DPT Booster-2", 60 * MONTH)],
  },
  {
    name: "Vitamin - A",
    // Vit A-1 at 9 months, A-2 at 16 months, then one every 6 months.
    doses: [9, 16, 24, 30, 36, 42, 48, 54, 60].map((months, i) =>
      dose(`Vit A-${i + 1}`, months * MONTH, 6 * MONTH),
    ),
  },
];

export const ALL_VACCINES = [...BIRTH_VACCINES, ...LATER_VACCINES];

/** A vaccine is listed once the child is old enough for its first dose. */
export const previousVaccines = (birth: string, today: string) =>
  ALL_VACCINES.filter((v) => daysBetween(birth, today) >= (v.startAge ?? v.doses[0].minAge));

export const currentVaccines = (birth: string, today: string) =>
  previousVaccines(birth, today).filter(
    (v) => v.maxAge === undefined || daysBetween(birth, today) <= v.maxAge,
  );

/** The doses listed under one vaccine on the Current Vaccination tab. */
export function doseRows(vaccine: Vaccine, given: Given, birth: string, today: string): DoseRow[] {
  const age = daysBetween(birth, today);
  const rows: DoseRow[] = [];
  let lastDate = "";
  let nextFound = false;

  for (const { code, minAge, minGap } of vaccine.doses) {
    if (code in given) {
      rows.push({ code, state: "done", date: given[code] });
      lastDate = given[code];
    } else if (!nextFound) {
      nextFound = true;
      const gapOk = !lastDate || daysBetween(lastDate, today) >= minGap;
      rows.push({ code, state: age >= minAge && gapOk ? "eligible" : "upcoming" });
    } else {
      // One dose after the next one is shown, if the child is old enough for it.
      if (minAge <= age) rows.push({ code, state: "upcoming" });
      break;
    }
  }
  return rows;
}

export const isFinished = (vaccine: Vaccine, given: Given) =>
  vaccine.doses.every((d) => d.code in given);
