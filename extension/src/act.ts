// The agent's hands: carries out one step on the U-WIN page.

import {
  all,
  BUTTON,
  choose,
  find,
  GROUP,
  isTicked,
  press,
  pressButton,
  pressTab,
  type,
  typeInto,
  waitUntil,
} from "./dom.ts";
import {
  columnOf,
  findPage,
  idNumberBox,
  isPractice,
  memberKey,
  openPanel,
  openSessionTab,
  otpStatement,
  tabNames,
  tableRows,
} from "./look.ts";
import * as real from "./real.ts";
import { readDate } from "./text.ts";
import type { Screen, Step } from "./types.ts";
import { vaccineOf } from "./vaccines.ts";

// People she has tried to add on the real site. She never tries the same person twice.
const added = new Set<string>();

export async function act(step: Step, screen: Screen, aadhaar: string) {
  const values = step.values;
  switch (step.action) {
    case "open_session":
      return press(all(".session-card")[0]);

    case "search": {
      const [by, number] = Object.entries(values)[0];
      if (!isPractice()) return searchLive(by, number ?? aadhaar);
      await choose("Search By", by);
      // An empty number means Aadhaar, which only the extension knows.
      await typeInto("Search Members", number ?? aadhaar);
      return pressButton("Search");
    }

    case "clear_search":
      return pressButton("Cancel");

    case "add_to_session":
      if (!isPractice()) return addLive(values.person!);
      return press(cellButton(values.person!, 5));

    case "retype_mobile":
      await typeInto("Please Re-enter Mobile Number", values["Mobile Number"]!);
      await pressButton("CONTINUE");
      if (!isPractice()) await closeSearch();
      return;

    case "open_registration":
      return pressButton("On-Site Registration");

    case "fill_form":
      for (const [name, value] of Object.entries(values)) {
        if (screen.form[name] === (value ?? "Filled")) continue;
        if (!isPractice()) await waitUntil(() => isThere(name), 5); // boxes appear one by one
        if (value !== null) await fill(name, value, screen);
        else await fillAadhaar(aadhaar);
      }
      return;

    case "open_person": {
      const row = screen.session_rows.find((person) => memberKey(person) === values.person);
      if (!isPractice()) return openLive(values.person!, row?.status ?? "Scheduled");
      await openSessionTab(row?.status ?? "Scheduled");
      return press(cellButton(values.person!, 0));
    }

    case "continue":
      if (!isPractice())
        return moveOn("Continue", () => !["unknown", screen.page].includes(findPage()));
      return pressButton("Continue ›");

    case "skip_otp":
      if (!isPractice())
        return moveOn("skip OTP", () => openPanel()?.innerText.includes("I hereby confirm"));
      return pressButton("skip OTP");

    case "tick_otp_box": {
      const box = () => otpStatement(openPanel()!);
      if (box() && !isTicked(box()!)) await press(box()!);
      if (await waitUntil(() => box() && isTicked(box()!), 8)) return;
      throw new Error('I could not tick "did not receive the OTP". Please tick it yourself.');
    }

    case "open_tab": {
      const tab = values.tab === "previous" ? "Previous Vaccination" : "Current Vaccination";
      return isPractice() ? pressTab(tab) : real.openTab(tab, openPanel()!);
    }

    case "tag_to_session_site":
      return tickBox("Tag To Session Site");

    case "tick_all_eligible": {
      const label = (name: string) =>
        all("label", openPanel()!).find((element) => element.innerText.trim() === name);
      const box = label("Select all doses for which eligible");
      if (box && !isTicked(box)) await press(box);
      const isDone = (code: string) => label(code) && isTicked(label(code)!);
      await waitUntil(() => Object.keys(values).every(isDone), 5);
      return tickDoses(values); // any dose that is still not ticked
    }

    case "tick_doses":
      return tickDoses(values);
  }
  throw new Error(`I do not know how to do "${step.action}".`);
}

async function tickDoses(values: Step["values"]) {
  for (const [code, date] of Object.entries(values)) {
    if (isPractice()) await tickDose(code, date);
    else await real.tickDose(code, readDate(date ?? ""), openPanel()!);
  }
}

// ---------- The real U-WIN: the same steps, but it is slower and each one is checked ----------

async function searchLive(by: string, number: string) {
  // Close the last search first, so its people are never mistaken for the new result.
  if (findPage() === "search_results") {
    await pressButton("Cancel");
    const closed = await waitUntil(() => findPage() === "session", 10);
    if (!closed) throw new Error("The last search did not close. Please press Cancel yourself.");
  }
  await choose("Search By", by);
  await typeInto("Search Members", number);
  await pressButton("Search");
  if (!(await waitUntil(() => findPage() === "search_results", 30))) {
    throw new Error(
      `I pressed Search (${by}), but I cannot see a result list. If you can see one, please tell ` +
        `the developer that I see these tabs: ${tabNames().join(", ") || "none"}. ` +
        "If U-WIN found nobody, search by mobile number yourself, then press Continue.",
    );
  }
}

