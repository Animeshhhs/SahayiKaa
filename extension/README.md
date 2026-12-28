# Chrome extension

The assistant on the U-WIN page. She finds the child, fills the form and reads the saved record
back. The ANM presses every button that saves something. She works only on the practice site.

Card upload and AI card reading are not built yet, so her queue has three made-up cards.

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
| `reply.ts` | Puts the ANM's reply in the right place |
| `server.ts`, `background.ts` | Calls the backend with her login |
| `text.ts`, `vaccines.ts` | Dates, hiding Aadhaar numbers, vaccine names |

## Safety

- Every click goes through `press()` in `dom.ts`. It refuses Submit, Verify, Save, Vaccinate,
  Reject, Undo, End Session and the OTP statement.
- The Aadhaar number goes only into U-WIN's search box and the mother's registration form.
  It is never saved, or sent back to the backend, and is hidden if someone types it in the chat.
- She never reads the OTP boxes. For the photo ID number, she notes only whether it is filled.
- Chrome allows her on the practice site only, and the rules also refuse the real U-WIN.

## Tests

- `npm test`: quick checks of the small functions.
- `npm run e2e`: opens a test browser, plays the ANM and finishes whole entries (about two
  minutes; the app must be running). It also checks that no click on the ANM's buttons came
  from the extension. First time only: `npx playwright install chromium`.
