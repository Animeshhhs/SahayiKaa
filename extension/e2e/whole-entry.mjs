// Loads the real extension in a test browser and finishes whole entries on the practice site.
// The test plays the ANM: it answers the assistant and presses the buttons only she may press.
//
// Needs the app on http://localhost:8000 and `npm run build` first.

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const EXTENSION = process.cwd();
const SITE = "http://localhost:8000/mock-uwin/";
const PASSWORD = process.env.DEMO_ANM_PASSWORD ?? "local-anm-demo"; // from .env.example
// "Vaccinated 0" and "Rejected 0" are only tabs, so whole words are matched.
const ONLY_ANM =
  /\b(submit|verify|save|vaccinate|reject|undo|end session|reset|hereby confirm|select all)\b/i;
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

/** What the ANM presses in U-WIN when the assistant says it is her turn. */
async function herTurn(page, message) {
  if (message.includes("OTP statement")) return page.getByText("I hereby confirm").click();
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
  ["PVTG", "No"],
  ["counselling", "Yes"],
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

const tests = {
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
    const again = await play(page, [["Is this the child", "Aarav Demo"]]);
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
      ["counselling", "Yes"],
      ["another village", "Yes"],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /DPT Booster-1/);
  },

  "the wrong twin is questioned and the right one is saved": async (page) => {
    await start(page, "Rohan Kumar");
    const end = await play(page, [
      ["Which one", "Rohit"],
      ["not a twin", "No, choose again"],
      ["Which one", "Rohan"],
      ["counselling", "Yes"],
    ]);
    assert.equal(end.mood, "saved", end.last);
    assert.match(end.last, /Saved and checked for Rohan Kumar/);
    assert.deepEqual(end.unused, []);
  },

  "a wrong dose ticked by hand is caught before it is saved": async (page) => {
    await start(page, "Rohan Kumar");
    await page.locator("#sahayika .options button", { hasText: "Rohan" }).click();
    await page.locator("#sahayika .options button", { hasText: "Yes" }).click();
    await page.getByText("I hereby confirm").click();
    await page.locator("#sahayika .assistant", { hasText: "press Verify & Continue" }).waitFor();
    await press(page, "Verify & Continue");
    await page.locator("#sahayika .assistant", { hasText: "check today's doses" }).waitFor();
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
    await page.locator("#sahayika .options button").first().waitFor();
  },

  "Stop works, and an Aadhaar number typed in the chat is hidden": async (page) => {
    await start(page, "Rohan Kumar");
    await page.locator("#sahayika .options button").first().waitFor();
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
    const clicks = await page.evaluate(() => window.codeClicks);
    assert.ok(clicks.length > 0, "the click record is empty, so it proves nothing");
    assert.deepEqual(
      clicks.filter((label) => ONLY_ANM.test(label)),
      [],
    );
    assert.deepEqual(errors, []);
    console.log(`✔ ${name} (${clicks.length} clicks by the extension, none of them hers)`);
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
