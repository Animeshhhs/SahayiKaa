// The agent's eyes: describes the U-WIN page as a Screen.
//
// It never reads the photo ID number, the OTP boxes or a password.

import {
  all,
  chosenRadio,
  find,
  GROUP,
  isGrey,
  isTicked,
  nameOf,
  pause,
  press,
  pressTab,
  searchByList,
  untilStill,
  waitUntil,
} from "./dom.ts";
import * as real from "./real.ts";
import { readBirthDate, readDate, readSessionDate, todayIso } from "./text.ts";
import type { Doses, Row, Screen } from "./types.ts";
import { VACCINES } from "./vaccines.ts";

// The only registration boxes it may read.
const FORM_BOXES = [
  "Mobile Number",
  "Confirm Mobile Number",
  "Year of Birth",
  "Date of Birth",
  "Full Name",
];
const FORM_LISTS = ["Type of Category", "Relationship of child to Guardian", "Photo ID Type"];

/** The side panels of the real site. Each one is its own part of the page. */
export const LIVE_PANELS: Record<string, string> = {
  "app-add-recipient-identification": "verify_id",
  "app-add-recipient-personal-details": "verify_details",
  "app-add-recipient-verified-success": "verified",
  "app-select-multi-vaccination-uip": "vaccination",
  "app-vaccinate-member": "review_current",
  "app-vaccinated-rejected-status": "vaccinated",
};
export const openPanel = () =>
  all(["aside", ...Object.keys(LIVE_PANELS)].join()).find(
    (panel) => !panel.closest(".mat-horizontal-stepper-content-inactive"),
  );

export const isPractice = () =>
  location.hostname === "localhost" && document.body.innerText.includes("PRACTICE SITE");

/** The only pages she reads on the real site. The same list is in backend/app/playbook.py. */
const LIVE_PAGES = [
  "session",
  "search_results",
  "confirm_mobile",
  ...Object.values(LIVE_PANELS),
  "review_previous",
];

type SavedDoses = Pick<Screen, "saved" | "greyed_out" | "closed" | "dose_states">;
const NOTHING_SAVED: SavedDoses = { saved: {}, greyed_out: [], closed: [], dose_states: {} };

// Things seen earlier that are hidden on later pages.
let sessionDate: string | null = null;
let sessionRows: Row[] = [];
let sessionCounts = "";
let doses: SavedDoses | null = null;
let sawReview = false; // older doses may have been saved since `doses` was read

/** The real site shows a new page empty at first. Wait, so an empty page is never judged. */
async function untilShown() {
  await waitUntil(() => findPage() !== "unknown", 5);
  const panel = openPanel();
  const hasContent = (page: string) => {
    if (!panel || page === "verify_id") return true;
    if (page.startsWith("review")) return Object.keys(real.reviewedDoses(panel)).length;
    return real.personName(panel);
  };
  await waitUntil(() => hasContent(findPage()), 8);
  // A review page may still show the last review for a moment. The vaccines are drawn again too,
  // before the saved doses are first read, and after older ones were saved.
  const isResult = /^(review|vaccinated)/.test(findPage());
  const mustRead = findPage() === "vaccination" && (!doses || sawReview);
  if (panel && (isResult || mustRead)) await untilStill(panel);
}

/** Forget everything. Called when a new card is started. */
export function forget() {
  sessionRows = [];
  sessionCounts = "";
  doses = null;
  sawReview = false;
}

