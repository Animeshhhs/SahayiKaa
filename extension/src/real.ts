// The child's open record on the real U-WIN: reading it, and ticking doses.
//
// The rules are the same as on the practice site. Only the parts of the page are different.
// They are described in docs/real-uwin.md. When a part is missing, she stops instead of guessing.

import { all, find, isGrey, isTicked, pause, press, waitUntil } from "./dom.ts";
import { readDate, readMonth } from "./text.ts";
import type { Doses, Screen } from "./types.ts";
import { VACCINES, vaccineOf } from "./vaccines.ts";

// Each vaccine, and each dose under Previous, is a tick box. A dose under Current is a round button.
const TICK = "mat-checkbox label";
const ROUND = "mat-radio-button label";

/** Dates she chose herself: the text U-WIN then showed in the box, and the date it means. */
const chosen = new Map<string, { shown: string; date: string }>();

const textOf = (element?: Element | null) =>
  (element?.textContent ?? "").replace(/\s+/g, " ").trim();

const labelled = (selector: string, text: string, panel: HTMLElement) =>
  all(selector, panel).find((label) => textOf(label) === text);

export const vaccineLabels = (panel: HTMLElement) =>
  all(TICK, panel).filter((label) => textOf(label) in VACCINES);

/** Small labels and the value written right after each one, in the order of the page. */
function pairs(panel: HTMLElement): [string, string][] {
  return all("ion-label, ion-text", panel)
    .filter((label) => !label.children.length && label.nextElementSibling)
    .map((label) => [textOf(label).toLowerCase(), textOf(label.nextElementSibling)]);
}

export function personName(panel: HTMLElement): string {
  // The vaccines page has the name as its heading, without a label.
  const heading = all("ion-accordion h1 ion-text", panel)[0];
  if (heading) return textOf(heading);
  const names = pairs(panel).filter(([label]) => label === "name");
  return names.length === 1 ? names[0][1] : "";
}

/** Doses and dates on a review page or the success page. */
export function reviewedDoses(panel: HTMLElement): Doses {
  const doses: Doses = {};
  let code = "";
  for (const [label, value] of pairs(panel)) {
    if (label === "dose" || label === "vaccine dose") code = value;
    if (label === "date of vaccination") doses[code] = readDate(value);
  }
  return doses;
}

export async function openTab(name: string, panel: HTMLElement) {
  const tab = find("[role=tab]", name, panel);
  if (!tab) throw new Error(`I cannot find "${name}" on this page.`);
  if (!isOpen(tab)) await press(tab);
  const loading = () => panel.innerText.includes("Loading please wait");
  const ready = () => isOpen(tab) && !loading() && vaccineLabels(panel).length > 0;
  if (!(await waitUntil(ready, 20))) throw new Error("I cannot read the vaccines on this page.");
  await pause(600); // the other tab is still sliding away
}

const isOpen = (tab: HTMLElement) => tab.getAttribute("aria-selected") === "true";

const onPrevious = (panel: HTMLElement) =>
  isOpen(find("[role=tab]", "Previous Vaccination", panel) ?? panel);

// ---------- Reading ----------

