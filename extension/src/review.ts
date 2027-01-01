// The form in the chat where the ANM compares the photo with what the AI read.

import { findProblems, fullYear, worthChecking, type Draft } from "./draft.ts";
import { make } from "./make.ts";
import { todayIso } from "./text.ts";
import { VACCINES } from "./vaccines.ts";

type Field = Exclude<keyof Draft, "doses">;
const FIELDS: [Field, string][] = [
  ["child_name", "Child"],
  ["birth_date", "Born"],
  ["gender", "Boy or girl"],
  ["mother_name", "Mother"],
  ["phone", "Phone"],
  ["aadhaar", "Mother's Aadhaar"],
];
const NOT_SURE = "I am not sure about this. Please compare it with the photo.";
const CHECK_AGAIN = "Check again if you think something is wrong.";
const FIX_FIRST = "Please correct what is marked ⚠️ above first.";

const BACKUP_WARNING =
  "Read by the backup AI, please check carefully. Compare the phone, the Aadhaar number and " +
  "every dose with the photo.";

type Options = {
  photos: string[]; // base64 JPEG
  draft: Draft;
  unsure: string[]; // field and dose names
  startLabel?: string;
  backup?: boolean; // read by the backup AI, which makes more mistakes
  onBackup?: () => void; // shows a button for it, when the first AI failed
  sessionDate?: () => string | null; // of the open session. The website has none
  onDone: (draft: Draft) => void | Promise<void>;
  onCancel: () => void;
};

