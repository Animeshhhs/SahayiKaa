// A made-up copy of the real U-WIN session and child record, for e2e/real-record.mjs.
// It has the same parts as docs/real-uwin.md, but invented children, and it saves nothing.
//
// NOT SEEN on the real site, so only our best guess here: the date box of a dose inside a vaccine,
// and the review page of older doses.

const site = { child: null, late: 120, usDates: false, session: "2026-12-30" };
window.site = site;
window.anmOnly = []; // presses that only the ANM may make
window.vaccines = [
  ["Bacillus Calmette Guerin (BCG)", ["BCG"]],
  ["Oral Polio Vaccine (OPV) - 0", ["OPV-0"]],
  ["Hepatitis B-Birth dose", ["Hep B-0"]],
  ["Oral Polio Vaccine (OPV)", ["OPV-1", "OPV-2", "OPV-3", "OPV - Booster"]],
  ["Rotavirus(RVV)", ["RVV-1", "RVV-2", "RVV-3"]],
  ["Pneumococcal Conjugate Vaccine (PCV)", ["PCV-1", "PCV-2", "PCV-Booster"]],
  ["Pentavalent", ["Penta-1", "Penta-2", "Penta-3"]],
  ["Measles and Rubella (MR)", ["MR-1", "MR-2"]],
  ["Japanese Encephalitis(JE)", ["JE-1", "JE-2"]],
  ["Vitamin - A", [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Vit A-${n}`)],
];
const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "N/A");
const box = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return site.usDates ? `${m}/${d}/${y}` : dmy(iso);
};

let ids = 0;
/** As in Angular Material, the label stands beside its box. */
function tickBox(kind, name, { on, off, change, words = name }) {
  const id = `box-${++ids}`;
  const part = document.createElement(kind === "radio" ? "mat-radio-button" : "mat-checkbox");
  part.innerHTML = `<div><input type="${kind}" id="${id}"><label for="${id}">${words}</label></div>`;
  const input = part.querySelector("input");
  input.checked = !!on;
  input.disabled = !!off;
  input.onchange = (event) => {
    change(input.checked);
  };
  return part;
}
const html = (text) => {
  const part = document.createElement("template");
  part.innerHTML = text.trim();
  return part.content.firstElementChild;
};
const row = (...parts) => {
  const line = html("<ion-row><ion-col></ion-col></ion-row>");
  line.firstElementChild.append(...parts);
  return line;
};
const button = (name, press) => {
  const part = html(`<ion-button>${name}</ion-button>`);
  part.onclick = (event) => {
    if (!event.isTrusted && /verify|save|vaccinate|submit/i.test(name)) window.anmOnly.push(name);
    setTimeout(press, site.late);
  };
  return part;
};

// ---------- Session ----------

export function openSite(child, options = {}) {
  Object.assign(site, { late: 120, usDates: false, child, status: "" }, options);
  document.body.innerHTML = `
    <style>* { box-sizing: border-box } ion-row, ion-col, ion-item, ion-card { display: block }
    ion-button, ion-icon, mat-select, td, a { display: inline-block; min-width: 9px; min-height: 9px }
    .mat-horizontal-stepper-content-inactive { height: 0; overflow: hidden; visibility: hidden }</style>
    <h1>RI - Children And Pregnant Women | 0 - 49Y (30 Dec 2026) (6:48 AM - 3:00 PM)</h1>
    <p>SLOTS AVAILABLE # <b>48 / 50</b></p>
    <form onsubmit="return false"><mat-select role="combobox"><div class="mat-mdc-select-trigger">Search By</div></mat-select>
    <input placeholder="Search Members"></form><div class="tabs"></div>
    <table><thead><tr>${["Name", "Mobile Number", "ID Proof", "ID Number", "Type", "Action"].map((name) => `<th>${name}</th>`).join("")}</tr></thead>
    <tbody></tbody></table><div class="overlay"></div><div class="record"></div>`;
  const by = document.querySelector("mat-select");
  by.firstElementChild.onclick = () =>
    openList(by, ["Mobile Number", "Driving License", "Aadhaar Card"]);
  document.querySelector("form").append(
    button("Search", () => session("Allocate")),
    button("Cancel", () => session()),
  );
  session();
}

function openList(list, options, chosen = () => {}) {
  const overlay = document.querySelector(".overlay");
  overlay.replaceChildren(
    ...options.map((name) => {
      const option = html(`<mat-option role="option"><span>${name}</span></mat-option>`);
      option.onclick = () => {
        list.firstElementChild.textContent = name;
        list.classList.remove("mat-mdc-select-empty");
        overlay.innerHTML = "";
        chosen(name);
      };
      return option;
    }),
  );
}

function session(open = "Scheduled", justAdded = false) {
  const tabs =
    open === "Allocate" ? ["Allocate"] : ["Scheduled", "Verified", "Vaccinated", "Rejected"];
  const people = (tab) =>
    tab === "Allocate" ? site.child.family : site.status === tab ? [site.child] : [];
  document.querySelector(".tabs").replaceChildren(
    ...tabs.map((tab) => {
      const part = html(
        `<div role="tab"><b>${people(tab).length}</b> <ion-label>${tab}</ion-label></div>`,
      );
      part.onclick = () => {
        if (tab === shown) return; // the real site does not load an open tab again
        shown = tab;
        setTimeout(() => list(tab), site.late);
      };
      return part;
    }),
  );
  const list = (tab) =>
    document.querySelector("tbody").replaceChildren(
      ...people(tab).map((person) => {
        const line =
          html(`<table><tbody><tr><td>${person.name}</td><td>5550019999</td><td>Aadhaar Card</td>
          <td>********${person.id}</td><td>${person.type ?? "Infant"}</td>
          <td><ion-icon class="custom-new-member" role="img"></ion-icon></td></tr></tbody></table>`).querySelector(
            "tr",
          );
        line.querySelector("ion-icon").onclick = () => confirmMobile(person);
        if (tab !== "Allocate")
          line.firstElementChild.onclick = () => setTimeout(() => openRecord(), site.late);
        return line;
      }),
    );
  let shown = open;
  // Right after someone is added, the real site shows the new count but an empty list.
  if (justAdded) document.querySelector("tbody").replaceChildren();
  else list(open);
}

function confirmMobile(person) {
  const alert =
    html(`<ion-alert><div role="alertdialog"><h2 class="alert-title">Confirm Mobile Number</h2>
    <input class="alert-input" type="tel" placeholder="Please Re-enter Mobile Number">
    <button>Cancel</button><button>CONTINUE</button></div></ion-alert>`);
  alert.querySelectorAll("button")[1].onclick = () => {
    if (alert.querySelector("input").value !== "5550019999") return;
    if (person !== site.child) throw new Error("the wrong person was added");
    alert.remove();
    site.status = "Scheduled";
    setTimeout(() => session("Scheduled", true), site.late); // the search closes by itself
  };
  document.body.append(alert);
}

// ---------- The child's record ----------

const PAGES = [
  "app-add-recipient-identification",
  "app-add-recipient-personal-details",
  "app-add-recipient-verified-success",
  "app-select-multi-vaccination-uip",
  "app-vaccinate-member",
  "app-vaccinated-rejected-status",
];

function openRecord() {
  const record = document.querySelector(".record");
  record.innerHTML = `<mat-dialog-container role="dialog"><mat-horizontal-stepper>
    ${PAGES.map((part) => `<div class="mat-horizontal-stepper-content mat-horizontal-stepper-content-inactive"><${part} style="display:block"></${part}></div>`).join("")}
    </mat-horizontal-stepper></mat-dialog-container>`;
  goTo(0);
}

function goTo(page) {
  const steps = [...document.querySelectorAll(".mat-horizontal-stepper-content")];
  steps.forEach((step) => step.classList.add("mat-horizontal-stepper-content-inactive"));
  // Between two pages the real site shows neither for a moment, and then the page without its words.
  setTimeout(() => {
    steps[page].classList.remove("mat-horizontal-stepper-content-inactive");
    setTimeout(() => FILL[page](steps[page].firstElementChild), site.late);
  }, site.late);
}

const closeIcon = () => {
  const icon = html(`<ion-icon class="custom-close" role="img"></ion-icon>`);
  icon.onclick = () => {
    document.querySelector(".record").innerHTML = "";
    session();
  };
  return icon;
};

const FILL = [
  (page) =>
    page.replaceChildren(
      closeIcon(),
      button("Continue", () => goTo(1)),
    ),

  function details(page) {
    page.replaceChildren(
      html(`<ion-col><ion-label>Name</ion-label><ion-text>${site.child.name}</ion-text></ion-col>`),
      html(
        `<ion-col><ion-label>Child Weight Birth In Kg</ion-label><ion-input><input></ion-input></ion-col>`,
      ),
      html(
        `<ion-col><ion-label>PVTG</ion-label><mat-radio-group role="radiogroup"><input type="radio" id="pvtg" checked><label for="pvtg">No</label></mat-radio-group></ion-col>`,
      ),
      html(
        `<ion-col><ion-label>OTP has been sent to mobile number ******9999</ion-label><ion-input-otp><input><input></ion-input-otp><a>skip OTP</a></ion-col>`,
      ),
    );
    page.querySelector("a").onclick = () => setTimeout(statement, site.late);
    const statement = () => {
      const part = html("<ion-col></ion-col>");
      const words =
        "I hereby confirm that the beneficiary did not receive the One Time Password (OTP)";
      const change = (on) => {
        if (!on) return;
        const list = html(
          `<mat-select role="combobox" class="mat-mdc-select-empty"><div class="mat-mdc-select-trigger">Select from the list</div></mat-select>`,
        );
        list.firstElementChild.onclick = () =>
          openList(list, ["Last 4 digits of ID", "Password", "Year Of Birth"], (name) => {
            if (name === "Year Of Birth")
              setTimeout(
                () =>
                  part.append(
                    html(
                      `<ion-col><ion-label>Year of Birth</ion-label><ion-input><input type="tel" class="year"></ion-input></ion-col>`,
                    ),
                  ),
                site.late,
              );
          });
        part.append(html("<ion-label>Select Authentication Type</ion-label>"), list);
      };
      part.append(
        row(tickBox("checkbox", words, { change, words: `<ion-text>${words}</ion-text>` })),
      );
      page.append(part);
    };
    page.append(
      button("Verify & Continue", () => {
        if (page.querySelector(".year")?.value === site.child.born.slice(0, 4)) goTo(2);
      }),
    );
  },

  (page) =>
    page.replaceChildren(
      html(`<div><p>Member Verified Successfully</p><ion-card><ion-text><ion-label>Name</ion-label><ion-text><strong>${site.child.name}</strong></ion-text></ion-text>
        <ion-text><ion-label>Mother / Guardian</ion-label><ion-text><strong>Amita Demo</strong></ion-text></ion-text></ion-card></div>`),
      button("Continue", () => goTo(3)),
    ),

  function vaccination(page) {
    const [y, m, d] = site.child.born.split("-");
    page.replaceChildren(
      closeIcon(),
      html(
        `<ion-accordion><h1><ion-text class="fs-xl">${site.child.name}</ion-text></h1><p><ion-text>Male</ion-text> <ion-text class="pipe">${Number(d)}-${MONTHS[m - 1]}-${y}</ion-text></p></ion-accordion>`,
      ),
      row(tickBox("checkbox", "Tag To Session Site", { change() {} })),
      html(
        `<div><div role="tab">Current Vaccination</div><div role="tab">Previous Vaccination</div><div class="list"></div></div>`,
      ),
      button("Save & Continue", () => {
        // Ticking a vaccine is not enough: the dose inside it must be ticked too.
        const noDose = window.vaccines.some(
          ([name, codes]) =>
            codes.length > 1 && site.ticked[name] && !codes.some((code) => site.ticked[code]),
        );
        if (!noDose) goTo(4);
      }),
    );
    site.ticked = {}; // vaccine or dose -> true, or the date
    const tabs = [...page.querySelectorAll("[role=tab]")];
    tabs.forEach((tab, index) => {
      tab.onclick = () => {
        tabs.forEach((other) => other.setAttribute("aria-selected", other === tab));
        site.tab = index ? "previous" : "current";
        site.ticked = {}; // the real site clears the ticks when the tab is changed
        page.querySelector(".list").innerHTML = "<p>Loading please wait..</p>";
        setTimeout(() => drawVaccines(page), site.late * 3);
      };
    });
    tabs[0].onclick();
  },

  function review(page) {
    const older = site.tab === "previous";
    page.replaceChildren(
      html(`<h1><ion-text class="fs-xl">MEMBER DETAILS</ion-text></h1>`),
      html(
        `<h1><ion-text class="fs-xl">${older ? "Review Previous Vaccination Details" : "Review VACCINATION DETAILS"}</ion-text></h1>`,
      ),
      ...chosenDoses().map(([code, date]) =>
        html(`<ion-grid><ion-col><ion-text class="fs-md">Vaccine Name</ion-text><ion-text class="fs-lg">some vaccine</ion-text></ion-col>
          <ion-col><ion-text class="fs-md">Dose</ion-text><ion-text class="fs-lg">${code}</ion-text></ion-col>
          <ion-col><ion-text class="fs-md">Date of vaccination</ion-text><ion-text class="fs-lg">${dmy(date)}</ion-text></ion-col></ion-grid>`),
      ),
      button(older ? "Submit" : "Vaccinate Member", () => {
        site.done = chosenDoses();
        Object.assign(site.child.saved, Object.fromEntries(site.done));
        if (!older) site.status = "Vaccinated";
        goTo(older ? 3 : 5);
      }),
      button("Reject Member", () => {}),
    );
  },

  (page) =>
    page.replaceChildren(
      closeIcon(),
      html(`<div><p>Member Vaccinated Successfully</p><ion-col><ion-text>Name</ion-text><ion-text>${site.child.name}</ion-text></ion-col>
        ${site.done.map(() => "<ion-col><ion-text>Vaccine Name</ion-text><ion-text>some vaccine</ion-text></ion-col>").join("")}
        ${site.done.map(([code, date]) => `<ion-row><ion-col><ion-text>Vaccine Dose</ion-text><ion-text>${code}</ion-text></ion-col><ion-col><ion-text>Date of vaccination</ion-text><ion-text>${dmy(date)}</ion-text></ion-col></ion-row>`).join("")}</div>`),
    ),
];

// ---------- Vaccines ----------

function chosenDoses() {
  const single = window.vaccines.filter(([, codes]) => codes.length === 1);
  return Object.entries(site.ticked)
    .map(([name, value]) => [single.find(([vaccine]) => vaccine === name)?.[1][0] ?? name, value])
    .filter(([code]) => window.vaccines.some(([, codes]) => codes.includes(code)))
    .map(([code, value]) => [
      code,
      site.tab === "current" ? site.session : value === true ? null : value,
    ]);
}

/** Drawn again after every tick, so she must never keep an old part of the page. */
function drawVaccines(page) {
  const { saved, grey, closed = [] } = site.child;
  const { ticked } = site;
  const again = () => setTimeout(() => drawVaccines(page), site.late / 2);
  const set = (name, on, codes = []) => {
    if (on) ticked[name] = true;
    else for (const gone of [name, ...codes]) delete ticked[gone];
    again();
  };
  const chooseAll = (on) => {
    for (const [name, codes] of window.vaccines) {
      const next = codes.find((code) => !(code in saved));
      if (!on || codes.length === 1 || grey.includes(name) || !next) continue;
      ticked[name] = ticked[next] = true;
    }
    again();
  };
  const list = [];
  if (site.tab === "current") {
    list.push(row(tickBox("checkbox", "Select all doses for which eligible", { change: chooseAll })));
  }
  for (const [name, codes] of window.vaccines) {
    if (site.tab === "current" && codes.length === 1) continue;
    const off = grey.includes(name) || (codes.length === 1 && codes[0] in saved);
    list.push(
      row(
        tickBox("checkbox", name, { on: ticked[name], off, change: (on) => set(name, on, codes) }),
      ),
    );
    if (!ticked[name]) continue;
    if (codes.length === 1) {
      list.push(dateRow(name, again));
      continue;
    }
    const group = html(`<mat-radio-group role="radiogroup"></mat-radio-group>`);
    codes.forEach((code, index) => {
      const before = codes[index - 1];
      const isNext = !before || before in saved;
      if (code in saved) {
        group.append(
          html(
            `<ion-item class="completed"><ion-label>${code}</ion-label><ion-text>${dmy(saved[code])}</ion-text></ion-item>`,
          ),
        );
      } else if (site.tab === "previous") {
        const off = closed.includes(code) || !(isNext || ticked[before]);
        const card = html("<ion-card></ion-card>");
        card.append(
          row(tickBox("checkbox", code, { on: ticked[code], off, change: (on) => set(code, on) })),
        );
        if (ticked[code]) card.append(dateRow(code, again));
        group.append(card);
      } else if (isNext) {
        const item = html("<ion-item></ion-item>");
        item.append(
          tickBox("radio", code, { on: ticked[code], change: () => set(code, true) }),
          html("<ion-text>Eligible</ion-text>"),
        );
        group.append(item);
      }
    });
    list.push(row(group));
  }
  page.querySelector(".list").replaceChildren(...list);
}

function dateRow(name, again) {
  const value = site.ticked[name] === true ? "" : box(site.ticked[name]);
  const line =
    html(`<ion-row><ion-label>Dose Date</ion-label><mat-form-field><input type="text" readonly class="mat-datepicker-input" value="${value}">
    <mat-datepicker-toggle><button aria-label="Open calendar">c</button></mat-datepicker-toggle></mat-form-field></ion-row>`);
  line.querySelector("button").onclick = () =>
    openCalendar((date) => {
      site.ticked[name] = date;
      again();
    });
  return line;
}

/** Opens on the session's month. Months before birth and days after the session are closed. */
function openCalendar(choose) {
  let [year, month] = site.session.split("-").map(Number);
  const overlay = document.querySelector(".overlay");
  const at = () => `${year}-${String(month).padStart(2, "0")}`;
  const move = (by) => {
    month += by;
    if (month < 1) [year, month] = [year - 1, 12];
    if (month > 12) [year, month] = [year + 1, 1];
    draw();
  };
  const draw = () => {
    const days = [...Array(new Date(year, month, 0).getDate())].map((_, index) => {
      const date = `${at()}-${String(index + 1).padStart(2, "0")}`;
      const off = date < site.child.born || date > site.session;
      return `<button class="mat-calendar-body-cell${off ? " mat-calendar-body-disabled" : ""}" data-date="${date}"> ${index + 1} </button>`;
    });
    overlay.innerHTML = `<div class="mat-overlay-transparent-backdrop">.</div><mat-calendar>
      <button class="mat-calendar-period-button" aria-label="Choose month and year"><span>${MONTHS[month - 1]} ${year}</span></button>
      <button class="mat-calendar-previous-button" aria-label="Previous month" ${at() <= site.child.born.slice(0, 7) ? "disabled" : ""}>-</button>
      <button class="mat-calendar-next-button" aria-label="Next month" ${at() >= site.session.slice(0, 7) ? "disabled" : ""}>+</button>${days.join("")}</mat-calendar>`;
    const on = (selector, press) => (overlay.querySelector(selector).onclick = press);
    on(".mat-overlay-transparent-backdrop", () => (overlay.innerHTML = ""));
    on(".mat-calendar-previous-button", () => setTimeout(() => move(-1), 20));
    on(".mat-calendar-next-button", () => setTimeout(() => move(1), 20));
    for (const cell of overlay.querySelectorAll(
      ".mat-calendar-body-cell:not(.mat-calendar-body-disabled)",
    )) {
      cell.onclick = () => {
        overlay.innerHTML = "";
        choose(cell.dataset.date);
      };
    }
  };
  draw();
}
