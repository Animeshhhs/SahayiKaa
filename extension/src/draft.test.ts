import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkDigitFits,
  EMPTY,
  findProblems,
  fullYear,
  parseDay,
  toQueueItem,
  worthChecking,
  type Draft,
} from "./draft.ts";

const TODAY = "2026-12-30";
const good: Draft = {
  ...EMPTY,
  child_name: " Meera Demo ",
  birth_date: "20/10/2026",
  mother_name: "Rani Demo",
  phone: "55500 10088",
  aadhaar: "1000 0000 0188",
  doses: [
    { dose: "OPV-1", date: "1/12/2026" },
    { dose: "OPV-2", date: "30/12/2026" },
    { dose: "BCG", date: "not known" },
  ],
};
const problems = (changes: Partial<Draft>) => findProblems({ ...good, ...changes }, TODAY);
const dose = (dose: string, date: string) => problems({ doses: [{ dose, date }] })["dose 0"];

test("reads dates, and refuses days that do not exist", () => {
  assert.equal(parseDay("5/4/2026"), "2026-04-05");
  assert.equal(parseDay("05-04-2026"), "2026-04-05");
  for (const bad of ["31/02/2026", "2026-04-05", "5/4/2", "31/02/26", "", "13/13/2026"]) {
    assert.equal(parseDay(bad), null, bad);
  }
});

test("a short year on the card gets 20 in front", () => {
  assert.equal(fullYear("14/06/26"), "14/06/2026");
  assert.equal(fullYear("14-06-26"), "14-06-2026");
  for (const same of ["14/06/2026", "not known", "", "14/06"]) assert.equal(fullYear(same), same);
  const card = { ...good, birth_date: "14/06/26", doses: [{ dose: "OPV-1", date: "28/07/26" }] };
  assert.deepEqual(findProblems(card, TODAY), {});
  assert.equal(toQueueItem(card, "1").card.doses["OPV-1"], "2026-07-28");
});

test("the check digit catches every single wrong digit", () => {
  const number = "236"; // the well-known example: 23 has the check digit 6
  assert.ok(checkDigitFits(number));
  for (let i = 0; i < 3; i++) {
    for (let d = 0; d < 10; d++) {
      const changed = number.slice(0, i) + d + number.slice(i + 1);
      assert.equal(checkDigitFits(changed), changed === number, changed);
    }
  }
});

test("an unusual Aadhaar number gets a hint, but the ANM may still use it", () => {
  assert.ok(worthChecking("4000 0000 0000"));
  assert.deepEqual(problems({ aadhaar: "4000 0000 0000" }), {}); // so nothing stops her
  for (const fine of ["", "1000 0000 0188", "40000"]) assert.ok(!worthChecking(fine), fine);
});

test("a good card has no problems", () => {
  assert.deepEqual(problems({}), {});
  assert.deepEqual(problems({ phone: "" }), {}); // the Aadhaar number is enough to search
  assert.deepEqual(problems({ aadhaar: "" }), {});
});

test("finds mistakes in the numbers and the birth date", () => {
  assert.match(problems({ phone: "", aadhaar: "" }).phone, /to search/);
  assert.match(problems({ phone: "555001008" }).phone, /10 digits/);
  assert.match(problems({ aadhaar: "10000000018" }).aadhaar, /12 digits/);
  assert.match(problems({ birth_date: "31/02/2026" }).birth_date, /DD\/MM/);
  assert.match(problems({ birth_date: "31/12/2026" }).birth_date, /future/);

  // With a session open, only its date counts, not the computer's.
  const inSession = (birth_date: string, sessionDate: string) =>
    findProblems({ ...good, birth_date }, TODAY, sessionDate).birth_date;
  assert.match(inSession("31/12/2026", "2026-12-29"), /after the session's date \(29\/12\/2026\)/);
  assert.equal(inSession("31/12/2026", "2027-01-05"), undefined);
});

test("finds mistakes in the doses", () => {
  assert.match(dose("BCG", ""), /cannot read/);
  assert.match(dose("BCG", "19/10/2026"), /before the child was born/);
  assert.match(dose("BCG", "31/12/2026"), /future/);
  assert.match(dose("BCG", "soon"), /DD\/MM/);
  assert.match(problems({ doses: [] }).doses, /no doses/);
  const twice = [good.doses[0], good.doses[0]];
  assert.match(problems({ doses: twice })["dose 1"], /twice/);
  const swapped = [
    { dose: "OPV-2", date: "01/12/2026" },
    { dose: "OPV-1", date: "02/12/2026" },
  ];
  assert.match(problems({ doses: swapped })["dose 0"], /later than OPV-1/);
});

test("the Aadhaar number is kept apart from the card that goes to our server", () => {
  const item = toQueueItem(good, "x");
  assert.equal(item.aadhaar, "100000000188");
  assert.equal(item.card.has_aadhaar, true);
  assert.ok(!JSON.stringify(item.card).includes("0188"));
  assert.equal(item.card.phone, "5550010088");
  assert.equal(item.card.child_name, "Meera Demo");
  assert.deepEqual(item.card.doses, { "OPV-1": "2026-12-01", "OPV-2": "2026-12-30", BCG: null });
});