async function addLive(person: string) {
  if (added.has(person)) {
    throw new Error(
      "I have already tried to add this child once, so I will not do it again. " +
        "Please check the session, and add the child yourself if needed.",
    );
  }
  const button = cellButton(person, columnOf("Action"));
  added.add(person);
  await press(button);
  if (!(await waitUntil(() => findPage() === "confirm_mobile", 10))) {
    throw new Error("U-WIN did not ask for the mobile number. Please check the page.");
  }
}

/** After adding someone, go back to the session, so the list there shows if it worked. */
async function closeSearch() {
  if (!(await waitUntil(() => findPage() !== "confirm_mobile", 10))) {
    throw new Error("U-WIN did not accept the mobile number. Please check the message there.");
  }
  if (await waitUntil(() => findPage() === "session", 3)) return;
  if (findPage() === "search_results") await pressButton("Cancel");
}

/** Open the child's record. On the real site the name itself is pressed. */
async function openLive(person: string, tab: string) {
  await openSessionTab(tab);
  const row = () => tableRows().findIndex((row) => memberKey(row) === person);
  if (!(await waitUntil(() => row() >= 0, 10))) {
    throw new Error("I cannot find this child in the session's list.");
  }
  await press(all("td", all("tbody tr")[row()])[columnOf("Name")]);
  if (!(await waitUntil(openPanel, 20))) {
    throw new Error("The child's record did not open. Please open it yourself.");
  }
}

/** Press a button in the open record, and wait for what it brings. U-WIN is often slow. */
async function moveOn(button: string, hasMoved: () => unknown) {
  await waitUntil(() => find(BUTTON, button, openPanel()), 8);
  await pressButton(button, openPanel());
  if (!(await waitUntil(hasMoved, 20))) {
    throw new Error(`I pressed "${button}", but nothing changed. Please check the page.`);
  }
}

const isThere = (name: string) =>
  find("input", name) || find("[role=combobox]", name) || find(GROUP, name);

/** The button in one cell of one person's row. Two people can share a name, so the ID counts. */
function cellButton(person: string, column: number): HTMLElement {
  const index = tableRows().findIndex((row) => memberKey(row) === person);
  const row = all("tbody tr")[index];
  if (!row) throw new Error("I cannot find this person in the table.");
  const cell = all("td", row)[column];
  const buttons = cell ? all(BUTTON, cell) : [];
  const button = buttons.length ? buttons[0] : onlyPicture(cell);
  if (!button || buttons.length > 1)
    throw new Error("I cannot find the button in this person's row.");
  return button;
}

/** On the real site it may be just a small picture. With two of them, she must not guess. */
function onlyPicture(cell: HTMLElement | undefined): HTMLElement | undefined {
  let part = cell;
  while (part && part.children.length === 1 && part.children[0] instanceof HTMLElement) {
    part = part.children[0];
  }
  if (!part || part === cell) return undefined;
  const drawing = part.firstElementChild instanceof SVGElement;
  return part.childElementCount === (drawing ? 1 : 0) ? part : undefined;
}

/** The mother's Aadhaar number, straight from the card into U-WIN. */
async function fillAadhaar(aadhaar: string) {
  const box = idNumberBox();
  if (!box || !aadhaar) throw new Error("I cannot fill the photo ID number. Please type it.");
  await type(box, aadhaar);
}

async function fill(name: string, value: string, screen: Screen) {
  if (name === "Select Primary Guardian") {
    const index = screen.members.findIndex((member) => memberKey(member) === value);
    const label = all(".member label")[index];
    if (!label) throw new Error("I cannot find this guardian in the list.");
    return press(label);
  }
  const group = find(GROUP, name);
  if (group) {
    const option = all("label", group).find((label) => label.innerText.trim() === value);
    if (!option) throw new Error(`I cannot find "${value}" under "${name}".`);
    return press(option);
  }
  if (find("[role=combobox]", name)) return choose(name, value);
  return typeInto(name, value);
}

/** Tick a box only if it is not ticked yet, because a second click would untick it. */
async function tickBox(name: string, inside = "aside") {
  const label = all(`${inside} label`).find((element) => element.innerText.trim() === name);
  if (!label) throw new Error(`I cannot find "${name}" on this page.`);
  if (!isTicked(label)) await press(label);
}

async function tickDose(code: string, date: string | null) {
  await tickBox(vaccineOf(code), ".doses > div >"); // open the vaccine first
  // The three birth vaccines have no dose to tick, only a date.
  if (
    !["BCG", "OPV-0", "Hep B-0"].includes(code) ||
    find("[role=tab][aria-selected=true]", "Current Vaccination")
  ) {
    await tickBox(code, ".dose");
  }
  if (date && find("input", `${code} date`)) await typeInto(`${code} date`, date);
}
