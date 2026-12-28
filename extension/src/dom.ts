// Finding, pressing and filling things on the U-WIN page, always by their visible name.

import { isOnlyForAnm } from "./text.ts";

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function all(selector: string, inside: ParentNode = document): HTMLElement[] {
  return [...inside.querySelectorAll<HTMLElement>(selector)].filter((e) => e.checkVisibility());
}

const clean = (text: string) => text.replace(/\s+/g, " ").replace(/ ?\*$/, "").trim();

/** The name a person would use for this button, box or tick box. */
export function nameOf(element: HTMLElement): string {
  const label = element.getAttribute("aria-label");
  if (label) return clean(label);
  if (element instanceof HTMLInputElement) {
    return clean(element.closest("label")?.querySelector("span")?.innerText ?? "");
  }
  return clean(element.innerText);
}

export function find(selector: string, name: string, inside: ParentNode = document) {
  return all(selector, inside).find((element) => nameOf(element) === name);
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
  element.click();
  await pause(80);
}

export const pressButton = async (name: string) => press(mustFind("button", name));
export const pressTab = async (name: string) => press(mustFind("[role=tab]", name));

export async function type(box: HTMLInputElement, value: string) {
  box.value = value;
  box.dispatchEvent(new Event("input", { bubbles: true })); // tells the page it changed
  await pause(80);
}

export async function typeInto(name: string, value: string) {
  await type(mustFind("input", name) as HTMLInputElement, value);
}

export async function choose(name: string, option: string) {
  await press(mustFind("[role=combobox]", name));
  await press(mustFind("[role=option]", option));
}

/** The chosen answer of a Yes/No style question, or "" if nothing is chosen. */
export function chosenRadio(group: HTMLElement): string {
  const chosen = all("label", group).find((label) => label.querySelector("input")?.checked);
  return chosen ? clean(chosen.innerText) : "";
}

export const isTicked = (label: HTMLElement) => !!label.querySelector("input")?.checked;
export const isGrey = (label: HTMLElement) => !!label.querySelector("input")?.disabled;
