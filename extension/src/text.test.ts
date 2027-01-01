import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_VACCINES } from "../../mock-uwin/src/vaccines.ts";
import { layout } from "./drag.ts";
import { applyOrder, isPlainReply, useReply } from "./reply.ts";
import {
  hideAadhaar,
  isOnlyForAnm,
  readBirthDate,
  readDate,
  readMonth,
  readSessionDate,
  todayIso,
} from "./text.ts";
import type { Answers, Card, Step } from "./types.ts";
import { VACCINES } from "./vaccines.ts";

const card = (): Card => ({
  phone: "",
  has_aadhaar: false,
  child_name: "",
  birth_date: null,
  gender: "",
  mother_name: "",
  village: "",
  asha: "",
  doses: { "OPV-2": "2026-05-15" },
});
const asked = (question: string, options: string[] = []): Step => ({
  kind: "ask",
  message: "",
  action: null,
  values: {},
  question,
  options,
  progress: "",
});

test("only the ANM presses the buttons that save or remove something", () => {
  const hers = [
    "Submit",
    "Verify & Continue",
    "Save & Continue",
    "Vaccinate Member",
    "Reject Member",
    "End Session",
    "Undo Vaccination Detail for Puja Kumari",
    "Reset practice data",
    "I hereby confirm that these details are correct",
  ];
  for (const name of hers) assert.equal(isOnlyForAnm(name), true, name);
  for (const name of [
    "Continue ›",
    "skip OTP",
    "Select all doses for which eligible",
    "I hereby confirm that the beneficiary did not receive the One Time Password (OTP)",
    "Search",
    "Previous Vaccination",
    "OPV-1",
    "Saveeta",
    "Rejected 0",
  ]) {
    assert.equal(isOnlyForAnm(name), false, name);
  }
});

test("an Aadhaar number is hidden, but a mobile number and a date are not", () => {
  for (const typed of ["100000000101", "1000 0000 0101", "1000-0000-0101"]) {
    const { shown, aadhaar } = hideAadhaar(`it is ${typed} ok`);
    assert.equal(shown, "it is [ID hidden] ok");
    assert.equal(aadhaar, "100000000101");
  }
  for (const typed of ["5550010001", "30/12/2026", "2026"]) {
    assert.deepEqual(hideAadhaar(typed), { shown: typed, aadhaar: "" });
  }
});

test("the assistant and her chat always stay on the screen", () => {
  for (const screen of [
    { width: 1280, height: 800 },
    { width: 1366, height: 600 },
    { width: 800, height: 420 },
  ]) {
    for (let x = -200; x < screen.width + 200; x += 50) {
      for (let y = -200; y < screen.height + 200; y += 50) {
        const { assistant, chat } = layout({ x, y }, screen);
        assert.ok(assistant.x >= 0 && assistant.x + 96 <= screen.width);
        assert.ok(assistant.y >= 0 && assistant.y + 96 <= screen.height);
        assert.ok(chat.x >= 0 && chat.x + chat.width <= screen.width);
        assert.ok(chat.y >= 0 && chat.y + chat.height <= screen.height);
        assert.ok(chat.height >= 360, "too small to read");
        const apart =
          chat.x >= assistant.x + 96 ||
          chat.x + chat.width <= assistant.x ||
          chat.y >= assistant.y + 96 ||
          chat.y + chat.height <= assistant.y;
        assert.ok(apart, "the chat covers her");
      }
    }
  }
});

test("dates are read from the page", () => {
  assert.equal(readDate("30/12/2026"), "2026-12-30");
  assert.equal(readDate("N/A"), null);
  assert.equal(readBirthDate("Female | 1y 4m 26d | 4-AUG-2025"), "2025-08-04");
  assert.equal(readBirthDate("Female 5m 23d 01-Feb-2026"), "2026-02-01");
  const heading = "RI - Children And Pregnant Women | 0 - 49Y (3 Dec 2026) (6:48 AM - 3:00 PM)";
  assert.equal(readSessionDate(heading), "2026-12-03");
  assert.equal(readSessionDate("RI - Children And Pregnant Women (Today)"), null);
  assert.equal(todayIso(new Date(2026, 0, 5)), "2026-01-05");
});

test("vaccine names are the same as on the practice site", () => {
  const onSite = Object.fromEntries(ALL_VACCINES.map((v) => [v.name, v.doses.map((d) => d.code)]));
  assert.deepEqual(VACCINES, onSite);
});

