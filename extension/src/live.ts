// Runs only on the live U-WIN site. It looks at the page and lists which boxes and buttons
// the assistant would recognise there.
//
// It only looks. There is no code here that presses, types, saves or sends anything, and it
// never reads what is inside a box. The report uses only the words listed below. Every other word
// becomes "…" and every number becomes "#", so a name or a number can never be in it.

import { all, BUTTON, find, GROUP, nameOf, searchByList } from "./dom.ts";
import { LIVE_PANELS } from "./look.ts";
import { make } from "./make.ts";
import { VACCINES } from "./vaccines.ts";

const VERSION = 3; // shown in the report, so an old one is easy to notice

/** Where the assistant looks (the selector), and the names she looks for there. */
const EXPECTED: [string, string[]][] = [
  [
    BUTTON,
    ["Search", "Cancel", "On-Site Registration", "CONTINUE", "Continue ›", "skip OTP", "Close"],
  ],
  // The ANM presses these. The assistant only needs to know that they are there.
  [BUTTON, ["Submit", "Verify & Continue", "Save & Continue", "Vaccinate Member"]],
  ["[role=tab]", ["Scheduled", "Verified", "Vaccinated", "Rejected", "Allocate"]],
  ["[role=tab]", ["Current Vaccination", "Previous Vaccination"]],
  [
    "[role=combobox]",
    [
      "Search By",
      "Type of Category",
      "Relationship of child to Guardian",
      "Photo ID Type",
      "Select Authentication Type",
      "LGD Village",
      "Asha",
    ],
  ],
  [
    "input",
    [
      "Search Members",
      "Mobile Number",
      "Confirm Mobile Number",
      "Please Re-enter Mobile Number",
      "Year of Birth",
      "Date of Birth",
      "Full Name",
      "Photo ID Number",
      "Tag To Session Site",
    ],
  ],
  [GROUP, ["Gender", "PVTG", "Whether Counselling has been done?"]],
  ["[role=dialog]", ["Confirm Mobile Number", "Beneficiary Registered Successfully"]],
  [".doses label", [...Object.keys(VACCINES), ...Object.values(VACCINES).flat()]],
];

/** Parts of the page that she finds by their shape, not by a name. */
const SHAPES = {
  "session card": ".session-card",
  "page heading": "h1",
  "side panel": ["aside", ...Object.keys(LIVE_PANELS)].join(),
  "table row": "tbody tr",
  "guardian row": ".member",
  "label with a value": ".detail",
  "error message": ".toast.bad",
};

const clean = (text: string) => text.replace(/\s+/g, " ").replace(/ ?\*$/, "").trim();

/** The same words, ignoring capitals and a count at the end, such as "Scheduled 12". */
const same = (text: string, name: string) =>
  clean(text)
    .replace(/[ (]*\d+\)?$/, "")
    .toLowerCase() === name.replace(/ \d+$/, "").toLowerCase() ||
  clean(text).toLowerCase() === name.toLowerCase();

/** How an element is built, for example "span < button.blue". Never its text. */
function shapeOf(element: Element | null, levels = 4): string {
  const parts: string[] = [];
  for (let e = element; e && e !== document.body && parts.length < levels; e = e.parentElement) {
    const classes = [...e.classList].filter((name) => /^[a-z][a-z_-]*$/i.test(name)).slice(0, 3);
    const role = e.getAttribute("role");
    const type = e instanceof HTMLInputElement ? `[type=${e.type}]` : "";
    parts.push(
      [e.localName, ...classes].join(".") + type + (/^[a-z]+$/.test(role ?? "") ? `[${role}]` : ""),
    );
  }
  return parts.join(" < ");
}

