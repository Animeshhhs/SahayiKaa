# Sahayika: design

Animesh · 29 December 2026 · Status: Phase 2, the agents, the ASHA side and Google Sheets built; evals written, full run to do

## 1. The idea

The ANM uploads a photo of a child's vaccine card. The agent reads it, finds the
child in U-WIN and fills the vaccination entry, so she does not type it by hand.
She checks the entry and presses Submit herself. The ASHA uses the same system to
follow up with families about due vaccines.

For a pregnant woman there is no card upload. The ANM types the details in chat, and the
agent finds her and fills the entry in the same way.

- **Problem (to confirm with discovery notes):** entering records and finding the
  right patient is slow and error-prone, because families often do not know IDs or
  name spellings.
- **Users:** one ANM and one ASHA 
- **Patients covered:** children from birth, and pregnant women.
- **Device:** Chrome on one laptop, for now.
- **Proposed metric:** minutes from vaccine card to a correct saved entry.

## 2. Parts of the system

| Part | What it does |
| --- | --- |
| Website | ANM and ASHA logins, bulk card upload and checking, finished cards, AI logs, Add to Sheet, chat, due list, visits, payment summary |
| Chrome extension | Mascot and chat panel (typed first, voice later), with Sahayika login, card upload, review and queue, on U-WIN or the mock site; fills the form |
| Backend | Login, permissions, dispatcher, agents, rules, database |
| Mock U-WIN | Practice site with fake patients; everything is built and tested here first |

```mermaid
flowchart TD
  ANM[ANM] --> WEB[Website]
  ASHA[ASHA] --> WEB
  ANM --> EXT[Chrome extension with mascot]
  EXT <--> UWIN[Mock U-WIN, or live site with permission]
  WEB <--> API[FastAPI backend: login and session]
  EXT <--> API
  JOBS[Scheduled GitHub Action] --> API
  API <--> ORCH[Orchestrator]
  ORCH <--> PAT[Patient agent]
  ORCH <--> ENT[Entry agent]
  ORCH <--> FOL[Follow-up agent]
  PAT & ENT & FOL <--> LLM[Gemini API]
  PAT & ENT & FOL --> DISP{Dispatcher: role, arguments, area}
  DISP --> TOOLS[Approved tools]
  TOOLS <--> DB[(PostgreSQL and pgvector)]
  TOOLS <--> EXT
  API -->|OAuth, after approval| SHEETS[Google Sheets]
  API --> SMS[Mock SMS sender]
```

## 3. ANM workflow

Everything runs in Chrome on one laptop: the Sahayika website in one tab and U-WIN in
another. No phone, tablet or separate app is needed for now.

### 3.1 Child: from card to saved entry

| Step | What happens | Topic from the notes |
| --- | --- | --- |
| 1 | **U-WIN tab:** she signs in to U-WIN herself, clicks the mascot and logs in to Sahayika in its chat panel | Session state, authorisation |
| 2 | She presses **Add card** in the chat, or drops the card photos on it | Input |
| 3 | The entry agent extracts the card fields (3.3) | Sub-agent, tool calling |
| 4 | The chat shows the photo with the details; she corrects unclear fields; code checks the dates and numbers | Validation |
| 5 | She approves the card and the work starts | Human confirmation |
| 6 | She can add more cards while one is being filled; they wait in her queue | Saved state |
| 7 | She presses Start on the next card, or types "fill the next record" | Orchestrator |
| 8 | The patient agent searches, looks at the result and retries, e.g. with another spelling | ReAct |
| 9 | She confirms which child it is | Guardrail |
| 10 | The agent registers whoever is missing, goes through verification with her (3.8), checks which doses U-WIN already has and fills only the new ones | ReAct, tool calling |
| 11 | She reviews and presses every button that saves something in U-WIN | Human confirmation |
| 12 | The agent reads the saved record back, reports the result and offers the next card in the queue | Result verification |

**Two separate logins.** The chat panel uses her Sahayika account, the same one as on
the website. U-WIN has its own login, which she completes herself. Sahayika never reads
or stores her U-WIN password or OTP.

**Card queue.** The queue has cards from two places:

- Added in the chat: they wait in the extension's memory. A page refresh keeps them, but
  closing Chrome removes them, and so does another ANM signing in.
- Added on the website (bulk upload): they are saved in our database after she checks them,
  without the Aadhaar number, until she removes them.

