// The agent's hands: carries out one step on the U-WIN page.

import {
  all,
  choose,
  find,
  isTicked,
  press,
  pressButton,
  pressTab,
  type,
  typeInto,
} from "./dom.ts";
import { idNumberBox, memberKey, openSessionTab, tableRows } from "./look.ts";
import type { Screen, Step } from "./types.ts";
import { vaccineOf } from "./vaccines.ts";

export async function act(step: Step, screen: Screen, aadhaar: string) {
  const values = step.values;
  switch (step.action) {
    case "open_session":
      return press(all(".session-card")[0]);

    case "search": {
      const [by, number] = Object.entries(values)[0];
      await choose("Search By", by);
      // An empty number means Aadhaar, which only the extension knows.
      await typeInto("Search Members", number ?? aadhaar);
      return pressButton("Search");
    }

    case "clear_search":
      return pressButton("Cancel");

    case "add_to_session":
      return press(cellButton(values.person!, 5));

    case "retype_mobile":
      await typeInto("Please Re-enter Mobile Number", values["Mobile Number"]!);
      return pressButton("CONTINUE");

    case "open_registration":
      return pressButton("On-Site Registration");

    case "fill_form":
      for (const [name, value] of Object.entries(values)) {
        if (screen.form[name] === (value ?? "Filled")) continue;
        if (value !== null) await fill(name, value, screen);
        else await fillAadhaar(aadhaar);
      }
      return;

    case "open_person": {
      const row = screen.session_rows.find((person) => memberKey(person) === values.person);
      await openSessionTab(row?.status ?? "Scheduled");
      return press(cellButton(values.person!, 0));
    }

    case "continue":
      return pressButton("Continue ›");

    case "skip_otp":
      return pressButton("skip OTP");

    case "open_tab":
      return pressTab(values.tab === "previous" ? "Previous Vaccination" : "Current Vaccination");

    case "tag_to_session_site":
      return tickBox("Tag To Session Site");

    case "tick_doses":
      for (const [code, date] of Object.entries(values)) await tickDose(code, date);
      return;
  }
  throw new Error(`I do not know how to do "${step.action}".`);
}

/** The button in one cell of one person's row. Two people can share a name, so the ID counts. */
function cellButton(person: string, column: number): HTMLElement {
  const index = tableRows().findIndex((row) => memberKey(row) === person);
  const row = all("tbody tr")[index];
  if (!row) throw new Error("I cannot find this person in the table.");
  return all("button", all("td", row)[column])[0];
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
  const group = find("fieldset", name);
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
