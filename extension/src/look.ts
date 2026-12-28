// The agent's eyes: describes the U-WIN page as a Screen.
//
// It never reads the photo ID number, the OTP boxes or a password.

import { all, chosenRadio, find, isGrey, isTicked, nameOf, press, pressTab } from "./dom.ts";
import { readBirthDate, readDate, todayIso } from "./text.ts";
import type { Doses, Row, Screen } from "./types.ts";
import { VACCINES } from "./vaccines.ts";

// The only registration boxes it may read.
const FORM_BOXES = [
  "Mobile Number",
  "Confirm Mobile Number",
  "Year of Birth",
  "Date of Birth",
  "Full Name",
  "Child Weight at Birth In KGs",
  "Father's Name",
];
const FORM_LISTS = ["Type of Category", "Relationship of child to Guardian", "Photo ID Type"];
const COUNSELLING = "Whether Counselling has been done?";

type SavedDoses = Pick<Screen, "saved" | "greyed_out" | "dose_states">;
const NOTHING_SAVED: SavedDoses = { saved: {}, greyed_out: [], dose_states: {} };

// Things seen earlier that are hidden on later pages.
let sessionDate: string | null = null;
let sessionRows: Row[] = [];
let sessionCounts = "";
let doses: SavedDoses | null = null;
let sawReview = false; // older doses may have been saved since `doses` was read

/** Forget everything. Called when a new card is started. */
export function forget() {
  sessionRows = [];
  sessionCounts = "";
  doses = null;
  sawReview = false;
}

export async function look(): Promise<Screen> {
  const isPractice =
    location.hostname === "localhost" && document.body.innerText.includes("PRACTICE SITE");
  const screen: Screen = {
    page: findPage(),
    site: isPractice ? "practice" : "live",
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
  const panel = all("aside")[0];
  if (screen.page !== "vaccination" && !screen.page.startsWith("review")) doses = null;

  switch (screen.page) {
    case "dashboard":
      sessionDate = detail("DATE").startsWith("Today") ? todayIso() : null;
      break;

    case "session":
      // The heading also shows the date, if the dashboard was not seen.
      if (all("h1")[0].innerText.includes("(Today)")) sessionDate = todayIso();
      await readSessionTabs();
      screen.slots_left = Number(/#\s*(\d+)/.exec(all("main")[0].innerText)?.[1] ?? 0);
      break;

    case "search_results":
      screen.results = tableRows();
      screen.searched_for = searchedFor();
      break;

    case "registration":
      await readRegistration(screen);
      break;

    case "verify_details":
      screen.person_name = detail("Name", panel);
      readVerification(screen, panel);
      break;

    case "verified":
    case "vaccinated":
      screen.person_name = detail("NAME", panel);
      screen.review = reviewedDoses(panel);
      break;

    case "vaccination":
      screen.person_name = all("h3", panel)[0]?.innerText.trim() ?? "";
      screen.person_birth_date = readBirthDate(panel.innerText);
      // Saving clears every tick, but Back keeps them. So no ticks means: read again.
      if (sawReview && !vaccineLabels(panel).some(isTicked)) doses = null;
      sawReview = false;
      doses ??= await readSavedDoses(panel);
      readTickedDoses(screen, panel);
      break;

    case "review_previous":
    case "review_current":
      sawReview = true;
      screen.review = reviewedDoses(panel);
      break;
  }

  screen.session_date = sessionDate;
  screen.session_rows = sessionRows;
  if (doses) Object.assign(screen, doses);
  return screen;
}

function findPage(): string {
  const panel = all("aside")[0];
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
  if (find("[role=dialog]", "Confirm Mobile Number")) return "confirm_mobile";
  if (find("[role=dialog]", "Beneficiary Registered Successfully")) return "registered";
  const heading = all("h1")[0]?.innerText ?? "";
  if (heading.includes("On-Site Registration")) return "registration";
  if (heading.includes("Children And Pregnant Women")) {
    return tabNames().some((name) => name.startsWith("Allocate")) ? "search_results" : "session";
  }
  return all(".session-card").length ? "dashboard" : "unknown";
}

/** The value under a small label, for example NAME. */
function detail(label: string, inside: ParentNode = document): string {
  const box = all(".detail", inside).find((e) => e.querySelector("small")?.innerText === label);
  return box?.querySelector("b")?.innerText.trim() ?? "";
}

// ---------- Session and search ----------

const tabNames = () => all("[role=tab]").map(nameOf);

export function tableRows(): Row[] {
  return all("tbody tr")
    .map((row) => all("td", row).map((cell) => cell.innerText.trim()))
    .filter((cells) => cells.length > 1) // leaves out "No records found!"
    .map(([name, mobile, , idNumber, type]) => ({
      name,
      mobile,
      type,
      id_last4: idNumber.slice(-4),
    }));
}

/** Open all four tabs once, and again only when a count changes. */
async function readSessionTabs() {
  const counts = tabNames().join();
  if (counts === sessionCounts) return;
  sessionCounts = counts;
  sessionRows = [];
  for (const name of tabNames()) {
    await openSessionTab(name);
    const status = name.split(" ")[0];
    sessionRows.push(...tableRows().map((row) => ({ ...row, status })));
  }
}

export async function openSessionTab(name: string) {
  const tab = all("[role=tab]").find((element) => nameOf(element).startsWith(name));
  if (tab) await press(tab);
}

/** Changes when the ANM has done what we are waiting for. Reading it presses nothing. */
export function waitKey(): string {
  const otpBox = all("aside label").find((e) => e.innerText.startsWith("I hereby confirm"));
  const error = all(".toast.bad")[0]?.innerText ?? "";
  const loading = document.body.innerText.includes("Loading please wait");
  return [findPage(), error, loading, otpBox && isTicked(otpBox)].join("|");
}

function searchedFor(): string {
  const by = find("[role=combobox]", "Search By")?.innerText.trim() ?? "";
  if (by !== "Mobile Number") return by; // for Aadhaar, only the fact, never the number
  return (find("input", "Search Members") as HTMLInputElement).value.trim();
}

// ---------- Registration and verification ----------

function readList(name: string): string {
  const list = find("[role=combobox]", name);
  return !list || list.classList.contains("placeholder") ? "" : list.innerText.trim();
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
    const group = find("fieldset", name);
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
  const counselling = find("fieldset", COUNSELLING, panel);
  if (counselling) screen.form[COUNSELLING] = chosenRadio(counselling);

  const statement = all("label", panel).find((e) => e.innerText.startsWith("I hereby confirm"));
  if (statement) screen.form["OTP skipped"] = "Yes";
  if (statement && isTicked(statement)) screen.form["OTP not received"] = "Yes";

  screen.form["Select Authentication Type"] = readList("Select Authentication Type");
  const year = find("input", "Year of Birth", panel) as HTMLInputElement | undefined;
  if (year) screen.form["Year of Birth"] = year.value;
}

// ---------- Doses ----------

const vaccineLabels = (panel: HTMLElement) =>
  all(".doses > div > label", panel).filter((label) => label.innerText.trim() in VACCINES);

/**
 * Open every vaccine under both tabs, note what is there, and close it again.
 * U-WIN shows the dates only inside an open vaccine.
 */
async function readSavedDoses(panel: HTMLElement): Promise<SavedDoses> {
  const found: SavedDoses = { saved: {}, greyed_out: [], dose_states: {} };

  await pressTab("Previous Vaccination");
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