- Only cards she has reviewed and approved can join the queue.
- She sees only her own queue.
- A card is marked done only after the saved record is read back.
- If the child is not found or the match is unclear, the card stays in the queue as
  "needs attention" and she can move to the next one.
- A card marked done cannot be filled again, which helps prevent duplicate entries.
  A new upload at the child's next visit is a new queue item.

### 3.2 Card upload

**One card: in the chat.** She never leaves U-WIN, and the Aadhaar number goes straight to
the extension, which needs it for the search.

- She picks files from laptop storage or drops them on the chat or the mascot. JPG and PNG.
- One child's card can have up to 4 photos, because the details are on different pages.
- The extension makes each photo smaller before sending it. This is quicker on a slow
  connection and removes the photo's GPS location.
- She can click the photo to see it large, or cancel and add a better one.
- The photo is never saved. It leaves the extension's memory when she approves or cancels.
- A damaged file, or a photo that is not a vaccine card, gets a clear message. If reading
  fails, she can type the details herself.
- Every reading is written to the AI log (11): its time, tokens and cost, and nothing from the card.
- **Backup AI:** if Gemini fails, or has not answered after 25 seconds, she can choose Groq. It
  is never used without her pressing the button. Groq is faster, but in our small test it
  swapped or missed the phone and Aadhaar numbers. So its result is labelled, and she must
  always compare both numbers with the photo.
- Not built yet: PDF files.
- Taking the photo with the laptop webcam may be added later.

**Many cards: on the website.** She adds up to 30 cards at once and does other work while they
are read.

1. She drops in the photos. Each photo is one child, and "Same child" joins two photos. The
   same photo is not added twice.
2. The server reads two cards at a time. If Google is busy, it waits and tries again, three
   times in all. If the free limit is reached, the card shows "Not read" and she tries again
   later or types it.
3. She checks each card beside its photo. The form is the same one as in the chat. An unchecked
   card never reaches the assistant.
4. On U-WIN, the assistant shows the checked cards. After she reads the saved record back, the
   website shows "Saved in U-WIN".

| Detail | Where it is kept |
| --- | --- |
| Photo and unchecked details | Server memory, until she approves or removes the card |
| Checked details | Database, visible only to that ANM |
| Mother's Aadhaar number | Server memory until the card is done, then encrypted until the row is in her Sheet (12) |

If the server restarts, unchecked cards must be added again, and checked cards are searched by
phone.

### 3.3 What the agent reads from the card

Based on blank photos of pages 36 and 37 of the card. The printed labels are in Hindi
and English, and dates are written as dd/mm/yyyy.

| On the card | What the agent does |
| --- | --- |
| Birth date | Extracts it; used for matching and due dates |
| 36 printed vaccine date boxes | Extracts each date; an empty box means no date is recorded |
| "अगले टीकाकरण की तिथि" (next vaccination date) | Keeps it separate; it is a planned date, **never a dose given** |
| Campaign / other vaccines table | Extracts the handwritten vaccine name and date |
| Missed-vaccine table | Extracts vaccine, planned date, reason and next session date for follow-up; the ANM's signature is ignored |
| Spare unlabelled boxes | Flags them for the ANM if anything is written there |
| Handwritten phone number (10 digits) | Extracts it for searching; the ANM confirms it |
| Handwritten Aadhaar number (12 digits) | Extracts it for searching; the ANM confirms it (3.6) |
| Child's name | Handwritten in any blank space, like the phone and Aadhaar numbers. A name without a label is the child's |
| Mother's name | Not on the card. The assistant asks for it only if the mother must be registered |

### 3.4 One child, from birth to the last vaccine

The same child returns many times, and each visit adds only the doses given that day.

**First visit, at birth**

1. The ANM gives OPV-0, Hep B and BCG, writes the date on the card and uploads it.
2. The agent searches U-WIN first, in case the hospital has already registered the baby.
3. If the baby is not there, it fills a new registration for her to check and submit.
4. It fills the birth doses, she submits, and the record is read back.
5. Sahayika saves the child's details, so the next search is easier.

**Later visits, e.g. 6 weeks**

1. The child appears on the ASHA's due list, so she can remind the family.
2. The ANM gives the vaccines, writes the dates and uploads the card again.
3. The agent finds the same child, sees which doses are already recorded and fills only
   the new ones.