/** Open every vaccine under both tabs, note what is there, and close it again. */
export async function readSavedDoses(panel: HTMLElement) {
  const found: Pick<Screen, "saved" | "greyed_out" | "closed" | "dose_states"> = {
    saved: {},
    greyed_out: [],
    closed: [],
    dose_states: {},
  };

  await openTab("Previous Vaccination", panel);
  for (const name of vaccineLabels(panel).map(textOf)) {
    const codes = VACCINES[name];
    if (isGrey(labelled(TICK, name, panel)!)) {
      // A grey vaccine is finished: all of its doses were given. Its dates cannot be seen.
      found.greyed_out.push(...codes);
      for (const code of codes) found.saved[code] = null;
      continue;
    }
    if (codes.length < 2) continue; // it can be ticked, so it is not saved yet
    await insideVaccine(name, panel, () => {
      for (const row of all("ion-item.completed", panel)) {
        const code = textOf(row.querySelector("ion-label"));
        if (!codes.includes(code)) continue;
        const date = readDate(textOf(row.querySelector("ion-text")));
        if (!date) throw new Error(`I cannot read the saved date of ${code}.`);
        found.saved[code] = date;
      }
      // A grey dose inside an open vaccine has no date, so it was not given. It is only closed.
      found.closed.push(
        ...codes.filter((code) => {
          const dose = labelled(TICK, code, panel);
          return dose && isGrey(dose);
        }),
      );
    });
  }

  await openTab("Current Vaccination", panel);
  for (const name of vaccineLabels(panel).map(textOf)) {
    if (!VACCINES[name].length || isGrey(labelled(TICK, name, panel)!)) continue;
    await insideVaccine(name, panel, () => {
      for (const row of all("ion-item", panel)) {
        const code = textOf(row.querySelector(ROUND));
        const state = textOf(row.querySelector("ion-text")).toLowerCase();
        if (VACCINES[name].includes(code)) found.dose_states[code] = state;
      }
    });
  }
  return found;
}

/** Open one vaccine, look inside, and leave it as it was. */
async function insideVaccine(name: string, panel: HTMLElement, read: () => void) {
  const wasOpen = isTicked(labelled(TICK, name, panel)!);
  if (!wasOpen) await press(labelled(TICK, name, panel)!);
  const shown = () =>
    all(`ion-item.completed ion-label, ${TICK}, ${ROUND}`, panel).some((label) =>
      VACCINES[name].includes(textOf(label)),
    );
  const canSee = await waitUntil(shown, 8);
  // A birth vaccine under Current was never opened while we watched. Then it is just not used.
  if (!canSee && VACCINES[name].length > 1) throw new Error(`I cannot see the doses of ${name}.`);
  if (canSee) read();
  if (wasOpen) return;
  await press(labelled(TICK, name, panel)!);
  if (!(await waitUntil(() => !shown(), 5))) throw new Error(`I could not close ${name} again.`);
}

export function readTickedDoses(screen: Screen, panel: HTMLElement, sessionDate: string | null) {
  screen.tab = onPrevious(panel) ? "previous" : "current";
  if (screen.tab === "current") {
    for (const label of all(ROUND, panel).filter(isTicked)) {
      screen.ticked[textOf(label)] = sessionDate;
    }
    const village = find("[role=combobox]", "LGD Village", panel);
    const tag = labelled(TICK, "Tag To Session Site", panel);
    screen.asks_village =
      !!village?.classList.contains("mat-mdc-select-empty") && !(tag && isTicked(tag));
    return;
  }
  for (const label of all(TICK, panel).filter(isTicked)) {
    const name = textOf(label);
    const codes = VACCINES[name];
    // A vaccine with one dose has no dose inside it, so its own tick is the dose.
    const code = codes?.length === 1 ? codes[0] : name;
    if (codes && codes.length !== 1) continue;
    screen.ticked[code] = dateIn(code, dateBox(label, panel));
  }
}

/** The date box that opened under this tick box: after it, and before the next tick box. */
function dateBox(label: HTMLElement, panel: HTMLElement): HTMLInputElement | undefined {
  const after = (first: Node, second: Node) =>
    !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
  const labels = all(TICK, panel);
  const next = labels[labels.indexOf(label) + 1];
  const boxes = all("input.mat-datepicker-input", panel) as HTMLInputElement[];
  return boxes.find((box) => after(label, box) && (!next || after(box, next)));
}

function dateIn(code: string, box?: HTMLInputElement): string | null {
  if (!box?.value) return null;
  const mine = chosen.get(code);
  return mine?.shown === box.value ? mine.date : readDate(box.value);
}

// ---------- Ticking ----------

/**
 * Tick one dose. Anything that is already right is left alone, because a second click unticks.
 * U-WIN may draw the list again after each click, so every part is looked up again each time.
 */