export function createReview({
  photos,
  draft: read,
  unsure,
  startLabel = "All correct, start",
  backup = false,
  onBackup,
  sessionDate = () => null,
  onDone,
  onCancel,
}: Options) {
  const draft = structuredClone(read);
  draft.birth_date = fullYear(draft.birth_date);
  for (const dose of draft.doses) dose.date = fullYear(dose.date);
  const open = new Set<string>(); // the rows that show a box instead of text
  let editAll = false;
  let warnings: [string, HTMLElement][] = [];
  let pressedStart = false;
  const fixFirst = make("small", { className: "warning" }, FIX_FIRST);

  const form = make("form", { className: "card review", noValidate: true });

  function problemOf(key: string, name: string): string {
    const problem = findProblems(draft, todayIso(), sessionDate())[key];
    return problem ?? (unsure.includes(name) ? NOT_SURE : "");
  }

  /** Unlike a problem, a hint never stops her. */
  const hintOf = (key: string) =>
    key === "aadhaar" && worthChecking(draft.aadhaar) ? CHECK_AGAIN : "";

  /** Update the warnings without redrawing, so she does not lose her place while typing. */
  function refresh() {
    for (const [key, element] of warnings) {
      const problem = problemOf(key, element.dataset.name!);
      element.textContent = problem || hintOf(key);
      element.className = problem ? "warning" : ""; // a hint has no warning sign
      element.hidden = !element.textContent;
    }
    // Without this, the button seems dead when something above still needs her.
    fixFirst.hidden =
      !pressedStart || !Object.keys(findProblems(draft, todayIso(), sessionDate())).length;
  }

  /** One line: a label, the value or a box, and a warning below it. */
  function row(key: string, name: string, label: string, value: string, set: (v: string) => void) {
    if (problemOf(key, name) || hintOf(key)) open.add(key);
    const warning = make("small", { className: "warning" });
    warning.dataset.name = name;
    warnings.push([key, warning]);

    let content: HTMLElement;
    if (!editAll && !open.has(key)) {
      const shown = key === "aadhaar" && value ? `ends in ${value.slice(-4)}` : value;
      content = make("span", {}, shown || "not on the card");
    } else if (key === "gender") {
      const list = make("select", { ariaLabel: label });
      for (const option of ["", "Male", "Female", "Others"]) {
        list.append(make("option", { value: option }, option || "not on the card"));
      }
      list.value = value;
      list.onchange = () => set(list.value);
      content = list;
    } else {
      const isDate = key === "birth_date" || key.startsWith("dose");
      const box = make("input", { value, ariaLabel: label, autocomplete: "off" });
      if (isDate) box.placeholder = "DD/MM/YYYY";
      box.oninput = () => {
        set(box.value);
        refresh();
      };
      // When she leaves the box, she sees the whole year too.
      if (isDate) box.onchange = () => set((box.value = fullYear(box.value)));
      content = box;
    }
    const line = make("div", { className: "line" }, make("span", {}, label), content);
    return { line, block: make("div", {}, line, warning) };
  }

  function draw() {
    warnings = [];
    const pictures = photos.map((photo, i) => {
      const src = `data:image/jpeg;base64,${photo}`;
      const small = make("img", { src, alt: `Card photo ${i + 1}` });
      const button = make("button", { type: "button", className: "photo" }, small);
      button.ariaLabel = `Show card photo ${i + 1} large`;
      button.onclick = () => showLarge(src, button);
      return button;
    });

    const fields = FIELDS.map(
      ([key, label]) => row(key, key, label, draft[key], (value) => (draft[key] = value)).block,
    );

    const doses = draft.doses.map((dose, i) => {
      const { line, block } = row(`dose ${i}`, dose.dose, dose.dose, dose.date, (value) => {
        dose.date = value;
      });
      if (editAll || open.has(`dose ${i}`)) {
        const remove = make("button", { type: "button", className: "plain" }, "✕");
        remove.ariaLabel = `Remove ${dose.dose}`;
        remove.onclick = () => {
          draft.doses.splice(i, 1);
          for (const key of [...open]) if (key.startsWith("dose")) open.delete(key);
          draw();
        };
        line.append(remove);
      }
      return block;
    });
    const noDoses = make("small", { className: "warning" });
    noDoses.dataset.name = "doses";
    warnings.push(["doses", noDoses]);

    const start = make("button", {}, startLabel);
    const fix = make("button", { type: "button", className: "plain" }, "Fix something");
    fix.hidden = editAll;
    fix.onclick = () => {
      editAll = true;
      draw();
    };
    const useBackup = make("button", { type: "button", className: "plain" }, "Use backup AI");
    useBackup.onclick = () => onBackup?.();
    const cancel = make("button", { type: "button", className: "plain" }, "Cancel");
    cancel.onclick = onCancel;

    form.replaceChildren(
      make("b", {}, "Is this right?"),
      ...(backup ? [make("small", { className: "warning" }, BACKUP_WARNING)] : []),
      ...(pictures.length ? [make("div", { className: "photos" }, ...pictures)] : []),
      ...fields,
      make("b", {}, "Doses given"),
      make("small", {}, "Is a dose on the photo missing here? Press Fix something to add it."),
      ...doses,
      noDoses,
      ...(editAll ? [addDose()] : []),
      fixFirst,
      make("div", { className: "buttons" }, start, fix, ...(onBackup ? [useBackup] : []), cancel),
    );
    refresh();
  }

  /** For a dose that the AI missed. */
  function addDose() {
    const list = make("select", { ariaLabel: "Dose to add" });
    const missing = Object.values(VACCINES)
      .flat()
      .filter((name) => !draft.doses.some((row) => row.dose === name));
    for (const name of missing) list.append(make("option", { value: name }, name));
    const add = make("button", { type: "button", className: "plain" }, "+ Add dose");
    add.onclick = () => {
      draft.doses.push({ dose: list.value, date: "" });
      draw();
      form.querySelector<HTMLInputElement>(`[aria-label="${list.value}"]`)?.focus();
    };
    return make("div", { className: "line" }, list, add);
  }

  function showLarge(src: string, button: HTMLElement) {
    const large = make("button", { type: "button", className: "large" }, make("img", { src }));
    large.ariaLabel = "Close the large photo";
    const close = () => {
      large.remove();
      button.focus();
    };
    large.onclick = close;
    large.onkeydown = (event) => {
      if (event.key === "Escape") close();
    };
    (form.getRootNode() as ShadowRoot).append(large);
    large.focus();
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    const problems = Object.keys(findProblems(draft, todayIso(), sessionDate()));
    if (!problems.length) {
      form.inert = true; // nothing in the form can be pressed again while it is saved
      try {
        await onDone(draft);
      } finally {
        form.inert = false; // if saving failed, she can try again
      }
      return;
    }
    pressedStart = true;
    // Show what is left to correct, and take her there.
    if (problems.includes("doses")) editAll = true;
    for (const key of problems) open.add(key);
    draw();
    const first = warnings.find(([key]) => problems.includes(key))?.[1];
    first?.scrollIntoView({ block: "center" });
    first?.parentElement?.querySelector<HTMLElement>("input")?.focus();
  };

  draw();
  return form;
}