4. This repeats at every visit until all vaccines are done.

A due date alone never creates an entry. A dose is filled only after the ANM has given
it and recorded the date.

**Babies without a name.** A newborn may be recorded by the mother's name, and the name
may change later. The agent then matches on mother's name, birth date and phone number.

### 3.5 Pregnant women: typed in chat, no card upload

The ANM types the details into the mascot's chat, in any order, in Hindi, English or
Hinglish:

> Sunita Devi, 98XXXXXX10, Td-1, today

| Detail | Used for |
| --- | --- |
| Name | Checking it is the right woman, allowing small spelling differences |
| Phone or Aadhaar number | Searching U-WIN |
| Vaccine name and dose | Choosing the vaccine in the form |
| Date given | Filling the date |

1. The agent turns the message into these fields. It asks only for what is missing, e.g.
   "Was Td-1 given today?" or "Which Td dose?". It never guesses.
2. It shows what it understood and she confirms.
3. It searches with the number and compares the name. If they do not agree, it stops and asks.
4. She confirms the woman. The extension fills the form, she presses Submit and the
   agent reads the record back.

### 3.6 Phone and Aadhaar numbers

| Number | How it is handled |
| --- | --- |
| 10 digits | Phone number: used to search, masked in logs |
| 12 digits | The mother's Aadhaar: read from the card, used to search and to register her, then added to the ANM's Sheet (12) |
| Any other length | The agent asks her to check it |

- **Phones are shared by families.** A phone match is never enough: exactly one child must also have
  the card's name, or she chooses. If nobody is found, the agent suggests the other number.
- **It is always the mother's,** because a baby has none. The birth date and the other details
  on the card are the child's.
- **Aadhaar on a card photo:** the agent reads it, so she does not type it. Code checks that
  it has 12 digits. If the last one, a check digit, does not fit, she sees "Check again if you
  think something is wrong". It is only a hint: she compares the number with the photo and
  approves it.
- **Using it:** the extension types it into U-WIN's search box. The search finds the mother,
  and then her mobile number finds the child. If neither the child nor the mother is found,
  the extension also types it into the mother's registration form. The ANM checks and submits.
- **Afterwards it is deleted.** It is kept only in the browser's memory, or in the server's memory for bulk upload,
  until the card is finished. Then it waits encrypted in the database for the ANM's Google Sheet, and is
  deleted there when the row is added (12). It is never in the logs or the chat.
- **Aadhaar typed in the mascot's chat:** code in the extension spots the 12 digits, with or
  without spaces, and uses them for the search. The chat keeps only `[ID hidden]`.
- **Google sees the number on the photo,** because Gemini reads it. So does Groq, if she uses the backup. This is fine for the
  made-up cards in this project. Before real cards are used, this needs written permission
  and either a Gemini plan that does not reuse our data, or a reader that runs on our own
  computer.

U-WIN accepts both Aadhaar and mobile number in Search By (3.8).

### 3.7 Voice, after typed chat works

1. She holds a mic button in the chat panel and speaks.
2. The backend sends the recording to Gemini, which turns it into text.
3. The text appears in the chat box, where she can correct it before sending.
4. From there it is handled exactly like a typed message.

- Phone and Aadhaar numbers are typed, not spoken, because a number cannot be hidden
  inside a recording.
- Recordings are deleted once they become text.
- If time runs short, voice can be left out without affecting anything else.

### 3.8 How U-WIN works