export async function tickDose(code: string, date: string | null, panel: HTMLElement) {
  const name = vaccineOf(code);
  const previous = onPrevious(panel);
  const vaccine = () => labelled(TICK, name, panel);
  const dose = () => labelled(previous ? TICK : ROUND, code, panel);
  // Under Previous, a vaccine with one dose has no dose inside it.
  const hasDose = !previous || VACCINES[name].length > 1;

  await tick(vaccine, code);
  if (hasDose) await tick(dose, code);
  if (!previous || !date) return;

  const box = () => {
    const label = hasDose ? dose() : vaccine();
    return label && dateBox(label, panel);
  };
  if (!(await waitUntil(box, 5))) {
    throw new Error(`I ticked ${code}, but I cannot find the box for its date.`);
  }
  if (dateIn(code, box()) !== date) await chooseDate(code, date, box);
}

async function tick(find: () => HTMLElement | undefined, code: string) {
  // A dose may open a moment after the one before it is ticked.
  await waitUntil(() => find() && !isGrey(find()!), 5);
  const label = find();
  if (!label) throw new Error(`I cannot find ${code} on this page.`);
  if (isTicked(label)) return;
  if (isGrey(label)) throw new Error(`U-WIN has greyed out ${code}, so I cannot tick it.`);
  await press(label);
  const ticked = () => !!find() && isTicked(find()!);
  await pause(200); // it may be drawn again, and then show the truth
  if (!(await waitUntil(ticked, 3))) throw new Error(`I could not tick ${code}.`);
}

/**
 * Choose the date in the calendar. It is not typed, because we do not know if U-WIN would read
 * 05/03 as 5 March or as 3 May. In the calendar there is only one meaning.
 */
async function chooseDate(code: string, date: string, findBox: () => HTMLInputElement | undefined) {
  const field = findBox()?.closest<HTMLElement>("mat-form-field");
  const opener = field ? all("mat-datepicker-toggle button", field)[0] : undefined;
  if (!opener) throw new Error(`I cannot open the calendar for ${code}.`);
  await press(opener);

  const month = () => readMonth(textOf(all(".mat-calendar-period-button")[0]));
  if (!(await waitUntil(month, 5))) throw new Error("I cannot read the calendar.");
  const wanted = date.slice(0, 7);
  while (month() !== wanted) {
    const now = month();
    if (!now) throw new Error("I cannot read the calendar.");
    const arrow = all(
      now > wanted ? ".mat-calendar-previous-button" : ".mat-calendar-next-button",
    )[0];
    if (!arrow || isOff(arrow)) return notAllowed(code, date);
    await press(arrow);
    if (!(await waitUntil(() => month() !== now, 3))) throw new Error("The calendar is stuck.");
  }

  const day = Number(date.slice(8));
  const cell = all(".mat-calendar-body-cell").find((cell) => textOf(cell) === String(day));
  if (!cell || isOff(cell)) return notAllowed(code, date);
  await press(cell);
  await waitUntil(() => !all("mat-calendar").length && findBox()?.value, 5);

  const shown = findBox()?.value ?? "";
  const numbers = (shown.match(/\d+/g) ?? []).map(Number);
  if (!numbers.includes(day) || !numbers.includes(Number(date.slice(0, 4)))) {
    throw new Error(
      `I chose the date of ${code}, but U-WIN shows something else. Please check it.`,
    );
  }
  chosen.set(code, { shown, date });
}

const isOff = (button: HTMLElement) =>
  button.matches(":disabled, .mat-calendar-body-disabled, [aria-disabled=true]");

/** Close the calendar by clicking beside it, and explain. */
async function notAllowed(code: string, date: string): Promise<never> {
  const beside = all(".mat-overlay-transparent-backdrop").at(-1);
  if (beside) await press(beside);
  const shown = date.split("-").reverse().join("/");
  throw new Error(`U-WIN does not allow the date ${shown} for ${code}. Please check the card.`);
}
