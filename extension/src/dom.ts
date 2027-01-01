// Finding, pressing and filling things on the U-WIN page, always by their visible name.
//
// The practice site uses ordinary buttons and boxes. The real site is built with Ionic ("ion-...")
// and Angular Material ("mat-..."), so both kinds are handled here.

import { isOnlyForAnm } from "./text.ts";

export const BUTTON = "button, ion-button, a";
export const GROUP = "fieldset, [role=radiogroup]"; // a question with a few answers to pick from

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Wait until something is on the page, because the real U-WIN is often slow. */
export async function waitUntil(isThere: () => unknown, seconds: number): Promise<boolean> {
  const end = Date.now() + seconds * 1000;
  while (!isThere()) {
    if (Date.now() > end) return false;
    await pause(100);
  }
  return true;
}

/** Wait until this part of the page has not changed for a second, at most 15 seconds. */
export async function untilStill(part: HTMLElement) {
  let changed = Date.now();
  const watcher = new MutationObserver(() => (changed = Date.now()));
  watcher.observe(part, { childList: true, subtree: true, characterData: true });
  await waitUntil(() => Date.now() - changed > 1000, 15);
  watcher.disconnect();
}

export function all(selector: string, inside: ParentNode = document): HTMLElement[] {
  return [...inside.querySelectorAll<HTMLElement>(selector)].filter((e) =>
    // The real site keeps the pages of a closed step, only hidden.
    e.checkVisibility({ visibilityProperty: true }),
  );
}

const clean = (text: string) => text.replace(/\s+/g, " ").replace(/ ?\*$/, "").trim();

/** The name a person would use for this button, box or tick box. */
export function nameOf(element: HTMLElement): string {
  const label = element.getAttribute("aria-label");
  if (label) return clean(label);
  if (element instanceof HTMLInputElement) {
    const words = element.closest("label")?.querySelector("span")?.innerText;
    return clean(words || element.placeholder);
  }
  return clean(element.innerText);
}

export function find(selector: string, name: string, inside: ParentNode = document) {
  return (
    all(selector, inside).find((element) => nameOf(element) === name) ??
    findByLabel(selector, name, inside)
  );
}

/**
 * On the real site the name is often a separate label above the box. The box must be in the same
 * small part of the form as its label, and be the only one there. Otherwise nothing is found,
 * because filling the wrong box is worse than stopping.
 */
function findByLabel(selector: string, name: string, inside: ParentNode) {
  const label = all("ion-label", inside).find((element) => clean(element.innerText) === name);
  const part = label?.closest("app-ion-custom-select, ion-col");
  const boxes = part ? all(selector, part) : [];
  return boxes.length === 1 ? boxes[0] : undefined;
}

function mustFind(selector: string, name: string, inside: ParentNode = document): HTMLElement {
  const element = find(selector, name, inside);
  if (!element) throw new Error(`I cannot find "${name}" on this page.`);
  return element;
}

/** Every click goes through here, so a button meant for the ANM is always refused. */
export async function press(element: HTMLElement) {
  const name = nameOf(element) || element.innerText;
  if (isOnlyForAnm(name)) throw new Error(`Only you can press "${name}".`);
  // A list on the real site opens only when the part inside it is clicked.
  (element.querySelector<HTMLElement>(".mat-mdc-select-trigger") ?? element).click();
  await pause(80);
}

export const pressButton = async (name: string, inside?: ParentNode) =>
  press(mustFind(BUTTON, name, inside));
export const pressTab = async (name: string) => press(mustFind("[role=tab]", name));

export async function type(box: HTMLInputElement, value: string) {
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true })); // tells the page it changed
  await pause(80);
}

export async function typeInto(name: string, value: string) {
  await type(mustFind("input", name) as HTMLInputElement, value);
}

/** The "Search By" list. On the real site it loses this name once something is chosen. */
export function searchByList() {
  const form = find("input", "Search Members")?.closest("form");
  const lists = form ? all("[role=combobox]", form) : [];
  return lists.length === 1 ? lists[0] : undefined;
}

export async function choose(name: string, option: string) {
  const list = name === "Search By" ? searchByList() : undefined;
  await press(list ?? mustFind("[role=combobox]", name));
  await waitUntil(() => find("[role=option]", option), 3);
  await press(mustFind("[role=option]", option));
}

/** What a drop-down list offers. It is opened, read and closed again. */
export async function readOptions(name: string): Promise<string[]> {
  const list = mustFind("[role=combobox]", name);
  await press(list);
  const options = all("[role=option]").map(nameOf);
  await press(list);
  return options;
}

/** The chosen answer of a Yes/No style question, or "" if nothing is chosen. */
export function chosenRadio(group: HTMLElement): string {
  const chosen = all("label", group).find(isTicked);
  return chosen ? clean(chosen.innerText) : "";
}

/** The tick box of a label. On the real site it is beside the label, not inside it. */
function boxOf(label: HTMLElement): HTMLInputElement | null {
  const beside = label instanceof HTMLLabelElement ? label.control : null;
  return label.querySelector("input") ?? (beside instanceof HTMLInputElement ? beside : null);
}

export const isTicked = (label: HTMLElement) => !!boxOf(label)?.checked;
export const isGrey = (label: HTMLElement) => !!boxOf(label)?.disabled;