test("replies go to the right place", () => {
  const c = card();
  const a: Answers = {};
  useReply(asked("phone_ok"), "5550010001", c, a);
  useReply(asked("birth_date"), "04/08/2025", c, a);
  useReply(asked("village"), "DEMO TOLA 1", c, a);
  useReply(asked("outside_village"), "No", c, a);
  useReply(asked("doses"), "Yes, OPV-1 was given", c, a);
  useReply(asked("leave_out"), "Leave out Penta-2, PCV-1", c, a);
  assert.deepEqual([c.phone, c.birth_date, c.village], ["5550010001", "2025-08-04", "DEMO TOLA 1"]);
  assert.equal(c.doses["OPV-1"], null);
  assert.deepEqual(a, {
    phone_ok: true,
    not_listed: false,
    outside_village: false,
    leave_out: ["Penta-2", "PCV-1"],
  });
});

test("starting a registration says whether the mother is new too", () => {
  for (const [question, parentIsNew] of [
    ["register_family", true],
    ["register_child", false],
  ] as const) {
    const a: Answers = {};
    useReply(asked(question), "Yes, start", card(), a);
    assert.deepEqual([a.child_is_new, a.parent_is_new], [true, parentIsNew]);
    assert.ok(useReply(asked(question), "hmm", card(), {}).problem);
  }
  const a: Answers = {};
  useReply(asked("child_key", ["None of these children"]), "None of these children", card(), a);
  assert.deepEqual([a.not_listed, a.child_key], [true, undefined]);
});

test("choosing another child asks about the name again", () => {
  const a: Answers = {};
  const children = asked("child_key", ["Rohit Kumar|0102", "Rohan Kumar|0102"]);
  useReply(children, "Rohit Kumar|0102", card(), a);
  useReply(asked("different_name_ok"), "No, choose again", card(), a);
  assert.equal(a.child_key, null);
  useReply(asked("different_name_ok"), "Yes, same child", card(), a);
  useReply(children, "Rohan Kumar|0102", card(), a);
  assert.equal(a.different_name_ok, false);
});

test("a typed name chooses a child only when exactly one child has it", () => {
  const none = "None of these, search by mobile";
  const found = asked("aadhaar_child", ["Rohan Kumar|0102", "Rohit Kumar|0102", none]);
  const a: Answers = {};
  assert.deepEqual(useReply(found, "rohan kumar", card(), a), {});
  assert.equal(a.child_key, "Rohan Kumar|0102");
  assert.ok(useReply(found, "below there is rohan", card(), a).problem);
  const twins = asked("aadhaar_child", ["Rohan Kumar|0102", "Rohan Kumar|0103", none]);
  assert.ok(useReply(twins, "Rohan Kumar", card(), {}).problem);
  const b: Answers = {};
  useReply(found, none, card(), b);
  assert.deepEqual([b.not_in_aadhaar, b.child_key], [true, undefined]);
});

test("a wrong reply is asked again, and an unclear one is not guessed", () => {
  assert.ok(useReply(asked("phone"), "12345", card(), {}).problem);
  assert.ok(useReply(asked("birth_date"), "last year", card(), {}).problem);
  assert.ok(useReply(asked("parent_birth_year"), "93", card(), {}).problem);
  const year = { parent_birth_year: "1998" };
  assert.ok(useReply(asked("parent_birth_date"), "05/04/1999", card(), year).problem);
  assert.deepEqual(useReply(asked("parent_birth_date"), "05/04/1998", card(), year), {});
  assert.ok(useReply(asked("child_name"), " ", card(), {}).problem);
  assert.ok(useReply(asked("leave_out"), "I will handle this child myself", card(), {}).giveUp);
});

test("the calendar's heading is read as a month", () => {
  assert.equal(readMonth(" DEC 2026 "), "2026-12");
  assert.equal(readMonth("March 2026"), "2026-03");
  assert.equal(readMonth("2026"), null);
});

test("a sentence is not mistaken for a button", () => {
  const stop = asked("", ["Continue", "Leave this card"]);
  assert.ok(isPlainReply(stop, "Continue"));
  assert.ok(!isPlainReply(stop, "can you add mr1 je and vitamin A"));
  assert.ok(!isPlainReply(asked("keep_saved", ["Yes, keep", "No"]), "yes but add mr1"));
  assert.ok(isPlainReply(asked("keep_saved", ["Yes, keep", "No"]), "yes"));
  assert.ok(isPlainReply(asked("village"), "DEMO TOLA 1")); // she was asked to write it
});

test("an order changes the doses of the card", () => {
  const [c, a] = [card(), { leave_out: ["MR-1", "JE-1"] } as Answers];
  applyOrder({ add: { "MR-1": "2026-12-30" }, leave_out: ["OPV-2"] }, c, a);
  assert.equal(c.doses["MR-1"], "2026-12-30");
  assert.deepEqual(a.leave_out, ["JE-1", "OPV-2"]);
});
