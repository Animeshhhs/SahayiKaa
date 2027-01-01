// Checks that the assistant can find and use parts built like the real U-WIN site.
//
// The page below is made up from the look-only report: the same kinds of buttons, boxes and lists,
// with invented people. It never contacts the real site, and needs no server.

import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = await build({
  stdin: {
    contents: `export * from "./src/dom.ts"; export * from "./src/look.ts"; export * from "./src/act.ts";`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "agent",
});

// We cannot see the real code of these two, so every likely way must work.
const TABS = [
  `<div role="tab"><span><ion-item><ion-label>Scheduled</ion-label> <b>2</b></ion-item></span></div>`,
  `<div role="tab"><span><ion-item><b>2</b> <ion-label>Scheduled</ion-label></ion-item></span></div>`,
  `<div role="tab" aria-label="tab"><ion-label>Scheduled</ion-label> <b>2</b></div>`,
  `<div class="mdc-tab"><b>2</b><ion-label>Scheduled</ion-label></div>`,
];
const ICONS = [
  (name) => `<ion-icon data-add="${name}"></ion-icon>`,
  (name) => `<ion-button data-add="${name}"><i></i></ion-button>`,
  (name) => `<span data-add="${name}"><span><i></i></span></span>`,
  (name) => `<span data-add="${name}"><svg width="9" height="9"></svg></span>`,
];
const variant = Number(process.argv[2] ?? 0);
const [tab, icon] = [TABS[variant], ICONS[variant]];

const row = (name, last4, type) => `
  <tr><td>${name}</td><td>5550019999</td><td>Aadhaar Card</td><td>********${last4}</td>
  <td>${type}</td><td>${icon(name)}</td></tr>`;

const list = (name) => `
  <mat-select role="combobox"><div class="mat-mdc-select-trigger">${name}</div></mat-select>`;

const PAGE = `
  <style>ion-button, ion-icon, ion-col, ion-label, mat-select { display: inline-block; min-width: 9px; min-height: 9px }</style>
  <h1>RI - Children And Pregnant Women | 0 - 49Y (30 Dec 2026) (6:48 AM - 3:00 PM)</h1>
  <p>SLOTS AVAILABLE # <b>48 / 50</b></p>
  <form>
    ${list("Search By")}
    <ion-input><label class="input-wrapper"><div class="native-wrapper">
      <input class="native-input" type="text" placeholder="Search Members"></div></label></ion-input>
    <ion-button class="search">Search</ion-button><ion-button>Cancel</ion-button>
  </form>
  ${tab}
  <table><thead><tr><th>Name</th><th>Mobile Number</th><th>ID Proof</th><th>ID Number</th>
  <th>Type</th><th>Action</th></tr></thead><tbody>${row("Kiran Demo", "0101", "Infant")}${row("Amita Demo", "0101", "Pregnant Woman")}
  </tbody></table>
  <p class="pages">Items per page 10 1 – 2 of 2</p>
  <div class="overlay"></div>`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(PAGE);
await page.addScriptTag({ content: bundle.outputFiles[0].text });
await page.evaluate(() => {
  window.clicked = [];
  const overlay = document.querySelector(".overlay");
  // As on the real site, only the inner part opens the list, and the name is then replaced.
  document.querySelector(".mat-mdc-select-trigger").onclick = (event) => {
    const trigger = event.currentTarget;
    overlay.innerHTML = ["Mobile Number", "Aadhaar Card"]
      .map((name) => `<mat-option role="option"><span>${name}</span></mat-option>`)
      .join("");
    for (const option of overlay.children) {
      option.onclick = () => {
        trigger.textContent = option.textContent;
        overlay.innerHTML = "";
      };
    }
  };
  // Search and Cancel answer late, as on the real site.
  const tab = document.querySelector("ion-label");
  const people = document.querySelector("tbody").innerHTML;
  const later = (name, rows) =>
    setTimeout(() => {
      tab.textContent = name;
      setTimeout(() => (document.querySelector("tbody").innerHTML = rows), 1500);
    }, 400);
  document.addEventListener("click", (event) => {
    const button = event.target.closest("ion-button, [data-add], a");
    if (!button) return;
    const name = button.dataset.add ?? button.textContent.trim();
    window.clicked.push(name);
    if (name === "Search" && !window.silent) later("Allocate", people);
    if (name === "Cancel") later("Scheduled", people);
    if (button.dataset.add) setTimeout(() => (overlay.innerHTML = window.question), 400);
  });
});

/** Give the assistant one step, as the server would. */
const act = (action, values = {}, aadhaar = "") =>
  page.evaluate(
    ([action, values, aadhaar]) =>
      agent.look().then((screen) => agent.act({ action, values }, screen, aadhaar)),
    [action, values, aadhaar],
  );
const look = () => page.evaluate(() => agent.look());
const clicked = () => page.evaluate(() => window.clicked.splice(0));
const show = (html) =>
  page.evaluate((html) => (document.querySelector(".overlay").innerHTML = html), html);

// Search, twice: the list has lost its name the second time.
await act("search", { "Mobile Number": "5550019999" });
assert.equal((await look()).searched_for, "5550019999");
await act("search", { "Aadhaar Card": null }, "100000000101");
assert.equal(await page.getByPlaceholder("Search Members").inputValue(), "100000000101");
assert.deepEqual(await clicked(), ["Search", "Cancel", "Search"]); // the old result is closed first

// The results, and the right person's button. The Aadhaar number itself is never reported.
let screen = await look();
assert.equal(screen.site, "live"); // so the server still refuses to fill anything here
assert.equal(screen.page, "search_results");
assert.deepEqual(
  screen.results.map((person) => [person.name, person.type, person.id_last4]),
  [
    ["Kiran Demo", "Infant", "0101"],
    ["Amita Demo", "Pregnant Woman", "0101"],
  ],
);
assert.ok(!JSON.stringify(screen).includes("100000000101"));
// She presses the picture in the right row, and the question about the mobile number opens.
const question = `<ion-alert><div role="alertdialog"><h2 class="alert-title">Confirm Mobile Number</h2>
  <input class="alert-input" type="tel" placeholder="Please Re-enter Mobile Number">
  <button>CANCEL</button><button onclick="answer(this)">CONTINUE</button></div></ion-alert>`;
await page.evaluate((question) => {
  window.question = question;
  window.answer = (button) => {
    window.typed = document.querySelector(".alert-input").value;
    window.clicked.push("CONTINUE");
    setTimeout(() => button.closest("ion-alert").remove(), 300);
  };
}, question);
await act("add_to_session", { person: "Kiran Demo|0101" });
assert.deepEqual(await clicked(), ["Kiran Demo"]);
screen = await look();
assert.equal(screen.page, "confirm_mobile");
assert.equal(screen.results[0].mobile, "5550019999");
await act("retype_mobile", { "Mobile Number": "5550019999" });
assert.equal(await page.evaluate(() => window.typed), "5550019999");
assert.deepEqual(await clicked(), ["CONTINUE", "Cancel"]); // back to today's session
// The same child is never added twice.
await assert.rejects(act("add_to_session", { person: "Kiran Demo|0101" }), /already tried/);
assert.deepEqual(await clicked(), []);

// A form: names above the boxes, answers and ticks beside their labels.
await show(`<app-add-recipient-personal-details>
  <ion-col><ion-label>Name</ion-label><ion-text>Kiran Demo</ion-text></ion-col>
  <ion-col><ion-label>Gender *</ion-label><div role="radiogroup">
    <input type="radio" name="g" id="f"><label for="f">Female</label>
    <input type="radio" name="g" id="m" checked><label for="m">Male</label></div></ion-col>
  <ion-col><ion-label>Photo ID Number</ion-label><input class="id"></ion-col>
  <ion-col><ion-label>Unclear</ion-label><input><input></ion-col>
  <ion-col><ion-label>No box</ion-label></ion-col>
  <a onclick="this.after('I hereby confirm')">skip OTP</a><ion-button>Verify &amp; Continue</ion-button><ion-button>Submit</ion-button>
</app-add-recipient-personal-details>`);
const form = await page.evaluate(() => {
  const group = agent.find(agent.GROUP, "Gender");
  return {
    gender: agent.chosenRadio(group),
    idBox: agent.find("input", "Photo ID Number")?.className,
    unclear: !!agent.find("input", "Unclear"), // two boxes, so she must not pick one
    noBox: !!agent.find("input", "No box"),
  };
});
assert.deepEqual(form, { gender: "Male", idBox: "id", unclear: false, noBox: false });
await act("skip_otp");
assert.deepEqual(await clicked(), ["skip OTP"]);

// The ANM's own buttons are refused here too.
for (const name of ["Submit", "Verify & Continue"]) {
  const press = page.evaluate((name) => agent.pressButton(name), name);
  await assert.rejects(press, /Only you can press/);
}
assert.deepEqual(await clicked(), []);

// The real side panels are recognised. e2e/real-record.mjs checks what is inside them.
const panels = {
  "app-add-recipient-identification": "verify_id",
  "app-add-recipient-personal-details": "verify_details",
  "app-add-recipient-verified-success": "verified",
  "app-select-multi-vaccination-uip": "vaccination",
  "app-vaccinate-member": "review_current",
  "app-vaccinated-rejected-status": "vaccinated",
};
for (const [part, name] of Object.entries(panels)) {
  await show(`<${part}>Panel</${part}>`);
  assert.equal(await page.evaluate(() => agent.findPage()), name);
}
// An unknown page over the session is not mistaken for the session itself.
await show("<mat-dialog-container>Something new</mat-dialog-container>");
assert.equal(await page.evaluate(() => agent.findPage()), "unknown");

// The session page: its date comes from the heading, and a second page of people is never missed.
await show("");
screen = await look();
assert.deepEqual(
  [screen.page, screen.session_date, screen.slots_left],
  ["session", "2026-12-30", 48],
);
// Another session has its own date. If she cannot read it, she must not keep the old one.
for (const [written, date] of [
  ["2 Jan 2027", "2027-01-02"],
  ["?", null],
  ["30 Dec 2026", "2026-12-30"],
]) {
  await page.evaluate((text) => {
    const heading = document.querySelector("h1");
    heading.textContent = heading.textContent.replace(/\(.*?\)/, `(${text})`);
  }, written);
  assert.equal((await look()).session_date, date);
}
await page.evaluate(() => {
  document.querySelector("ion-label").textContent = "Allocate";
  document.querySelector(".pages").textContent = "Items per page 10 1 – 10 of 14";
});
await assert.rejects(look(), /more than one page/);

// A search with no answer is reported, not read as "not found".
await page.evaluate(() => {
  document.querySelector("ion-label").textContent = "Scheduled";
  document.querySelector(".pages").textContent = "";
  window.silent = true;
});
await assert.rejects(act("search", { "Mobile Number": "5550019999" }), /cannot see a result list/);

await browser.close();
console.log(
  `✔ parts built like the real site: search, results, adding, form and buttons (${variant})`,
);