export async function look(): Promise<Screen> {
  if (!isPractice()) await untilShown();
  const screen: Screen = {
    page: findPage(),
    site: isPractice() ? "practice" : "live",
    session_date: null,
    loading: document.body.innerText.includes("Loading please wait"),
    error: all(".toast.bad")[0]?.innerText ?? "",
    tries: 0,
    slots_left: 1,
    session_rows: [],
    searched_for: "",
    results: [],
    form: {},
    members: [],
    person_name: "",
    person_birth_date: null,
    tab: "current",
    asks_village: false,
    ...NOTHING_SAVED,
    ticked: {},
    review: {},
  };
  const panel = openPanel()!; // used only on pages that have one
  if (screen.page !== "vaccination" && !screen.page.startsWith("review")) doses = null;

  // On other pages of the real site, only the page's name is noted. The ANM fills those.
  const canRead = isPractice() || LIVE_PAGES.includes(screen.page);
  switch (canRead ? screen.page : "") {
    case "dashboard":
      sessionDate = dateOnPage();
      break;

    case "session":
      // Read again every time, so she never uses the date of another session.
      sessionDate = dateOnPage();
      await readSessionTabs();
      screen.slots_left = Number(
        /SLOTS AVAILABLE #\s*(\d+)/i.exec(document.body.innerText)?.[1] ?? 0,
      );
      break;

    case "search_results":
      sessionDate = dateOnPage();
      screen.results = await loadedRows(tabNames()[0]);
      if (screen.results.some((row) => !row.type)) {
        throw new Error("I cannot see who is a child in this table, so I have stopped.");
      }
      screen.searched_for = searchedFor();
      break;

    case "confirm_mobile":
      screen.results = tableRows(); // still there behind the question
      break;

    case "registration":
      await readRegistration(screen);
      break;

    case "verify_details":
      screen.person_name = isPractice() ? detail("Name", panel) : real.personName(panel);
      readVerification(screen, panel);
      break;

    case "verified":
    case "vaccinated":
      screen.person_name = isPractice() ? detail("NAME", panel) : real.personName(panel);
      screen.review = isPractice() ? reviewedDoses(panel) : real.reviewedDoses(panel);
      break;

    case "vaccination":
      if (screen.loading) break; // she waits, and looks again
      screen.person_name = isPractice()
        ? (all("h3", panel)[0]?.innerText.trim() ?? "")
        : real.personName(panel);
      screen.person_birth_date = readBirthDate(panel.innerText);
      // Saving clears every tick, but Back keeps them. So no ticks means: read again.
      if (sawReview && !vaccineLabels(panel).some(isTicked)) doses = null;
      sawReview = false;
      doses ??= isPractice() ? await readSavedDoses(panel) : await real.readSavedDoses(panel);
      if (isPractice()) readTickedDoses(screen, panel);
      else real.readTickedDoses(screen, panel, sessionDate);
      break;

    case "review_previous":
    case "review_current":
      sawReview = true;
      screen.review = isPractice() ? reviewedDoses(panel) : real.reviewedDoses(panel);
      break;
  }

  screen.session_date = sessionDate;
  screen.session_rows = sessionRows;
  if (doses) Object.assign(screen, doses);
  return screen;
}

export function findPage(): string {
  const panel = openPanel();
  const livePage = panel && LIVE_PANELS[panel.localName];
  if (livePage) {
    const older = /review previous/i.test(panel.innerText);
    return livePage === "review_current" && older ? "review_previous" : livePage;
  }
  // Something else is open over the session. It must not be mistaken for the session itself.
  if (!panel && all("mat-dialog-container").length) return "unknown";
  if (panel) {
    const text = panel.innerText;
    const title = nameOf(panel);
    if (text.includes("Member Verified Successfully")) return "verified";
    if (text.includes("Member Vaccinated Successfully")) return "vaccinated";
    if (text.includes("Review Previous Vaccination Details")) return "review_previous";
    if (text.includes("Review VACCINATION DETAILS")) return "review_current";
    if (title === "Member Verification") return "verify_id";
    if (title === "Member Details") return "verify_details";
    if (title === "Member Vaccination" && find("[role=tab]", "Current Vaccination", panel)) {
      return "vaccination";
    }
    return "unknown";
  }
  if (hasDialog("Confirm Mobile Number")) return "confirm_mobile";
  if (hasDialog("Beneficiary Registered Successfully")) return "registered";
  const heading = headings();
  if (heading.includes("On-Site Registration")) return "registration";
  if (heading.includes("Children And Pregnant Women")) {
    return tabNames().some((name) => name.startsWith("Allocate")) ? "search_results" : "session";
  }
  return all(".session-card").length ? "dashboard" : "unknown";
}

const headings = () =>
  all("h1")
    .map((heading) => heading.innerText)
    .join("\n");

const hasDialog = (title: string) =>
  !!find("[role=dialog]", title) || !!find(".alert-title", title);

/**
 * The open session's own date, from its heading: "(30 Dec 2026)" on the real site. Only this date
 * decides which doses belong to the session. The computer's date is used only when U-WIN itself
 * writes "Today" instead of a date, as the practice site does.
 */
export function dateOnPage(): string | null {
  const written = readSessionDate(headings());
  if (written) return written;
  const isToday = headings().includes("(Today)") || detail("DATE").startsWith("Today");
  return isToday ? todayIso() : null;
}

/** The value under a small label, for example NAME. */
function detail(label: string, inside: ParentNode = document): string {
  const box = all(".detail", inside).find((e) => e.querySelector("small")?.innerText === label);
  return box?.querySelector("b")?.innerText.trim() ?? "";
}

// ---------- Session and search ----------

const SESSION_TABS = ["Scheduled", "Verified", "Vaccinated", "Rejected", "Allocate"];
const TABS = "[role=tab], .mdc-tab"; // the second is the real site's

/**
 * "Scheduled 2", also when the page's code has it as "2 Scheduled". The tab is known by its word,
 * because the real site may put the count first or give the tab another label.
 */
function tabName(tab: HTMLElement): string {
  const text = tab.innerText;
  const name = SESSION_TABS.find((word) => text.toLowerCase().includes(word.toLowerCase()));
  return name ? [name, /\d+/.exec(text)?.[0]].filter(Boolean).join(" ") : nameOf(tab);
}