/** Only the element's own words, because a button may also have an icon in it. */
const ownText = (element: HTMLElement) =>
  clean(
    [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(" "),
  );

/** An element with exactly this name anywhere on the page, or undefined. */
function findAnywhere(name: string): HTMLElement | undefined {
  return all("body *").find((element) => {
    if (element.id === "sahayika-look") return false;
    const labels = ["aria-label", "placeholder", "title"].map((key) => element.getAttribute(key));
    if (labels.some((label) => label && same(label, name))) return true;
    return same(ownText(element), name);
  });
}

/** Common words on buttons and headings. "Asha" is not here, because it is also a name. */
const WORDS = new Set(
  (
    "search cancel on site onsite registration register continue skip otp close submit verify save " +
    "vaccinate scheduled verified vaccinated rejected allocate current previous vaccination by of to " +
    "type category relationship child guardian photo id select authentication village member members " +
    "mobile number confirm please enter re year birth date full name tag session gender details " +
    "add new view edit back next proof action actions status age beneficiary ongoing going upcoming " +
    "completed today children pregnant women infant male female others yes no reject undo end start " +
    "dose doses vaccine vaccines received review eligible due session site successfully beneficiaries " +
    "select primary i hereby that not whether counselling has been done pvtg year month day " +
    "items per page slots available loading wait list no records found proceed home dashboard"
  ).split(" "),
);

const VACCINE_NAMES = new Set([...Object.keys(VACCINES), ...Object.values(VACCINES).flat()]);
const MONTH = /(\d[ -])(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*([ -]\d)/gi;

/** Text with only the common words left: "Scheduled 12" -> "Scheduled #", a name -> "…". */
const hidden = (text: string) => {
  if (VACCINE_NAMES.has(clean(text))) return clean(text);
  return clean(text)
    .slice(0, 80)
    .replace(MONTH, "$1#$2")
    .replace(/[\p{L}\p{M}]+|\d+/gu, (word) =>
      /^\d/.test(word) ? "#" : WORDS.has(word.toLowerCase()) ? word : "…",
    )
    .replace(/…([^\p{L}#]*…)+/gu, "…");
};

/** Every kind of button, box and tab on the page, with its text hidden as above. */
function controls(): string[] {
  const kinds =
    "button, ion-button, a, input, select, textarea, ion-select, ion-radio, ion-checkbox, " +
    "mat-select, mat-radio-button, mat-checkbox, [role=tab], [role=combobox], [role=dialog]";
  const counts = new Map<string, number>();
  for (const element of all(kinds)) {
    const label = element.getAttribute("aria-label") ?? element.getAttribute("placeholder");
    const line = `"${hidden(label ?? element.innerText ?? "")}" ${shapeOf(element, 2)}`;
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].map(([line, count]) => (count > 1 ? `${line} x${count}` : line)).slice(0, 60);
}

/** The headings of each table, and what is inside the cells of its first row. */
function tables(): string[] {
  return all("table").map((table) => {
    const headings = all("th", table).map((cell) => hidden(cell.innerText));
    const cells = all("td", all("tbody tr", table)[0] ?? document.createElement("tr"));
    const inside = cells.map((cell) => {
      const control = all("button, ion-button, a, input, ion-icon, mat-icon", cell)[0];
      return control ? shapeOf(control, 2) : "text";
    });
    return `${headings.join(" | ")}\n    first row: ${inside.join(" | ")}`;
  });
}

/** One line for each part inside this one, like "ion-col > ion-label.required "Gender"". */
function outline(element: HTMLElement, depth = 0): string[] {
  let path = shapeOf(element, 1);
  let inside = all(":scope > *", element);
  // Follow a chain of single boxes, so it takes one line and not ten.
  while (inside.length === 1 && !ownText(element)) {
    element = inside[0];
    path += ` > ${shapeOf(element, 1)}`;
    inside = all(":scope > *", element);
  }
  const label = element.getAttribute("aria-label") ?? element.getAttribute("placeholder");
  const text = hidden(ownText(element) || label || "");
  const line = `${"  ".repeat(depth)}${path}${text && ` "${text}"`}`;
  return [line, ...inside.flatMap((part) => outline(part, depth + 1))];
}

/** The open form or side panel: the real site builds each as its own "app-..." part. */
function openParts(): string[] {
  const parts = all("body *").filter(
    (element) =>
      (element.localName.startsWith("app-") || element.matches("aside, [role=alertdialog]")) &&
      !find("input", "Search Members", element), // not the page behind it
  );
  const outermost = parts.filter((part) => !parts.some((p) => p !== part && p.contains(part)));
  return outermost.flatMap((part) => outline(part)).slice(0, 250);
}

/** The address without numbers or codes, because those could belong to a person. */
const safeAddress = () =>
  (location.pathname + location.hash.split("?")[0])
    .split("/")
    .map((part) => (/^#?[a-z-]{0,30}$/i.test(part) ? part : "…"))
    .join("/");

function describePage(): string {
  const ready: string[] = [];
  const different: string[] = [];
  let missing = 0;
  for (const [selector, names] of EXPECTED) {
    const here = all(selector);
    for (const name of names) {
      const line = `${name} (${selector})`;
      // Her own way of finding it, so "ready" means that she would find it too.
      const exact =
        find(selector, name) ||
        (name === "Search By" && searchByList()) ||
        (selector === "[role=tab]" && here.some((tab) => same(nameOf(tab), name)));
      if (exact) ready.push(line);
      else {
        const other = findAnywhere(name);
        if (other) different.push(`${line}\n    is: ${shapeOf(other)}`);
        else missing++;
      }
    }
  }
  const shapes = Object.entries(SHAPES).map(
    ([label, selector]) => `${label}: ${all(selector).length ? "yes" : "no"}`,
  );
  const frames = document.querySelectorAll("iframe").length;
  const list = (lines: string[]) => lines.map((line) => `  ${line}`).join("\n") || "  none";
  return [
    `PAGE ${safeAddress()} (checker ${VERSION})`,
    `READY, she would find these (${ready.length}):\n${list(ready)}`,
    `HERE, BUT BUILT DIFFERENTLY (${different.length}):\n${list(different)}`,
    `NOT ON THIS PAGE: ${missing}`,
    `CONTROLS:\n${list(controls())}`,
    `TABLES:\n${list(tables())}`,
    `OPEN FORM OR PANEL:\n${list(openParts())}`,
    `SHAPES: ${shapes.join(", ")}. Frames: ${frames}`,
  ].join("\n");
}

const CSS = `
  .box { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 340px;
    padding: 12px; border-radius: 12px; background: #fff; color: #1f2937;
    font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 6px 24px #0005; }
  .bar { display: flex; align-items: center; gap: 12px; cursor: move; touch-action: none;
    user-select: none; }
  b { flex: 1; color: #0f766e; }
  .bar button { margin: 0; padding: 4px 10px; }
  .box.small { width: auto; }
  p { margin: 6px 0; }
  pre { max-height: 240px; overflow: auto; margin: 8px 0; padding: 8px; background: #f1f5f4;
    font-size: 12px; white-space: pre-wrap; }
  button { margin-right: 6px; padding: 8px 12px; border: 0; border-radius: 8px;
    background: #0f766e; color: #fff; font: inherit; cursor: pointer; }
`;

const pages: string[] = []; // only in this tab's memory
const host = make("div", { id: "sahayika-look" });
const root = host.attachShadow({ mode: "open" });
const report = make("pre", { hidden: true });
const note = make(
  "p",
  {},
  "I only look at this page. I cannot press, type, save or send anything, and I never note names or numbers.",
);
const check = make("button", {}, "Check this page");
const copy = make("button", { hidden: true }, "Copy report");
check.onclick = () => {
  const page = describePage();
  if (pages.at(-1) === page) {
    note.textContent = "Nothing has changed since the last check. Open the next page first.";
    return;
  }
  pages.push(page);
  report.textContent = pages.join("\n\n");
  report.hidden = copy.hidden = false;
  stayOnScreen(); // the report makes the box taller
  note.textContent = `${pages.length} page(s) checked. Open the next U-WIN page yourself and check again.`;
};
copy.onclick = async () => {
  await navigator.clipboard.writeText(report.textContent ?? "");
  note.textContent = "Copied. Read it once before you share it.";
};
const hide = make("button", {}, "Hide");
const bar = make("div", { className: "bar" }, make("b", {}, "Sahayika: look only"), hide);
const content = make("div", {}, note, report, check, copy);
const box = make("div", { className: "box" }, bar, content);
root.append(make("style", {}, CSS), box);

/** Put the box here, but never outside the screen. */
function moveTo(x: number, y: number) {
  const { width, height } = box.getBoundingClientRect();
  box.style.left = `${Math.max(0, Math.min(x, innerWidth - width))}px`;
  box.style.top = `${Math.max(0, Math.min(y, innerHeight - height))}px`;
  box.style.right = box.style.bottom = "auto";
}
const stayOnScreen = () => {
  const { left, top } = box.getBoundingClientRect();
  moveTo(left, top);
};

// Drag the title bar to move the box away from U-WIN's own buttons.
bar.onpointerdown = (down) => {
  if (down.button !== 0 || down.target === hide) return;
  const { left, top } = box.getBoundingClientRect();
  bar.setPointerCapture(down.pointerId);
  bar.onpointermove = (event) =>
    moveTo(left + event.clientX - down.clientX, top + event.clientY - down.clientY);
  bar.onpointerup = bar.onpointercancel = () => (bar.onpointermove = null);
};
hide.onclick = () => {
  content.hidden = !content.hidden; // the report is kept
  box.classList.toggle("small", content.hidden);
  hide.textContent = content.hidden ? "Show" : "Hide";
  stayOnScreen();
};
addEventListener("resize", stayOnScreen);
document.body.append(host);
