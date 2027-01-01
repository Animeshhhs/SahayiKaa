# Chrome extension

The assistant on the U-WIN page. She finds the child, fills the form and reads the saved record
back. The ANM presses every button that saves something. She works only on the practice site.
On the real site she does only the first part of the work, described below.

Press **Add card**, or drop up to 4 photos of one child's card on her. She shows what she read
next to the photo, and starts only after the ANM has checked it. Her queue also has the
cards that the ANM checked on the website, and three made-up practice cards.

Type to her in English, Hindi or Hinglish, such as "fill Pooja's card" or "Meera Demo,
5550010088, Penta-1 today". The agents in `backend/app/agents.py` understand the sentence.
They only choose the card; the fixed rules do the work.

## Add it to Chrome

1. Start the app with `docker compose up` in the main folder.
2. In this folder, run `npm install` once, then `npm run build`.
3. Open `chrome://extensions` and switch on **Developer mode** (top right).
4. Press **Load unpacked** and choose this `extension` folder.
5. Open http://localhost:8000/mock-uwin/ and click the assistant at the bottom left.
6. Sign in as `anm.demo` and press **Start** on a card.

Drag the assistant, or the green bar of her chat, to move her anywhere. She stays there next time.

After changing the code, run `npm run build`, press reload on `chrome://extensions`, and
refresh the U-WIN page. To try a card again, press **Reset practice data** on the site.

## How it works

1. `look.ts` (her eyes) describes the page as a `Screen`.
2. `work.ts` sends the card, the ANM's answers and the `Screen` to `POST /api/anm/next-step`.
3. The backend rules send back one `Step`.
4. `act.ts` (her hands) does it, and she looks again.

| `kind` | What the extension does | Mascot |
| --- | --- | --- |
| `act` | Does the `action` | searching |
| `ask` | Shows the question and buttons in the chat | your-turn |
| `wait` | Waits for the ANM to press or type in U-WIN | your-turn |
| `stop` | Does nothing more and shows why | needs-help |
| `done` | Shows the result | saved |

The rules are in `backend/app/playbook.py` and explained in `docs/situations.md`.

| File | Its job |
| --- | --- |
| `content.ts` | Starts on the page and connects the assistant to the work |
| `panel.ts`, `panel.css` | The assistant and her chat box |
| `drag.ts` | Moving her around, with the chat always on the screen |
| `work.ts` | The loop above |
| `look.ts`, `act.ts`, `dom.ts` | Reading, filling and pressing |
| `photos.ts` | Makes a photo smaller before it is sent |
| `draft.ts` | Checks what the AI read: dates, numbers and the Aadhaar check digit |
| `review.ts` | The form where the ANM compares the details with the photo |
| `make.ts` | Makes page elements safely |
| `reply.ts` | Puts the ANM's reply in the right place |
| `server.ts`, `background.ts` | Calls the backend with her login |
| `live.ts` | The page checker for the real site (not loaded by default) |
| `text.ts`, `vaccines.ts` | Dates, hiding Aadhaar numbers, vaccine names |

## On the real U-WIN

Use it only within the written permission. It is off until `LIVE_UWIN=true` is in `.env` and the
app is restarted. Then she can search, ask which child it is, add the child to today's session and
retype the mobile number from U-WIN's own row. She never tries to add the same child twice.
Everything after that (registration, verification, doses) is still done by the ANM: she stops, shows
the card's doses, and touches nothing until the ANM presses Continue.

## Page checker

`live.ts` shows which boxes and buttons the assistant would recognise on a real page. Chrome does
not load it by default. To use it, put `dist/live.js` in place of `dist/content.js` for the real
address in `manifest.json`, and reload the extension.

1. The ANM opens https://uwinvaccinator.mohfw.gov.in/ and signs in herself.
2. On each page, press **Check this page** in the small box at the bottom right.
3. Open the next page yourself and check again. Do not save anything just for this check.
   Drag the box by its title, or press **Hide**, if it covers something.
4. Press **Copy report** before you refresh or close the page, because it is not saved.

The report has only words from the lists in `live.ts`, how each box is built, how the open form or
panel is arranged, and the page address with codes removed. Its first line shows the checker's
version, so an old report is easy to notice. It never has names, numbers or what is typed in a box.

## Safety

- Every click goes through `press()` in `dom.ts`. It refuses Submit, Verify, Save, Vaccinate,
  Reject, Undo, End Session and every "I hereby confirm" box except the OTP one.
- The Aadhaar number goes only into U-WIN's search box, the mother's registration form and the ANM's
  Google Sheet.
  It is never saved, or sent back to the backend, and is hidden if someone types it in the chat.
- Cards added in the chat wait in Chrome's memory. Closing Chrome removes them. Photos are not kept.
- She never reads the OTP boxes. For the photo ID number, she notes only whether it is filled.
- The rules on the server refuse the real U-WIN unless `LIVE_UWIN=true`. Even then, they allow only
  searching, adding to the session and retyping the mobile number.
- The made-up practice cards are never offered on the real site.

## Tests

- `npm test`: quick checks of the small functions.
- `npm run e2e:real-parts`: a few seconds, needs no server. Checks that she can use buttons, lists
  and boxes built like the real U-WIN, on a made-up page.
- `npm run e2e:real-record`: under a minute, needs the backend's Python. Finishes whole entries on a made-up
  copy of the real record pages, with the real rules.
- `npm run e2e`: opens a test browser, plays the ANM and finishes whole entries (about two
  minutes; the app must be running). It also checks that no click on the ANM's buttons came
  from the extension. Run them on a separate copy of the app, which
  uses the made-up reading and a throwaway database, so your key and your cards are not used:
  `docker compose stop app`, then
  `docker compose run --rm --service-ports -e GEMINI_API_KEY= -e GROQ_API_KEY= -e DATABASE_URL=sqlite:////tmp/test.db app`.
  First time only: `npx playwright install chromium`.
