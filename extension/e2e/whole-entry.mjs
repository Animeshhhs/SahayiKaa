// Loads the real extension in a test browser and finishes whole entries on the practice site.
// The test plays the ANM: it answers the assistant and presses the buttons only she may press.
//
// Needs the app on http://localhost:8000 and `npm run build` first.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";

// Lets the tests answer in place of the server when the extension calls it.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";

const EXTENSION = process.cwd();
const SITE = "http://localhost:8000/mock-uwin/";
const PASSWORD = process.env.DEMO_ANM_PASSWORD ?? "local-anm-demo"; // from .env.example
// "Vaccinated 0" and "Rejected 0" are only tabs, so whole words are matched.
const ONLY_ANM =
  /\b(submit|verify|save|vaccinate|reject|undo|end session|reset)\b/i;
const SHOTS = "e2e/screenshots";
mkdirSync(SHOTS, { recursive: true });

/** A fresh browser with the extension loaded, signed in, with the queue open. */
async function open() {
  const browser = await chromium.launchPersistentContext("", {
    channel: "chromium", // the kind that can load extensions without a window
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  // Clicks made by code are "not trusted". Clicks by a person (or this test) are.
  await browser.addInitScript(() => {
    window.codeClicks = [];
    const note = (event) => {
      const target = event.target.closest?.("button, label");
      if (!event.isTrusted && target) window.codeClicks.push(target.innerText || target.ariaLabel);
    };
    document.addEventListener("click", note, true);
  });
  const page = await browser.newPage();
  await page.goto(SITE);
  await page.getByRole("button", { name: "Open Sahayika" }).click();
  await page.getByLabel("Username").fill("anm.demo");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("in your queue").waitFor();
  return { browser, page };
}

const chat = (page) => page.locator("#sahayika .assistant").allInnerTexts();
const press = (page, name) => page.getByRole("button", { name, exact: true }).click();

/** The first time she needs the ANM for a registered child. Hb and counselling are skipped. */
const askedToVerify = (page) =>
  page.locator("#sahayika .assistant", { hasText: "press Verify & Continue" }).last().waitFor();

/** What the ANM presses in U-WIN when the assistant says it is her turn. */
async function herTurn(page, message) {
  if (message.includes("Were they given")) return press(page, "No, only the card's doses");
  for (const name of ["Verify & Continue", "Save & Continue", "Vaccinate Member", "Submit"]) {
    if (message.includes(`press ${name}`)) return press(page, name);
  }
}

/** Follow the assistant until she says the record is saved, or stops. `replies`: [question, answer]. */
async function play(page, replies) {
  const waiting = [...replies];
  const steps = []; // what the line above the chat has shown
  let seen = (await chat(page)).length;
  const end = Date.now() + 45_000;
  while (Date.now() < end) {
    await page.waitForTimeout(60);
    const mood = await page.locator("#sahayika .mascot").getAttribute("data-mood");
    const messages = await chat(page);
    const step = await page.locator("#sahayika .progress").textContent();
    if (step && step !== steps.at(-1)) steps.push(step);
    const last = messages.at(-1);
    if (mood === "saved" || mood === "needs-help") return { mood, last, steps, unused: waiting };
    if (mood !== "your-turn" || messages.length === seen) continue;
    seen = messages.length;
    const reply = waiting.findIndex(([question]) => last.includes(question));
    if (last.includes("I will register")) await page.screenshot({ path: `${SHOTS}/plan.png` });
    if (reply >= 0) {
      const [[, answer]] = waiting.splice(reply, 1);
      const button = page.locator("#sahayika .options button", { hasText: answer });
      if (await button.count()) await button.first().click();
      else {
        await page.getByLabel("Message").fill(answer);
        await press(page, "Send");
      }
    } else await herTurn(page, last);
  }
  throw new Error(`Took too long. Last messages:\n${(await chat(page)).slice(-4).join("\n")}`);
}

const start = (page, name) =>
  page
    .getByRole("button", { name: `Start ${name}` })
    .last()
    .click();

const NEW_FAMILY = [
  ["Neither of them is in U-WIN", "Yes, start"],
  ["In which year", "1998"],
  ["another village", "No"],
];

const CHILD_ONLY = NEW_FAMILY.filter(([question]) => !/Neither|In which year/.test(question));

/** Everyone from Aarav's family in the practice U-WIN. */
const family = (page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("mock-uwin-v2")).members.filter((member) =>
      ["Lata Demo", "Aarav Demo"].includes(member.name),
    ),
  );

/** Put Aarav's mother in U-WIN before the card is started. */
async function addMother(page, mobile) {
  await page.evaluate((mobile) => {
    const data = JSON.parse(localStorage.getItem("mock-uwin-v2"));
    data.members.push({
      refId: "0000000001099",
      name: "Lata Demo",
      gender: "Female",
      birth: "1998-01-01",
      mobile,
      idType: "Aadhaar Card",
      idNumber: "100000000199",
      type: "Citizen",
      given: {},
    });
    localStorage.setItem("mock-uwin-v2", JSON.stringify(data));
  }, mobile);
  await page.reload();
  await page.getByRole("button", { name: "Open Sahayika" }).click();
  await page.getByText("in your queue").waitFor();
}

async function checkOnlyChildAdded(page, end) {
  assert.equal(end.mood, "saved", end.last);
  assert.match(end.last, /Saved and checked for Aarav Demo: Penta-3/);
  assert.deepEqual(end.unused, []);
  assert.doesNotMatch((await chat(page)).join("\n"), /Filling the mother's|In which year|guardian/);
  assert.deepEqual(end.steps, ["Step 1 of 2: Child", "Step 2 of 2: Vaccines"]);
  const [mother, child, ...others] = await family(page);
  assert.deepEqual([mother.name, child.name, others.length], ["Lata Demo", "Aarav Demo", 0]);
  assert.deepEqual([child.guardian, child.mobile], ["Lata Demo", mother.mobile]);
  assert.equal(child.idNumber, mother.idNumber);
}

/** Give the assistant a photo. Any picture will do, because the reading is pretend. */
async function addPhoto(page) {
  const picture = await page.screenshot();
  await page
    .locator("#sahayika input[type=file]")
    .setInputFiles({ name: "card.png", mimeType: "image/png", buffer: picture });
}
const review = (page) => page.locator("#sahayika .review");

/** The extension must never press a button that only the ANM may press. */
async function checkClicks(page) {
  const clicks = await page.evaluate(() => window.codeClicks);
  assert.ok(clicks.length > 0, "the click record is empty, so it proves nothing");
  assert.deepEqual(
    clicks.filter((label) => ONLY_ANM.test(label)),
    [],
  );
  return clicks.length;
}

const tests = {
  "a photo is read, corrected by the ANM and saved": async (page) => {
    const sent = []; // what the server gets when the card is done
    page.context().on("request", (request) => {
      if (request.url().endsWith("/cards/done")) sent.push(request.postDataJSON());
    });
    await addPhoto(page);
    await page.getByText("They are NOT from your photo").waitFor(); // needs an empty AI key
    await review(page).waitFor();
    assert.match(await review(page).innerText(), /ends in 0188/);
    assert.ok(!(await review(page).innerText()).includes("100000000188"));
    await page.screenshot({ path: `${SHOTS}/review.png` });
    await page.getByRole("button", { name: "Show card photo 1 large" }).click();
    await page.getByRole("button", { name: "Close the large photo" }).click();

    // One date could not be read, so the card must not start yet.
    await press(page, "All correct, start");
    assert.ok(await review(page).isVisible());
    await page.getByText("Please correct what is marked").waitFor();
    // An unusual Aadhaar number only gets a hint. She approves it, and it is used.
    await press(page, "Fix something");
    await page.getByLabel("Mother's Aadhaar").fill("400000000000");
    await page.getByText("Check again if you think something is wrong.").waitFor();
    const now = await page.evaluate(() => new Date().toLocaleDateString("en-GB"));
    // The card has short years, such as 28/07/26. She sees the whole year, also in what she types.
    const year = now.slice(-4);
    assert.match(await page.getByLabel("BCG", { exact: true }).inputValue(), /^\d\d\/\d\d\/20\d\d$/);
    const penta = page.getByLabel("Penta-2", { exact: true });
    await penta.fill(now.replace(year, year.slice(2)));
    await penta.blur();
    assert.equal(await penta.inputValue(), now);
    assert.ok(!(await page.getByText("Please correct what is marked").isVisible()));
    await press(page, "All correct, start");

    const end = await play(page, [
      ["Neither of them is in U-WIN", "Yes, start"],
      ["In which year", "1999"],
      ["another village", "No"],
      ["Which village", ""], // "" presses the first name in U-WIN's own list
      ["Who is the ASHA", ""],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /Saved and checked for Meera Demo/);
    for (const dose of ["OPV-2", "RVV-2", "Penta-2"]) assert.ok(end.last.includes(dose), end.last);
    assert.deepEqual(end.unused, []);
    assert.ok(!(await page.locator("#sahayika .log").innerText()).includes("400000000000"));

    // The server is told a moment after she sees "saved".
    for (let i = 0; i < 50 && !sent.length; i++) await page.waitForTimeout(100);
    assert.equal(sent.at(-1).aadhaar, "400000000000"); // for her Google Sheet

    await checkClicks(page); // now, because a refresh clears the click record

    // A refresh does not lose the card, or its "done" mark.
    await page.reload();
    await page.getByRole("button", { name: "Open Sahayika" }).click();
    await page.getByRole("button", { name: "Check again Meera Demo" }).waitFor();
    await start(page, "Rohan Kumar");
    await askedToVerify(page);
  },

  "bulk upload: a photo checked on the website is filled by the assistant": async (page) => {
    const site = await page.context().newPage(); // the ANM is already signed in here too
    const errors = [];
    site.on("pageerror", (error) => errors.push(error.message));
    await site.goto(SITE.replace("mock-uwin/", ""));
    const picture = await page.screenshot();
    const photo = (name) => ({ name, mimeType: "image/png", buffer: picture });
    const choose = (...names) =>
      site.locator("input[type=file]").setInputFiles(names.map((name) => photo(name)));
    await choose("a.png", "b.png", "c.png");
    await site.getByRole("button", { name: "Same child as 1" }).click();
    await site.screenshot({ path: `${SHOTS}/bulk-chosen.png`, fullPage: true });

    // Sending is slow and the second card fails. She adds another photo in the meantime.
    let sends = 0;
    await site.route("**/api/anm/uploads", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      sends += 1;
      await new Promise((done) => setTimeout(done, 700));
      if (sends !== 2) return route.continue();
      return route.fulfill({ status: 503, json: { detail: "The server is busy." } });
    });
    await site.getByRole("button", { name: "Read 2 card(s)" }).click();
    await site.getByRole("button", { name: "Sending…" }).waitFor();
    await choose("d.png");
    await site.getByText("The server is busy.").waitFor();
    const waiting = site.locator(".photos img");
    assert.deepEqual(await waiting.evaluateAll((all) => all.map((img) => img.alt)), ["c.png", "d.png"]);
    await press(site.getByLabel("Child 2"), "Remove");
    await site.getByRole("button", { name: "Read 1 card(s)" }).click();
    const toCheck = site.getByRole("button", { name: "Check", exact: true });
    await toCheck.nth(1).waitFor();

    // The first card has the two joined photos. One date is unread, so it cannot be saved yet.
    await toCheck.first().click();
    await site.getByRole("button", { name: "Show card photo 2 large" }).waitFor();
    await site.getByText("They are NOT from your photo").waitFor();
    await press(site, "All correct, save");
    const now = await site.evaluate(() => new Date().toLocaleDateString("en-GB"));
    await site.getByLabel("Penta-2", { exact: true }).fill(now);
    await site.screenshot({ path: `${SHOTS}/bulk-check.png`, fullPage: true });
    const saves = [];
    site.on("request", (request) => request.url().endsWith("/approve") && saves.push(request));
    // A slow server, and she presses twice. The card is sent only once.
    await site.route("**/approve", async (route) => {
      await new Promise((done) => setTimeout(done, 500));
      await route.continue();
    });
    await site.getByRole("button", { name: "All correct, save" }).dblclick();

    // The next card opens by itself. She leaves it and removes it.
    await site
      .getByRole("button", { name: "Show card photo 2 large" })
      .waitFor({ state: "detached" });
    assert.equal(saves.length, 1);
    assert.equal(await site.getByText("This card is gone").count(), 0);
    await press(site, "Cancel");
    await site.getByText("Ready", { exact: true }).waitFor();
    await site.screenshot({ path: `${SHOTS}/bulk-ready.png`, fullPage: true });
    await press(site, "Remove");
    await site.getByText("No cards to check.").waitFor();

    // The assistant finds the card and fills it.
    await page.bringToFront();
    await page.reload();
    await page.getByRole("button", { name: "Open Sahayika" }).click();
    await start(page, "Meera Demo");
    const end = await play(page, [
      ["Neither of them is in U-WIN", "Yes, start"],
      ["In which year", "1999"],
      ["another village", "Yes"],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /Saved and checked for Meera Demo/);
    assert.deepEqual(end.unused, []);

    // The website shows it as done, and the assistant does not offer it again.
    await site.getByText("Saved in U-WIN").waitFor();
    const queue = await page.evaluate(() => fetch("/api/anm/cards").then((r) => r.json()));
    assert.ok(!queue.some((item) => item.on_server));
    await press(site, "Remove from list");
    await site.getByText("Checked cards appear here.").waitFor();
    assert.deepEqual(errors, []);
  },

  "the chat understands sentences, and starts only the right card": async (page) => {
    // The test answers in place of the server's AI. The agents have their own tests in Python.
    const asked = [];
    const answers = [
      { reply: "Which one?", options: ["Rohan Kumar", "Pooja Kumari"] },
      {
        reply: "Please check the details.",
        draft: {
          child_name: "Kiran Demo",
          phone: "5550010066",
          doses: [{ dose: "Penta-1", date: "01/12/2026" }],
        },
      },
      null, // the last one goes to the real server, which needs no AI for a clear name
    ];
    await page.context().route("**/api/anm/chat", (route) => {
      asked.push(route.request().postDataJSON());
      const answer = answers.shift();
      if (!answer) return route.continue();
      return route.fulfill({ json: { options: [], start_card: "", draft: null, ...answer } });
    });
    const type = async (text) => {
      await page.getByLabel("Message").fill(text);
      await press(page, "Send");
    };

    await type("fill Kumar's card, 1000 0000 0102");
    await page.locator("#sahayika .options button", { hasText: "Rohan Kumar" }).waitFor();
    assert.ok(!JSON.stringify(asked[0]).includes("0102"), "an Aadhaar number left the browser");
    assert.ok(!("aadhaar" in asked[0].cards[0]));

    await type("Kiran Demo 5550010066 Penta-1 on 01/12/2026");
    await review(page).waitFor();
    assert.equal(asked[1].history.length, 2);
    await page.screenshot({ path: `${SHOTS}/typed-entry.png` });
    await press(page, "Cancel");

    await type("fill Rohan Kumar's card");
    const end = await play(page, [
      ["Which one", "Rohan"],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /Saved and checked for Rohan Kumar/);
    assert.equal(asked.length, 3); // answers during the work never go to the agents
  },

  "another ANM on the same Chrome does not see the uploaded cards": async (page) => {
    await start(page, "Rohan Kumar"); // so the uploaded card only waits in the queue
    await addPhoto(page);
    await review(page).waitFor();
    const now = await page.evaluate(() => new Date().toLocaleDateString("en-GB"));
    await page.getByLabel("Penta-2", { exact: true }).fill(now);
    await press(page, "All correct, start");
    await page.getByText("Added to your queue").waitFor();
    await checkClicks(page);
    const open = () => page.getByRole("button", { name: "Open Sahayika" }).click();
    const uploaded = page.getByRole("button", { name: "Start Meera Demo" });
    await page.reload();
    await open();
    await uploaded.waitFor(); // the same ANM still has it

    // Another ANM signs in on the website while this tab stays open.
    await page.context().route("**/api/me", (route) =>
      route.fulfill({ json: { id: 999, full_name: "Second ANM", role: "anm", area: "Other" } }),
    );
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.getByText("Namaste, Second ANM").waitFor();
    assert.equal(await uploaded.count(), 0);
    assert.ok(!(await page.locator("#sahayika .log").innerText()).includes("Meera"));

    // The cards are deleted, not only hidden.
    await page.context().unroute("**/api/me");
    await page.reload();
    await open();
    await page.getByText("Namaste, Demo ANM").waitFor();
    await page.getByRole("button", { name: "Start Rohan Kumar" }).waitFor();
    assert.equal(await uploaded.count(), 0);
    await start(page, "Rohan Kumar");
    await page.getByText("Starting Rohan").waitFor();
    await page.waitForFunction(() => window.codeClicks.length > 0);
  },

  "a saved card reaches the ASHA, who sends an SMS and saves a visit": async (page) => {
    await page.getByLabel("Message").fill("fill Rohan Kumar's card");
    await press(page, "Send");
    const end = await play(page, [
      ["Which one", "Rohan"],
    ]);
    assert.equal(end.mood, "saved", end.last);

    const site = await page.context().newPage();
    await site.goto(SITE.replace("mock-uwin/", ""));
    await press(site, "Log out");
    await site.getByLabel("Username").fill("asha.demo");
    await site.getByLabel("Password").fill(process.env.DEMO_ASHA_PASSWORD ?? "local-asha-demo");
    await site.getByRole("button", { name: /^(Sign|Log) in$/ }).click();
    const line = (name) => site.locator(".lines > li", { hasText: name });
    await line("Rohan Kumar").waitFor(); // he was not in her list before the ANM saved him
    // His older doses were in U-WIN but not on this card, so they must not look overdue.
    assert.doesNotMatch(await line("Rohan Kumar").innerText(), /overdue|BCG|Penta-1/i);

    const anaya = line("Anaya Demo");
    await press(anaya, "SMS");
    assert.match(await anaya.getByLabel("SMS for Anaya Demo").inputValue(), /Penta-2/);
    await site.screenshot({ path: `${SHOTS}/asha.png`, fullPage: true });
    await press(anaya, "Send practice SMS");
    await site.getByText("No real SMS was sent").waitFor();
    await press(anaya, "SMS");
    await press(anaya, "Send practice SMS");
    await site.getByText("already got a message today").waitFor();
    await press(anaya, "Cancel");

    await press(anaya, "Visit");
    await anaya.getByLabel("Visit to Anaya Demo").selectOption("not_home");
    await press(anaya, "Save visit");
    await anaya.getByText("Nobody at home").waitFor();

    await site.getByLabel("Message").fill("Who is overdue?");
    await press(site, "Ask");
    await site.getByText("The chat AI is not set up").waitFor(); // the tests have no key
  },

  "a saved entry is added to the Google Sheet only after her tap": async (page) => {
    await page.getByLabel("Message").fill("fill Rohan Kumar's card");
    await press(page, "Send");
    const end = await play(page, [
      ["Which one", "Rohan"],
    ]);
    assert.equal(end.mood, "saved", end.last);

    // The entry is real. Only Google is pretended here, by changing the server's answers.
    const site = await page.context().newPage();
    let connected = false;
    let added = 0;
    const calls = [];
    await site.route("**/api/anm/sheets**", async (route) => {
      const answer = await (await route.fetch()).json();
      answer.set_up = true;
      answer.sheet_url = connected ? "https://docs.google.com/spreadsheets/d/pretend" : "";
      const his = answer.rows.find((row) => row.name === "Rohan Kumar");
      if (added > 1) his.added_at = "2026-12-31T10:00:00Z";
      return route.fulfill({ json: answer });
    });
    await site.route("**/api/anm/sheets/connect", (route) => {
      calls.push(route.request().postDataJSON());
      connected = true;
      return route.fulfill({ status: 204 });
    });
    await site.route("**/api/anm/sheets/rows/*", (route) => {
      added += 1; // the first try fails
      if (added > 1) return route.fulfill({ status: 204 });
      return route.fulfill({ status: 503, json: { detail: "Google is not answering." } });
    });

    await site.goto(SITE.replace("mock-uwin/", "?code=once&state=ours"));
    await site.getByText("Open your Sheet").waitFor();
    assert.deepEqual(calls, [{ code: "once", state: "ours" }]);
    assert.ok(!site.url().includes("code"), "the code must not stay in the address");
    const line = site.locator(".lines > li", { hasText: "Rohan Kumar" }).last();
    await line.getByText(/OPV-2 \(.+RVV-2 \(.+Penta-2 \(/).waitFor(); // the exact row, before her tap
    assert.equal(added, 0);
    await press(line, "Add to Sheet");
    await site.getByText("Google is not answering.").waitFor();
    await press(line, "Try again");
    await line.getByText("Added", { exact: true }).waitFor();
    assert.equal(added, 2);
    await site.screenshot({ path: `${SHOTS}/sheet.png`, fullPage: true });
  },

  "the backup AI is offered when the first AI fails or is slow": async (page) => {
    // The test answers in place of the server, as if Google was busy or slow. No AI is used.
    let answer = "busy";
    const asked = [];
    await page.context().route("**/api/anm/read-card", (route) => {
      asked.push(route.request().postDataJSON().backup);
      return route.continue();
    });
    await page.context().route("**/api/anm/read-card/result", (route) => {
      if (asked.at(-1)) return route.continue(); // the backup works
      if (answer === "slow") return route.fulfill({ json: null }); // still reading
      return route.fulfill({ status: 503, json: { detail: "Google's AI is busy." } });
    });
    const warning = page.getByText("Read by the backup AI, please check carefully");

    await addPhoto(page);
    await page.getByText("Google's AI is busy.").waitFor();
    await press(page, "Use backup AI");
    await warning.waitFor();
    await page.screenshot({ path: `${SHOTS}/backup.png` });
    await press(page, "Cancel");

    answer = "slow";
    await addPhoto(page);
    await page.getByText("Google's AI is slow today.").waitFor({ timeout: 32_000 });
    assert.deepEqual(asked, [false, true, false]); // never by itself
    await press(page, "Use backup AI");
    await warning.waitFor();
    assert.equal(await review(page).count(), 1);
    assert.deepEqual(asked, [false, true, false, true]);
    await press(page, "Cancel");

    // The same button on the website.
    const site = await page.context().newPage();
    await site.goto(SITE.replace("mock-uwin/", ""));
    const line = { id: "x", status: "failed", error: "Google's AI is busy.", child_name: "" };
    await site.route("**/api/anm/uploads", (route) => route.fulfill({ json: [line] }));
    const retry = site.waitForRequest("**/api/anm/uploads/x/retry");
    await press(site, "Use backup AI");
    assert.deepEqual((await retry).postDataJSON(), { backup: true });
    await site.close();
  },

  "a photo can be cancelled, and a failed reading can be typed by hand": async (page) => {
    await addPhoto(page);
    await page.locator("#sahayika .review").getByRole("button", { name: "Cancel" }).click();
    assert.equal(await review(page).count(), 0);
    assert.equal(await page.getByText("Meera Demo").count(), 0);

    await page.locator("#sahayika input[type=file]").setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not a photo"),
    });
    await page.getByText('I cannot open "notes.txt"').waitFor();

    await page.context().clearCookies(); // the server now refuses to read it
    await addPhoto(page);
    await page.getByText("You can type the details yourself").waitFor();
    await page.getByLabel("Phone", { exact: true }).waitFor();
    await page.context().clearCookies();
    await start(page, "Rohan Kumar"); // refused too, so nothing is filled
    await page.locator("#sahayika .assistant", { hasText: "sign in" }).last().waitFor();
    await page.getByRole("button", { name: "Continue", exact: true }).waitFor();
  },

  "a new family is registered, and the same card does not add anything twice": async (page) => {
    await start(page, "Aarav Demo");
    const first = await play(page, NEW_FAMILY);
    assert.equal(first.mood, "saved", first.last);
    assert.match(first.last, /Saved and checked for Aarav Demo: Penta-3/);
    assert.deepEqual(first.unused, []); // every question in NEW_FAMILY was asked, and no other
    assert.deepEqual(first.steps, [
      "Step 1 of 3: Mother",
      "Step 2 of 3: Child",
      "Step 3 of 3: Vaccines",
    ]);
    await page.screenshot({ path: `${SHOTS}/new-family-saved.png` });
    // The mother got the card's Aadhaar number and her own birth year, not the child's.
    const [mother] = await family(page);
    assert.deepEqual([mother.idNumber, mother.birth], ["100000000199", "1998-01-01"]);
    assert.ok(!(await page.locator("#sahayika .log").innerText()).includes("100000000199"));

    const saved = await page.evaluate(() => localStorage.getItem("mock-uwin-v2"));
    await page.getByRole("button", { name: "Check again Aarav Demo" }).last().click();
    const again = await play(page, []); // one child has this name, so she is not asked
    assert.equal(again.mood, "needs-help", again.last);
    assert.match(again.last, /already/i);
    assert.equal(await page.evaluate(() => localStorage.getItem("mock-uwin-v2")), saved);
  },

  "only the mother is registered, so only the child is added": async (page) => {
    await addMother(page, "5550010099");
    await start(page, "Aarav Demo");
    const end = await play(page, [["Only the mother is in U-WIN", "Yes, start"], ...CHILD_ONLY]);
    await checkOnlyChildAdded(page, end);
  },

  "a mother found by Aadhaar with another number is not registered again": async (page) => {
    await addMother(page, "5550010098");
    await start(page, "Aarav Demo");
    const end = await play(page, [
      ["Which number should I search", "5550010099"],
      ["Shall I look for the child there", "5550010098"],
      ["Only the mother is in U-WIN", "Yes, start"],
      ...CHILD_ONLY,
    ]);
    await checkOnlyChildAdded(page, end);
  },

  "a returning child spelled differently is found and saved": async (page) => {
    await start(page, "Pooja Kumari");
    const end = await play(page, [
      ["Is this the child", "Puja"],
      ["The card says Pooja", "Yes, same child"],
      ["another village", "Yes"],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /DPT Booster-1/);
  },

  "she presses Continue first, and all eligible doses were given": async (page) => {
    // The ANM is faster than the assistant: the page moves on while the rules are still thinking.
    let faster = false;
    await page.context().route("**/api/anm/next-step", async (route) => {
      if (route.request().postDataJSON().screen.page === "verified" && !faster) {
        faster = true;
        await press(page, "Continue ›");
      }
      return route.continue();
    });
    await start(page, "Rohan Kumar");
    const end = await play(page, [["Were they given", "Yes, all were given"]]);
    assert.ok(faster);
    assert.equal(end.mood, "saved", end.last);
    assert.deepEqual(end.unused, []);
    assert.ok((await chat(page)).some((line) => line.includes("Ticking all eligible doses")));
    const clicks = await page.evaluate(() => window.codeClicks);
    assert.ok(clicks.includes("Select all doses for which eligible"));
  },

  "the twin with the name on the card is taken without a question": async (page) => {
    await start(page, "Rohan Kumar");
    const end = await play(page, []);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /Saved and checked for Rohan Kumar/);
    assert.ok((await chat(page)).some((line) => line.includes("I found Rohan Kumar")));
    assert.deepEqual(end.unused, []);
  },

  "a wrong dose ticked by hand is caught before it is saved": async (page) => {
    await start(page, "Rohan Kumar");
    await askedToVerify(page);
    // The box is ticked for her. If she takes the tick away, it is not put back.
    const box = page.getByText("I hereby confirm");
    await box.click();
    await page.locator("#sahayika .assistant", { hasText: "You unticked the OTP box" }).waitFor();
    await page.waitForTimeout(1000);
    assert.equal(await page.getByRole("checkbox", { name: "I hereby confirm" }).isChecked(), false);
    await box.click();
    await page
      .locator("#sahayika .assistant", { hasText: "I ticked that the OTP was not received" })
      .nth(1)
      .waitFor();
    await press(page, "Verify & Continue");
    await press(page, "No, only the card's doses");
    await page.locator("#sahayika .assistant", { hasText: "check the doses of" }).waitFor();
    await page.locator("aside label", { hasText: "Pneumococcal" }).click();
    await page.locator("aside .dose label", { hasText: "PCV-2" }).click();
    await press(page, "Save & Continue");
    await page
      .locator("#sahayika .assistant", { hasText: "Do not press Vaccinate Member" })
      .waitFor();
  },

  "she can be dragged anywhere, and stays there": async (page) => {
    const assistant = page.locator("#sahayika .mascot");
    const chatBox = page.locator("#sahayika section");
    const drag = async (from, x, y) => {
      const box = await from.boundingBox();
      await page.mouse.move(box.x + 48, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 12 });
      await page.mouse.up();
    };
    const onScreen = async (box) =>
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1280 && box.y + box.height <= 800);

    const before = await assistant.boundingBox();
    await drag(assistant, 1150, 150); // left to right
    const right = await assistant.boundingBox();
    assert.ok(right.x > before.x + 900 && right.y < before.y - 400);
    assert.ok(await chatBox.isVisible(), "dragging must not close the chat");
    await onScreen(await chatBox.boundingBox());
    await page.screenshot({ path: `${SHOTS}/dragged.png` });

    await drag(page.locator("#sahayika header"), 640, 400); // by the chat's title bar
    assert.notDeepEqual(await assistant.boundingBox(), right);
    await drag(assistant, 1279, 1); // into the corner
    await onScreen(await assistant.boundingBox());

    const last = await assistant.boundingBox();
    await assistant.click(); // a plain click still closes and opens the chat
    assert.ok(!(await chatBox.isVisible()));
    await page.reload();
    await assistant.waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await assistant.boundingBox(), last);
    await assistant.click();
    await page.getByText("in your queue").waitFor();
    await start(page, "Rohan Kumar"); // and she still works from there
    await askedToVerify(page);
  },

  "the page checker only looks: no clicks, no typing, no names": async (page) => {
    const code = readFileSync("dist/live.js", "utf8");
    const forbidden = [
      /\.click\(/,
      /\.value\b/,
      /dispatchEvent/,
      /\bfetch\(/,
      /sendMessage/,
      /XMLHttp/,
    ];
    for (const word of forbidden) assert.doesNotMatch(code, word);

    // The practice site answers at the live address, so the real one is never contacted.
    const live = "https://uwinvaccinator.mohfw.gov.in";
    const asked = [];
    const context = page.context();
    await context.route(`${live}/**`, async (route) => {
      const url = route.request().url();
      asked.push(url);
      const answer = await context.request.get(url.replace(live, new URL(SITE).origin));
      return route.fulfill({ response: answer });
    });
    const site = await context.newPage();
    await site.goto(`${live}/mock-uwin/`);
    // Chrome loads only the assistant here. The checker is a tool for us, so the test adds it.
    const box = site.locator("#sahayika-look");
    assert.equal(await box.count(), 0);
    await site.locator("#sahayika").waitFor({ state: "attached" });
    await site.addScriptTag({ path: "dist/live.js" });

    /** Press "Check this page" and make sure that nothing on the page changed. */
    const checkPage = async () => {
      const look = () => site.evaluate(() => document.querySelector("#root").innerHTML);
      const before = [await look(), asked.length];
      await box.getByRole("button", { name: "Check this page" }).click();
      assert.deepEqual([await look(), asked.length], before);
      return box.locator("pre").innerText();
    };
    await checkPage();
    await site.locator(".session-card").click();
    await checkPage();
    await site.getByRole("combobox", { name: "Search By" }).click();
    await site.getByRole("option", { name: "Mobile Number" }).click();
    await site.getByLabel("Search Members").fill("5550010002");
    await site.getByRole("button", { name: "Search", exact: true }).click();
    await site.getByText("Rohan Kumar").first().waitFor();
    // Parts built like the real site's: an icon beside the words, and a name inside a tab.
    await site.evaluate(() => {
      const parts = document.createElement("div");
      parts.innerHTML =
        "<ion-button><i></i> Save &amp; Continue </ion-button>" +
        "<div role='tab'>Scheduled <b>Rekha Devi 5550010002</b></div><a>पूजा कुमारी</a>" +
        "<app-test><ion-card><b>OPV-1</b><i>Rekha Devi</i><u>12-Jan-2026</u>" +
        "<input value='100000000101' placeholder='Full Name'></ion-card></app-test>";
      document.body.append(parts);
    });
    const report = await checkPage();
    await site.screenshot({ path: `${SHOTS}/live-look.png` });

    // She can drag it away from U-WIN's buttons, and shrink it without losing the report.
    const bar = box.locator(".bar");
    const place = () => box.locator(".box").boundingBox();
    const drag = async (x, y) => {
      const from = await bar.boundingBox();
      await site.mouse.move(from.x + 20, from.y + 10);
      await site.mouse.down();
      await site.mouse.move(x, y, { steps: 5 });
      await site.mouse.up();
    };
    await drag(120, 60);
    assert.ok((await place()).x < 150 && (await place()).y < 100, "it did not move");
    await site.mouse.move(600, 400); // it stays where she left it
    assert.ok((await place()).x < 150);
    await box.getByRole("button", { name: "Hide" }).click();
    assert.ok((await place()).height < 70);
    await drag(5000, 5000); // never off the screen
    await box.getByRole("button", { name: "Show" }).click();
    const end = await place();
    assert.ok(end.x + end.width <= 1280 && end.y + end.height <= 800, JSON.stringify(end));
    assert.equal(await box.locator("pre").innerText(), report);

    assert.match(report, /READY[^]+Save & Continue \(button, ion-button, a\)[^]+HERE, BUT/);
    assert.match(report, /"Scheduled … #"/);
    assert.match(report, /b "OPV-1"\n +i "…"\n +u "#-#-#"\n +input\[type=text\] "Full Name"/);
    assert.match(report, /Search By \(\[role=combobox\]\)/);
    assert.doesNotMatch(report, /Rohan|Rohit|Kumar|Rekha|Devi|पूजा|\d{4}/);
    assert.deepEqual(await site.evaluate(() => window.codeClicks), []);
  },

  "on the real site she warns the ANM, and offers no made-up cards": async (page) => {
    // The practice site answers at the live address, so the real one is never contacted.
    const live = "https://uwinvaccinator.mohfw.gov.in";
    const context = page.context();
    await context.route(`${live}/**`, async (route) => {
      const url = route.request().url().replace(live, new URL(SITE).origin);
      return route.fulfill({ response: await context.request.get(url) });
    });
    const site = await context.newPage();
    await site.goto(`${live}/mock-uwin/`);
    await site.getByRole("button", { name: "Open Sahayika" }).click();
    await site.getByText("This is the REAL U-WIN").waitFor();
    assert.equal(await site.getByRole("button", { name: /^Start / }).count(), 0);
    await site.screenshot({ path: `${SHOTS}/live-start.png` });
    assert.deepEqual(await site.evaluate(() => window.codeClicks), []);
  },

  "Stop works, and an Aadhaar number typed in the chat is hidden": async (page) => {
    await start(page, "Rohan Kumar");
    await askedToVerify(page);
    await page.screenshot({ path: `${SHOTS}/question.png` });
    await page.getByLabel("Message").fill("1000 0000 0102");
    await press(page, "Send");
    await page.locator("#sahayika .you", { hasText: "[ID hidden]" }).waitFor();
    assert.ok(!(await page.locator("#sahayika .log").innerText()).includes("0000 0102"));
    await press(page, "Stop");
    await page.locator("#sahayika .assistant", { hasText: "Stopped." }).waitFor();
    const before = await page.evaluate(() => window.codeClicks.length);
    await page.waitForTimeout(1000);
    assert.equal(await page.evaluate(() => window.codeClicks.length), before);
  },
};

async function run([name, test]) {
  const { browser, page } = await open();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await test(page);
    // Nothing is filled in these three tests, so they have no clicks.
    const clicks = /cancelled|backup|only looks|real site/.test(name) ? 0 : await checkClicks(page);
    assert.deepEqual(errors, []);
    console.log(`✔ ${name} (${clicks} clicks by the extension, none of them hers)`);
    return true;
  } catch (error) {
    console.log(`✖ ${name}\n${error.message}`);
    const picture = `${SHOTS}/failed-${Object.keys(tests).indexOf(name)}.png`;
    await page.screenshot({ path: picture, timeout: 5000 }).catch(() => {}); // the page may be gone
    return false;
  } finally {
    await browser.close();
  }
}

// Each test has its own browser, so two can run at the same time.
// To run only some: npm run e2e -- twin
const wanted = Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ""));
const results = [];
for (let i = 0; i < wanted.length; i += 2) {
  results.push(...(await Promise.all(wanted.slice(i, i + 2).map(run))));
}
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1);
