// Whole entries on a made-up copy of the real U-WIN pages (e2e/real-site.js), for several children.
// The assistant's real loop, eyes and hands run here, with the real rules from the backend.
// The test plays the ANM. The real site is never contacted.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { build } from "esbuild";
import { chromium } from "playwright";

const venv = ["../backend/.venv/Scripts/python.exe", "../backend/.venv/bin/python"].find(
  existsSync,
);
const rules = spawn(process.env.PYTHON ?? venv ?? "python", ["e2e/rules_server.py"], {
  stdio: ["pipe", "pipe", "inherit"],
  env: { ...process.env, PYTHONUTF8: "1" },
});
const waiting = [];
createInterface({ input: rules.stdout }).on("line", (line) => waiting.shift()(JSON.parse(line)));
const ask = (question) =>
  new Promise((done) => {
    waiting.push(done);
    rules.stdin.write(`${JSON.stringify(question)}\n`);
  });

const bundle = await build({
  stdin: {
    contents: `export * from "./src/work.ts"; export * from "./e2e/real-site.js";`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "agent",
  plugins: [
    {
      name: "ask the rules without a server",
      setup(build) {
        build.onLoad({ filter: /src[\\/]server\.ts$/ }, () => ({
          contents:
            "export const nextStep = (...question) => window.ask(question);" +
            "export const giveOrder = (text, work, session_date) => window.order({ text, work, session_date });",
        }));
      },
    },
  ],
});

const SESSION = "2026-12-30";
const MOTHER = { name: "Amita Demo", id: "0101", type: "Citizen" };
const card = (more) => ({
  kind: "child",
  child_name: "Kiran Demo",
  birth_date: "2026-01-05",
  gender: "Male",
  mother_name: "Amita Demo",
  phone: "5550019999",
  has_aadhaar: true,
  village: "",
  asha: "",
  ...more,
});
const child = (more) => ({
  name: "Kiran Demo",
  id: "0101",
  born: "2026-01-05",
  saved: {},
  grey: [],
  ...more,
});

const TESTS = {
  "first name only on the card, a missing old dose, and this session's doses": {
    child: child({
      name: "Kiran Kumar Demo",
      grey: ["Bacillus Calmette Guerin (BCG)", "Pentavalent", "Rotavirus(RVV)"],
      saved: {
        "OPV-1": "2026-02-20",
        "OPV-2": "2026-03-25",
        "OPV-3": "2026-04-30",
        "PCV-1": "2026-02-20",
      },
    }),
    card: card({
      child_name: "Kiran",
      doses: {
        BCG: "2026-01-05",
        "OPV-1": "2026-02-20",
        "OPV-2": "2026-03-25",
        "Penta-1": "2026-02-20",
        "PCV-2": "2026-05-03",
        "MR-1": SESSION,
        "Vit A-1": SESSION,
      },
    }),
    says: [
      /first name matches/,
      /older doses/,
      /does not have them: OPV - Booster, PCV-Booster, JE-1. Were they given/,
      /Not ticked, because it was not given: OPV - Booster, PCV-Booster, JE-1/,
    ],
    saves: { "PCV-2": "2026-05-03", "MR-1": SESSION, "Vit A-1": SESSION },
    ends: /Saved and checked for Kiran Kumar Demo: MR-1, Vit A-1/,
  },
  "a younger child with nothing saved, one old dose without a date, and US dates in the box": {
    options: { usDates: true, late: 250 },
    child: child({ born: "2026-09-02" }),
    card: card({
      birth_date: "2026-09-02",
      doses: {
        BCG: "2026-09-02",
        "OPV-0": "2026-09-03",
        "Hep B-0": null,
        "Penta-1": "2026-10-11",
        "Penta-2": "2026-11-12",
        "Penta-3": SESSION,
      },
    }),
    saves: {
      BCG: "2026-09-02",
      "OPV-0": "2026-09-03",
      "Hep B-0": null,
      "Penta-1": "2026-10-11",
      "Penta-2": "2026-11-12",
      "Penta-3": SESSION,
    },
    ends: /Saved and checked for Kiran Demo: Penta-3/,
  },
  "a greyed-out dose that is not saved is left out after asking, and the rest goes on": {
    child: child({
      saved: { "PCV-1": "2026-02-20", "PCV-2": "2026-03-25" },
      closed: ["PCV-Booster"],
    }),
    card: card({
      doses: { "PCV-Booster": "2026-10-10", "Vit A-1": "2026-10-10", "MR-1": SESSION },
    }),
    says: [/greyed out but shows no date/],
    saves: { "Vit A-1": "2026-10-10", "MR-1": SESSION },
    ends: /Not entered: PCV-Booster/,
  },
  "twins with the same first name: the right one is opened": {
    child: child({ name: "Kiran Bala Demo", id: "0103" }),
    others: [child({ name: "Kiran Mala Demo", id: "0102" })],
    card: card({ child_name: "Kiran", doses: { "MR-1": SESSION } }),
    says: [/2 children here look like Kiran/],
    saves: { "MR-1": SESSION },
    ends: /Saved and checked for Kiran Bala Demo/,
  },
  "all eligible doses were given, so they are ticked together": {
    child: child({ grey: ["Pentavalent", "Rotavirus(RVV)"], saved: { "OPV-1": "2026-02-20" } }),
    card: card({ doses: { "MR-1": SESSION } }),
    allGiven: true,
    says: [/Ticking all eligible doses/],
    saves: Object.fromEntries(
      ["OPV-2", "PCV-1", "MR-1", "JE-1", "Vit A-1"].map((dose) => [dose, SESSION]),
    ),
    ends: /Saved and checked for Kiran Demo/,
  },
  "every dose on the card is already given": {
    child: child({ grey: ["Pentavalent"], saved: { "OPV-1": "2026-02-20" } }),
    card: card({ doses: { "OPV-1": "2026-02-20", "Penta-3": "2026-04-30" } }),
    saves: {},
    ends: /already in U-WIN.*closed Penta-3/,
  },
  "another birth date: she ticks nothing, and then asks who the child is": {
    child: child({ born: "2025-12-05" }),
    card: card({ doses: { "MR-1": SESSION } }),
    // The year is wrong too, so the ANM corrects it to get past the verification.
    year: "2025",
    closes: true, // the ANM closes the wrong record once, and presses Continue
    says: [/I found Kiran Demo. The name matches the card. Adding/, /matches the card. Is this the child/],
    saves: {},
    stops: /Wrong child\?/,
  },
  "her order in the middle of a card, and another date is already saved": {
    child: child({ saved: { "RVV-1": "2026-05-08" } }),
    card: card({ doses: { "RVV-1": "2026-04-10" } }),
    // What happened on 31 December. The first answer is her own sentence, not a button.
    replies: ["can you add mr1 je and vitamin A", "Yes, that is right", "Yes, keep U-WIN's date"],
    order: {
      tool: "change_doses",
      arguments: { add: ["mr1", "je", "vitamin A"] },
    },
    says: [/U-WIN has 08\/05\/2026, the card says 10\/04\/2026/, /MR-1: given on 30\/12\/2026/],
    saves: { "MR-1": SESSION, "JE-1": SESSION, "Vit A-1": SESSION },
    ends: /MR-1, JE-1, Vit A-1.*U-WIN's date was kept for RVV-1/,
  },
  "another date is already saved, and she says no": {
    child: child({ saved: { "OPV-1": "2026-02-20" } }),
    card: card({ doses: { "OPV-1": "2026-02-21", "MR-1": SESSION } }),
    replies: ["No, stop here"],
    saves: {},
    ends: /I have stopped/,
  },
};

const browser = await chromium.launch();

async function run([name, test]) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.exposeFunction("ask", ask);
  await page.exposeFunction("order", (order) => ask({ ...order, ...test.order }));
  const replies = [...(test.replies ?? [])];
  await page.setContent("<body></body>");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const said = [];
  let stopped = "";
  let filled; // what the server gets when the card is done
  let end;
  const ended = new Promise((done) => (end = done));

  /** The ANM's own buttons, pressed with a real mouse. */
  async function say(message) {
    said.push(message);
    for (const button of ["Verify & Continue", "Save & Continue", "Vaccinate Member", "Submit"]) {
      if (!message.includes(`press ${button}`)) continue;
      if (button.startsWith("Verify") && test.year) await page.locator(".year").fill(test.year);
      return page.locator("ion-button:visible", { hasText: button }).click();
    }
  }
  await page.exposeFunction(
    "say",
    (message) => void say(message).catch((error) => errors.push(error.message)),
  );
  await page.exposeFunction("askHer", async (message, options) => {
    said.push(message);
    if (test.closes && message.includes("Wrong child?")) {
      test.closes = false;
      await page.locator("ion-icon.custom-close:visible").click();
      await page.waitForTimeout(500);
      return "Continue";
    }
    if (/Is this the child|Which one is it/.test(message))
      return `${test.child.name}|${test.child.id}`;
    if (message.includes("Were they given"))
      return test.allGiven ? "Yes, all were given" : "No, only the card's doses";
    if (replies.length) return replies.shift();
    const leave = options.find((option) => option.startsWith("Leave out"));
    if (leave) return leave;
    stopped = message;
    return "Leave this card";
  });

  try {
    test.child.family = [MOTHER, ...(test.others ?? []), test.child];
    void page
      .evaluate(
        ([child, options, card]) => {
          agent.openSite(child, options);
          const panel = { say, ask: askHer, setMood() {}, setProgress() {} };
          const item = { id: "1", note: "", aadhaar: "100000000101", card };
          return agent.work(item, panel, () => false);
        },
        [test.child, test.options, test.card],
      )
      .then((result) => end((filled = result)), (error) => (errors.push(error.message), end()));
    await Promise.race([
      ended,
      new Promise((_, no) => setTimeout(no, 55000, new Error("too slow"))),
    ]);

    assert.deepEqual(errors, []);
    assert.deepEqual(replies, []);
    if (test.stops) assert.match(stopped, test.stops);
    else assert.equal(stopped, "");
    if (test.ends) assert.match(said.at(-1), test.ends);
    for (const words of test.says ?? [])
      assert.ok(
        said.some((line) => words.test(line)),
        `${words}`,
      );
    // What U-WIN now has, compared with what it had before.
    const saved = await page.evaluate(() => window.site.child.saved);
    assert.deepEqual(saved, { ...test.child.saved, ...test.saves });
    // Only the doses entered now go to the Google Sheet, with U-WIN's own name for the child.
    if (filled) {
      assert.deepEqual(filled.entered.sort(), Object.keys(test.saves).sort());
      assert.equal(filled.card.child_name, test.child.name);
    }
    assert.deepEqual(await page.evaluate(() => window.anmOnly), []); // none of hers was pressed by code
    console.log(`✔ ${name}`);
    return true;
  } catch (error) {
    console.log(`✖ ${name}\n${error.message}\nShe said: ${said.slice(-4).join("\n  | ")}`);
    return false;
  } finally {
    await page.close();
  }
}

const only = process.argv[2] ?? "";
const results = await Promise.all(
  Object.entries(TESTS)
    .filter(([name]) => name.includes(only))
    .map(run),
);
await browser.close();
rules.kill();
process.exit(results.every(Boolean) ? 0 : 1);