Source: a [tutorial video](https://www.youtube.com/watch?v=nkUboON21Ws) from July 2026,
checked through its transcript and still pictures. It appears to use U-WIN's test site,
so the live site may differ.

A screen recording of the live site (30 December 2026, vaccinating a child who was already
registered) confirmed most of it and added the points marked **(recording)**. The recording
shows a real family, so it must never be added to this repo or used in a demo.

**Order of work**

| Step | Agent | ANM |
| --- | --- | --- |
| 1. Search | Searches by Aadhaar, then by mobile number | Confirms the person |
| 1b. Add to session | Presses the add button and retypes the mobile number **(recording)** | Confirms it is the right child |
| 2. Register the parent, if missing | Fills mobile number (twice), year of birth, category Citizen/Guardian, name, gender, Aadhaar number from the card | Gives the mother's birth year, checks, presses Submit |
| 3. Register the child, if missing | Fills the same mobile number, birth date, PVTG, primary guardian, name, gender, relationship | Gives details not on the card, presses Submit |
| 4. Verify | Opens the child's row, clicks Skip OTP, then chooses "Year of Birth" and fills it | Ticks the box saying the OTP was not received, presses Verify & Continue |
| 5. Previous Vaccination | Ticks doses given before this session, with their dates | Checks, presses Save & Continue and Submit |
| 6. Current Vaccination | Ticks only the doses given in this session | Checks, presses Save & Continue and Vaccinate Member |
| 7. Read back | Compares every saved dose and date with the card | Presses Undo if something is wrong |

A child moves from Scheduled to Verified to Vaccinated. The agent says "done" only at
Vaccinated, after the read-back.

**Rules**

- Register the parent first, then the child, and link them. Before saying "not found",
  try another spelling and ask for another number.
- Searching by Aadhaar finds only people registered with an Aadhaar card, usually the mother.
  Children are registered with another ID, such as a ration card, so the mobile number is
  what shows the whole family **(recording)**.
- Previous doses must be dated before today. Today is greyed out in the calendar
  **(recording)**.
- Each dose opens only after the one before it. A finished vaccine turns grey
  **(recording)**.
- In Current Vaccination, ticking a vaccine is not enough. The dose under it must also be
  chosen **(recording)**.
- "Upcoming" doses cannot be recorded, even if the card says they are due. The agent must
  tell the ANM instead of trying another way **(recording)**.
- Up to 10 people can share one mobile number, so the ANM picks the guardian unless it is
  certain who the mother is.
- Before registering, the assistant shows who was found, what she will do and the step she is on.
- Previous doses are saved before current ones. Otherwise U-WIN records old doses with
  the wrong date.
- Current Vaccination has no date box. The video suggests that it saves the **session
  date**, not the computer's date, so card dates are compared with the session date.
- "Select all doses for which eligible" is used only when every eligible dose was given. If one is
  not on the card, the ANM is asked first, because it ticks doses that are due, not given.
- Choose a village and ASHA, or Tag to Session Site for a child from another village.
  Choosing one greys out the other. Both go blank again after previous doses are saved.
- After the year of birth is typed, U-WIN sets the birth date to 1 January by itself. The
  real date must always be written.
- The guardian list also contains babies, so only adults are offered.
- The three birth vaccines have a date box directly, with no dose to tick.
- After Undo, the tutorial is unclear about whether older doses stay. The agent reads what
  is left and fills only what is missing.
- Chrome may offer to save the photo ID as a password. She should choose "Never".
- Skipping OTP as the normal path is **reported, to be confirmed** with the official
  instruction. The agent never ticks the confirmation box, because it is the ANM's own
  statement.
- The final screen shows a Beneficiary Reference ID, which Sahayika can save.

**Search By choices (recording):** Mobile Number, Reference ID, Aadhaar Card, Driving
License, PAN Card, and more further down the list.

What the agent does in each situation is listed in [situations.md](situations.md).

**Not known yet:** the Td screens for a pregnant woman, what happens after End Session, how a
change made with the pencil icon is saved, U-WIN's exact rules for when a dose
becomes eligible, and most error messages. These are not to be invented.

### 3.9 Mascot

A woman with a side braid and a teal saree. She starts at the bottom left,
can be dragged anywhere, and appears only on the mock site for now. The drawings are in
`extension/assets/mascot/`.

| Mood | Meaning |
| --- | --- |
| Ready | Waiting for an order |
| Searching | The agent is working |
| Your turn | The ANM must choose, tick or press something |
| Saved | The record was read back and is correct |
| Needs help | The agent stopped because something looks wrong |

## 4. ASHA workflow

1. She logs in and sees only her own village, with who is due, overdue or missed. When the ANM
   saves a card in U-WIN, the child and the new doses appear in this list.
2. She asks questions in chat. Vaccine questions are answered from official documents.
3. She approves SMS drafts and marks visits.
4. She sees a payment summary, which the ANM verifies.

## 5. Agents

The code is in `backend/app/agents.py`. The agents run on Groq, which is fast and leaves the
Gemini limit for card photos.

- **Orchestrator:** plain code. It uses the model only if a request is unclear. "Fill Aarav
  Demo's card" names one card clearly, so it needs no AI at all.
- **Patient agent:** finds the right card in the ANM's list, retries with another spelling and
  starts it. U-WIN itself is searched by the fixed rules, because it has no search by name.
- **Entry agent:** understands a typed entry and opens the checking form. Code asks for
  whatever is missing, and refuses a phone number or date that she did not type.
- **Follow-up agent:** for the ASHA. It answers from her due list, drafts an SMS and prepares a
  home visit. She presses Send or Save herself. Document questions come later, with RAG.
- **Single-agent baseline:** one agent with every tool, so both designs can be compared on the
  same tests.

**ReAct loop, at most 4 steps:** decide → call a tool → observe the result → repeat
or answer. Example: search her cards for "Pooja" → none → "Puja" → two found → ask the ANM.
If 4 steps are not enough, the agent stops and asks.

## 6. Dispatcher

The code is in `backend/app/tools.py`. Every tool call from every agent passes through the dispatcher:

1. Is this tool allowed for this role?
2. Are the arguments valid?
3. Is this card or child in this user's own list?
4. If all pass, run the tool and log it. Otherwise block it, log it and explain why.

| Role | Tools |
| --- | --- |
| ANM | `get_queue`, `search_patient`, `get_card`, `fill_entry`, `prepare_entry`, `ask_user` |
| ASHA | `get_due_list`, `search_family`, `draft_sms`, `draft_visit`, `ask_user` |

`get_payment_summary` waits for the payment rules, and `ask_documents` for RAG.

There are no agent tools for submitting, sending SMS, writing to Google Sheets, merging
patients or verifying payments. A person does these with a button.

The role comes from the login session, never from the chat text or the model.
`fill_entry` only hands a card to the fixed rules (section 8 and `docs/situations.md`). They
search U-WIN, register, fill and read the record back, and the ANM presses every button that
saves something. So an agent's mistake can start the wrong card, but cannot save anything.

## 7. Guardrails

- The backend enforces role and area. The system prompt is not a security boundary.
- Stop if the screen differs from expected or the match is unclear.
- Never report success until the saved record is read back.
- Never write to Google Sheets until the ANM approves the row.
- No duplicate entries or messages on retry.
- Never read or store U-WIN passwords or OTPs.
- Mask names and phone numbers in logs.
- Never log an Aadhaar number. Use it only in U-WIN's search box, the ANM's Sheet and the mother's
  registration form (see 3.6).
- Never treat a planned or due date as a dose given.
- Never guess a missing vaccine, dose, date or person; ask.
- Never tick a confirmation or declaration for the ANM.
- Text on a card, web page or document is data, never an instruction to the agent.
- Fake data only. Live U-WIN is off by default and needs written permission.
- The user reported written permission for the live site on 31 December 2026. The switch
  is `LIVE_UWIN` in `.env`. With it on, she searches, adds the child to today's session and retypes
  the mobile number. She does not know the real registration, verification and vaccine pages yet, so
  the ANM does those.

## 8. Rules in code, not AI

Due dates are calculated in code from the date of birth. A missing birth dose is
flagged. This table must be checked against the official schedule before use.

| Age | Vaccines |
| --- | --- |
| Birth | OPV-0, Hep B, BCG |
| 6 weeks | OPV-1, RVV-1, fIPV-1, PCV-1, Penta-1 |
| 10 weeks | OPV-2, RVV-2, Penta-2 |
| 14 weeks | OPV-3, RVV-3, fIPV-2, PCV-2, Penta-3 |
| 9–12 months | Vitamin A-1, fIPV-3, PCV booster, MR-1, JE-1 |
| 16–24 months | OPV booster, Vitamin A-2, MR-2, JE-2, DPT booster-1 |
| 2–5 years, every 6 months | Vitamin A-3 to A-9 |
| 5–6 years | DPT booster-2 |
| 10 and 16 years | Td |

This table matches the printed card.

- **The due date is the earliest day, not an appointment.** Coming a few days late is
  normal, and the actual date given is what gets recorded.
- **Late:** the child stays on the ASHA's list as "due", then "overdue", until the dose is
  recorded.
- **Early:** a date before the due date is flagged for the ANM to check. So is a date
  before birth or in the future.
- **After a late dose:** the next one is at least 4 weeks later (6 months for Vitamin A).
- **Fully vaccinated:** a child who has MR-2, JE-2, OPV Booster, DPT Booster-1 and Vit A-2. Nothing
  more is due and there are no reminders, so Vit A-3 to A-9 and DPT Booster-2 are not followed.
- **Overdue:** 4 weeks after the due date. **Ask the ANM:** a missed birth dose, an earlier dose
  missing although a later one was given, or a dose more
  than 26 weeks late, because some vaccines have an upper age limit that is not on the card.
- These gaps (4 weeks, 26 weeks, 6 months) are our own assumptions in
  `backend/app/schedule.py`. **They must be checked against the official schedule.**
- **Pregnant women:** their dates cannot count from a birth date. The rules are not known
  yet, so no due dates are calculated for them until they are confirmed.

ASHA payment rules are unknown, so no amounts are calculated until they are confirmed.

## 9. RAG

Used only for vaccine questions, over a few official documents.

1. Clean the documents and split them into chunks.
2. Create embeddings and store them with their source in pgvector.
3. Retrieve the relevant chunks for a question.
4. Answer from those chunks and show the source.
5. Say "I don't know" if the documents do not contain the answer.

Patient records and due dates come from tools and code, not RAG.

## 10. JSON contract

Every chat reply from the backend has the same shape:

```json
{
  "session_id": "a1b2c3",
  "status": "awaiting_confirmation",
  "reply": "I found two children. Which one is correct?",
  "toolsUsed": ["search_patient"],
  "data": { "matches": [] },
  "suggestedActions": ["First child", "Second child", "None of these"]
}
```

`status` is one of: `awaiting_info`, `awaiting_confirmation`, `completed`, `blocked`, `error`.

While work is running, the website or mascot shows progress: "Reading card...",
"Searching patient...", "Filling entry...", "Waiting for you".

## 11. Optimisation and benchmarks

- Cache repeated read-only lookups for a short time; clear them when data changes.
- Send the model only the fields it needs, and keep prompts and tool schemas short.
- Run independent read-only calls in parallel. Keep form filling in order.
- Measure latency, tokens, cost, tool calls, cache hits, errors and task completion,
  before and after optimisation.
- **AI log** (`ai_log.py`, table `ai_calls`): one line for every call to Gemini or Groq, also when
  it fails: job, model, seconds, tokens, cost and result. Nothing that was asked or answered.
  Only the ANM sees the page. If the log cannot be written, she still gets the AI's answer.
  The cost uses the normal prices in `PRICES`. On a free plan nothing is paid. When a model
  changes, its price must be added there; until then its cost says "not known".

## 12. Google Sheets integration

This is the project's one real external connection. The FDE guidelines require at least
one system the user already uses, with auth, retries and error handling. Mock U-WIN and
mock SMS do not count towards this.

**Flow**

The code is in `backend/app/sheets.py`.

1. The ANM connects her Google account once, through Google's own OAuth page. Sahayika then
   makes the Sheet itself.
2. After an entry is saved and read back, the website shows the exact row to be added.
3. She taps **Add to Sheet**. Nothing is written without this tap.
4. The backend writes the row and shows "Added" only after Google confirms it.

**One row for each child:** entry ID, name, phone number, mother's Aadhaar number, birth date,
vaccines entered with their dates, next due date, last updated. Only doses that the assistant entered
are listed, not those that U-WIN already had. After a later visit, her tap changes the same row. The
child is found by phone, birth date and U-WIN's own name, so twins get a row each.

**Phone and Aadhaar numbers** are written in full, as the user decided on 1 January 2027. Until
she taps, the Aadhaar number waits encrypted in our database. It is deleted there when Google
confirms the row. Anyone who can open the Sheet can read the numbers, so she must not share it.

**Auth**

- Ask Google only for `drive.file`: files that Sahayika made. It cannot see her other files.
- Google sends her back to the website, and the page passes the code to the server. So the
  strict login cookie did not have to be weakened.
- Keep the client secret in the host's secret settings, never in the repo.
- Store her Google token encrypted in the database, and never log it.
- She can disconnect her account at any time.

**Errors and retries**

| Problem | What happens |
| --- | --- |
| Timeout, rate limit or Google server error | Retry up to 3 times, waiting longer each time |
| Access expired or removed | Do not retry; ask her to connect again |
| Sheet deleted or columns changed | Do not write; explain the problem |
| Still failing after retries | Keep the row as "not added" and show **Try again** |

A Sheets failure never affects the saved U-WIN entry.

**No duplicate rows.** Each child has a unique ID, stored in the database and in the row.
Before any retry, the backend checks whether that ID is already in the Sheet, because a
request can time out after Google has saved the row. Two writes for the same child
cannot run at the same time.

**Logs:** entry ID, result, number of tries and time taken. No names.

## 13. Evals and tests

- **Evals:** 50+ synthetic cases (`evals/cases.py`; how to run them: `evals/README.md`): handwritten cards, Hindi and Hinglish, misspellings,
  twins and shared phones. Compare at least two versions, including single agent
  against sub-agents. Results go in `evals/report.md`. Include:
  - planned dates that must not be read as doses given
  - babies without a name, and returning children with only one new dose
  - typed messages for pregnant women with missing or mixed-up details
  - card photos that are blurry or have empty and unlabelled boxes
- **End-to-end tests:** successful flow, missing fields, invalid input, unauthorised
  request, tool failure, timeout and repeated submission.
- **Privacy tests:** a 12-digit number typed in chat, with or without spaces, never reaches
  Gemini, the database or the logs.
- **Google Sheets tests:** write without approval is blocked, timeout then retry adds one
  row only, double tap adds one row only, expired access asks her to reconnect.

## 14. Technology

| Part | Choice |
| --- | --- |
| Website | React |
| Extension | Manifest V3, TypeScript |
| Backend | FastAPI, Pydantic, SQLAlchemy, Alembic |
| Database | PostgreSQL on Neon, with pg_trgm and pgvector |
| AI | Gemini API; Groq as the backup card reader |
| Name matching | RapidFuzz, indic-transliteration |
| Integrations | Google Sheets API with OAuth, mock SMS sender |
| Delivery | Docker, GitHub Actions, Render |

LangChain, LangGraph, Redis, RabbitMQ, MongoDB and Nginx are not used. The notes list
them as options, and a small hand-written agent loop is easier to explain.

## 15. Demo

1. Give the assistant a photo of a made-up card and correct one unclear field.
2. The agent finds the child despite a misspelled name, and asks when two match.
3. The extension fills only the new doses; the ANM submits; the agent reads them back.
4. The ANM approves the row and it appears in Google Sheets.
5. The ANM types a pregnant woman's details in chat; the agent asks for the missing date
   and fills the entry.
6. The agent reads a made-up Aadhaar number from the card and searches with it. The trace
   shows only `[ID hidden]`.
7. An ASHA asks for a U-WIN entry and the dispatcher blocks it.
8. An ASHA asks a vaccine question and gets an answer with its source.
9. Show the trace: tools used, latency, tokens and cost.

## 16. Open items

**Ask the ANM**

- [ ] Agree the metric. Time three ways: her phone as she works today, a laptop by hand on
      the mock site, and a laptop with Sahayika on the mock site.
- [x] Does she use U-WIN as a website? Yes, in Chrome on her phone. Chrome on a phone cannot
      run extensions, so the first version is for a laptop.
- [ ] Does she have a laptop for this work, and may she install an extension on it?
      Earlier notes say she works on an Android tablet.
- [x] What can she search by in U-WIN? Mobile number, reference ID and ID cards. Not by name.
- [x] Does U-WIN let her enter older doses? Yes, under Previous Vaccination (from the video).
- [x] How does she record a registered child who comes back? Search, add to the session, then
      verify and vaccinate (from the recording).
- [ ] Is there a written instruction to skip OTP? Get a copy.
- [x] Does Current Vaccination save the session date? Yes. In the tutorial the computer said
      24 July and the doses were saved as 23 July, the session date.
- [ ] Who registers a newborn in U-WIN, and what is entered if the baby has no name?
- [ ] Which card page has the child's and mother's names? Get a blank photo.
- [ ] Is the next vaccination date in a column for that visit? The certificate in the video
      suggests yes.
- [ ] After how many days late does a dose count as overdue?
- [ ] Which details does she fill in for a pregnant woman?
- [ ] Get U-WIN screenshots with patient details covered.

**Ask the ANM and ASHA**

- [ ] Where do they keep lists now? If neither uses Google Sheets, choose a system they
      do use.
- [ ] What are the ASHA payment rules?

**Collect**

- [ ] The official immunisation schedule, including late doses and pregnant women.
- [ ] The official documents for RAG.