/** The session's tabs, without the vaccine tabs of an open record. */
export const tabNames = () =>
  all(TABS)
    .map(tabName)
    .filter((name) => SESSION_TABS.includes(name.split(" ")[0]));

export function tableRows(): Row[] {
  // The real site shows 10 people at a time, for example "1 – 10 of 14".
  const text = document.body.innerText;
  const pages = /Items per page[^]{0,60}?(\d+)\s*[–-]\s*(\d+) of (\d+)/.exec(text);
  if (pages && (pages[1] !== "1" || pages[2] !== pages[3])) {
    throw new Error(
      'This list has more than one page, so I may miss someone. Please choose a bigger number at "Items per page".',
    );
  }
  const rows = cellsOfRows();
  if (!rows.length) return [];
  // Found by heading, in case the real site has other columns.
  const [name, mobile, idNumber] = ["Name", "Mobile Number", "ID Number"].map((heading) => {
    const column = columnOf(heading);
    if (column < 0) throw new Error(`I cannot find "${heading}" in this table.`);
    return column;
  });
  const type = columnOf("Type");
  return rows.map((cells) => ({
    name: cells[name],
    mobile: cells[mobile],
    type: cells[type] ?? "",
    id_last4: cells[idNumber].slice(-4),
  }));
}

export const columnOf = (heading: string) =>
  all("th").findIndex((cell) => nameOf(cell).toLowerCase() === heading.toLowerCase());

const cellsOfRows = () =>
  all("tbody tr")
    .map((row) => all("td", row).map((cell) => cell.innerText.trim()))
    .filter((cells) => cells.length > 1); // leaves out "No records found!"

/** The rows under a tab such as "Scheduled 2", once the real site has loaded all of them. */
async function loadedRows(tab: string): Promise<Row[]> {
  if (isPractice()) return tableRows();
  await pause(1000); // the last tab's people may still be showing
  const count = /\d+$/.exec(tab)?.[0];
  const loaded = await waitUntil(() => !count || cellsOfRows().length === Number(count), 8);
  const rows = tableRows(); // explains it, if there are more pages
  if (!loaded)
    throw new Error("U-WIN's list has not loaded. Please check it, then press Continue.");
  return rows;
}

/** Open all four tabs once, and again only when a count changes. */
async function readSessionTabs() {
  const counts = tabNames().join();
  if (counts === sessionCounts) return;
  sessionCounts = counts;
  sessionRows = [];
  // Right after someone is added, the real site keeps an empty list on the tab that is open. It
  // loads only when a tab is changed, so another tab is opened first.
  if (!isPractice()) {
    await openSessionTab(tabNames().at(-1)!);
    await pause(500);
  }
  for (const name of tabNames()) {
    await openSessionTab(name);
    const status = name.split(" ")[0];
    const rows = await loadedRows(name);
    sessionRows.push(...rows.map((row) => ({ ...row, status })));
  }
}

export async function openSessionTab(name: string) {
  const tab = all(TABS).find((element) => tabName(element).startsWith(name));
  if (tab) await press(tab);
}

/** The tick box "I hereby confirm that the beneficiary did not receive the One Time Password". */
export const otpStatement = (inside: ParentNode) =>
  all("label", inside).find((label) => label.innerText.trim().startsWith("I hereby confirm"));

/** Changes when the ANM has done what we are waiting for. Reading it presses nothing. */
export function waitKey(): string {
  const otpBox = otpStatement(openPanel() ?? document);
  const error = all(".toast.bad")[0]?.innerText ?? "";
  const loading = document.body.innerText.includes("Loading please wait");
  return [findPage(), error, loading, otpBox && isTicked(otpBox)].join("|");
}

function searchedFor(): string {
  const by = searchByList()?.innerText.trim() ?? "";
  if (by !== "Mobile Number") return by; // for Aadhaar, only the fact, never the number
  return (find("input", "Search Members") as HTMLInputElement).value.trim();
}

// ---------- Registration and verification ----------

function readList(name: string): string {
  const list = find("[role=combobox]", name);
  // The second name is the real site's, for a list where nothing is chosen yet.
  return !list || list.matches(".placeholder, .mat-mdc-select-empty") ? "" : list.innerText.trim();
}

/** U-WIN renames this box after the photo ID type is chosen. */
export function idNumberBox() {
  const box = find("input", "Photo ID Number") ?? find("input", readList("Photo ID Type"));
  return box as HTMLInputElement | undefined;
}

