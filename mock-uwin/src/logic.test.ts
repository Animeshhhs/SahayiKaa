import assert from "node:assert/strict";
import { test } from "node:test";
import { startData } from "./data.ts";
import { readDate, showAge, showBirthDate, showDate } from "./dates.ts";
import {
  ALL_VACCINES,
  currentVaccines,
  doseRows,
  isFinished,
  previousVaccines,
} from "./vaccines.ts";

const TODAY = "2026-12-30";
const BIRTH = "2025-08-04";
const find = (code: string) => ALL_VACCINES.find((v) => v.doses.some((d) => d.code === code))!;
const states = (code: string, given: Record<string, string>, birth = BIRTH) =>
  doseRows(find(code), given, birth, TODAY).map((row) => `${row.code} ${row.state}`);

test("dates look the same as in U-WIN", () => {
  assert.equal(showAge(BIRTH, TODAY), "1y 4m 26d");
  assert.equal(showBirthDate(BIRTH), "4-AUG-2025");
  assert.equal(showDate("2026-07-03"), "03/07/2026");
});

test("impossible dates are refused", () => {
  assert.equal(readDate("03/07/2026"), "2026-07-03");
  for (const bad of ["31/02/2026", "3/7/2026", "2026-07-03", ""]) assert.equal(readDate(bad), null);
});

test("only the next dose is eligible", () => {
  assert.deepEqual(states("MR-1", {}), ["MR-1 eligible", "MR-2 upcoming"]);
  assert.deepEqual(states("Vit A-1", {}), ["Vit A-1 eligible", "Vit A-2 upcoming"]);
  assert.deepEqual(states("RVV-1", { "RVV-1": "2025-09-26", "RVV-2": "2025-11-07" }), [
    "RVV-1 done",
    "RVV-2 done",
    "RVV-3 eligible",
  ]);
});

test("a dose given recently keeps the next one upcoming", () => {
  assert.deepEqual(states("MR-1", { "MR-1": "2026-07-03" }), ["MR-1 done", "MR-2 upcoming"]);
});

test("a dose that is years away is not listed", () => {
  assert.deepEqual(states("DPT Booster-1", {}), ["DPT Booster-1 eligible"]);
});

test("a 5-month-old sees the same lists as in the tutorial", () => {
  const birth = "2026-02-01";
  const day = "2026-07-23";
  const names = (list: { name: string }[]) => list.map((v) => v.name);
  const current = names(currentVaccines(birth, day));
  assert.equal(current[0], "Bacillus Calmette Guerin (BCG)");
  assert.equal(current.at(-1), "Pentavalent");
  assert.equal(current.length, 6);
  assert.equal(names(previousVaccines(birth, day)).length, 8);

  const rows = (code: string, given: Record<string, string>) =>
    doseRows(find(code), given, birth, day).map((row) => `${row.code} ${row.state}`);
  assert.deepEqual(rows("OPV-1", { "OPV-1": "", "OPV-2": "" }), [
    "OPV-1 done",
    "OPV-2 done",
    "OPV-3 eligible",
  ]);
  assert.deepEqual(rows("PCV-1", {}), ["PCV-1 eligible", "PCV-2 upcoming"]);
  assert.deepEqual(rows("Penta-1", { "Penta-1": "2026-03-15" }), [
    "Penta-1 done",
    "Penta-2 eligible",
    "Penta-3 upcoming",
  ]);
});

test("birth vaccines are offered to newborns only", () => {
  const names = (birth: string) => currentVaccines(birth, TODAY).map((v) => v.name);
  assert.ok(names("2026-12-24").includes("Bacillus Calmette Guerin (BCG)"));
  assert.equal(names(BIRTH)[0], "Oral Polio Vaccine (OPV)");
});

test("a vaccine is finished when every dose is recorded, even without a date", () => {
  const mr = find("MR-1");
  assert.equal(isFinished(mr, { "MR-1": "2026-07-03" }), false);
  assert.equal(isFinished(mr, { "MR-1": "2026-07-03", "MR-2": "" }), true);
});

test("every practice patient is clearly made up", () => {
  const { members } = startData();
  assert.equal(new Set(members.map((m) => m.refId)).size, members.length);
  const codes = ALL_VACCINES.flatMap((v) => v.doses.map((d) => d.code));
  for (const m of members) {
    assert.match(m.mobile, /^5\d{9}$/);
    assert.match(m.idNumber, /^1\d{11}$/);
    for (const [code, date] of Object.entries(m.given)) {
      assert.ok(codes.includes(code), code);
      assert.ok(date >= m.birth, `${m.name} ${code}`);
    }
  }
});