async function readRegistration(screen: Screen) {
  const members = all(".members > button")[0];
  if (members?.getAttribute("aria-expanded") === "false") await press(members);

  for (const name of FORM_BOXES) {
    const box = find("input", name) as HTMLInputElement | undefined;
    if (box) screen.form[name] = box.value;
  }
  for (const name of FORM_LISTS) screen.form[name] = readList(name);
  // Only whether the number is there. The number itself never leaves the page.
  screen.form["Photo ID Number"] = idNumberBox()?.value ? "Filled" : "";
  for (const name of ["Gender", "PVTG"]) {
    const group = find(GROUP, name);
    if (group) screen.form[name] = chosenRadio(group);
  }

  for (const row of all(".member")) {
    const [name, , age] = [...row.children].map((cell) => (cell as HTMLElement).innerText.trim());
    const member = { name, age_years: age.endsWith("yrs") ? parseInt(age) : 0 };
    screen.members.push(member);
    if (isTicked(row)) screen.form["Select Primary Guardian"] = memberKey(member);
  }
}

export const memberKey = (row: Row) => `${row.name}|${row.id_last4 || row.age_years || ""}`;

function readVerification(screen: Screen, panel: HTMLElement) {
  const statement = otpStatement(panel);
  if (statement) screen.form["OTP skipped"] = "Yes";
  if (statement && isTicked(statement)) screen.form["OTP not received"] = "Yes";

  screen.form["Select Authentication Type"] = readList("Select Authentication Type");
  const year = find("input", "Year of Birth", panel) as HTMLInputElement | undefined;
  if (year) screen.form["Year of Birth"] = year.value;
}

// ---------- Doses ----------

const vaccineLabels = (panel: HTMLElement) =>
  !isPractice()
    ? real.vaccineLabels(panel)
    : all(".doses > div > label", panel).filter((label) => label.innerText.trim() in VACCINES);

/**
 * Open every vaccine under both tabs, note what is there, and close it again.
 * U-WIN shows the dates only inside an open vaccine.
 */
async function readSavedDoses(panel: HTMLElement): Promise<SavedDoses> {
  const found: SavedDoses = { saved: {}, greyed_out: [], closed: [], dose_states: {} };

  await pressTab("Previous Vaccination");
  // Without this, a page she cannot read would look like a child with no vaccines.
  if (!vaccineLabels(panel).length) throw new Error("I cannot read the vaccines on this page.");
  for (const label of vaccineLabels(panel)) {
    const codes = VACCINES[label.innerText.trim()];
    if (isGrey(label)) {
      // Grey means U-WIN has closed this vaccine, so its dates cannot be seen.
      found.greyed_out.push(...codes);
      for (const code of codes) found.saved[code] = null;
    } else if (codes.length > 1) {
      await press(label);
      // A saved dose has no tick box, only its name and date.
      for (const row of all(".dose", panel).filter((dose) => !dose.querySelector("input"))) {
        const [code, date] = all("span", row).map((part) => part.innerText.trim());
        found.saved[code] = readDate(date);
      }
      await press(label);
    }
  }

  await pressTab("Current Vaccination");
  for (const label of vaccineLabels(panel).filter((label) => !isGrey(label))) {
    await press(label);
    for (const row of all(".dose", panel)) {
      const [code, state] = row.innerText
        .split("\n")
        .map((part) => part.trim())
        .filter(Boolean);
      if (state === "Eligible" || state === "Upcoming") {
        found.dose_states[code] = state.toLowerCase();
      }
    }
    await press(label);
  }
  return found;
}

function readTickedDoses(screen: Screen, panel: HTMLElement) {
  const current = find("[role=tab]", "Current Vaccination", panel);
  screen.tab = current?.getAttribute("aria-selected") === "true" ? "current" : "previous";

  if (screen.tab === "previous") {
    // Every ticked dose has a date box, named for example "OPV-1 date".
    for (const box of all(".datebox input", panel) as HTMLInputElement[]) {
      screen.ticked[nameOf(box).replace(/ date$/, "")] = readDate(box.value);
    }
    return;
  }
  for (const label of all(".dose label", panel).filter(isTicked)) {
    screen.ticked[label.innerText.trim()] = sessionDate;
  }
  screen.asks_village = !!find("[role=combobox]", "LGD Village", panel);
  screen.form["LGD Village"] = readList("LGD Village");
  screen.form["Asha"] = readList("Asha");
  const tag = find("input", "Tag To Session Site", panel) as HTMLInputElement | undefined;
  if (tag?.checked) screen.form["Tag To Session Site"] = "Yes";
}

/** Doses and dates on a review page or the success page. */
function reviewedDoses(panel: HTMLElement): Doses {
  const doses: Doses = {};
  let code = "";
  for (const box of all(".detail", panel)) {
    const label = box.querySelector("small")!.innerText;
    const value = box.querySelector("b")!.innerText.trim();
    if (label === "DOSE" || label === "VACCINE DOSE") code = value;
    if (label === "DATE OF VACCINATION" || label === "VACCINE RECEIVED") {
      doses[code] = readDate(value);
    }
  }
  return doses;
}
