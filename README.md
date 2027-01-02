# Sahayika

An assistant that helps ANM and ASHA health workers in Bihar with vaccine records.
The full plan is in [docs/design.md](docs/design.md). It uses fake data only.

**Status:** Phase 2 is built, and so are the agents, the ASHA side and Google Sheets. The evals
are written, but the full run is still to do. Login works for the ANM and the ASHA. The practice U-WIN
site covers registration, verification and vaccination. The agent's rules for each
situation are written and tested: see [docs/situations.md](docs/situations.md). The Chrome
extension finishes whole entries on the practice site. The ANM can give the assistant a card
photo in the chat, or add many cards on the website, and check what was read. Without a Gemini key the reading is made up, and
the assistant says so.

## Run it

You need Docker Desktop to be open. Run these in PowerShell, in this folder.

1. Create your settings file (first time only): `Copy-Item .env.example .env`
2. Start everything: `docker compose up --build`
3. Open http://localhost:8000
4. Open the practice U-WIN site at http://localhost:8000/mock-uwin/
5. Add the assistant to Chrome: see [extension/README.md](extension/README.md)

The demo usernames are `anm.demo` and `asha.demo`. Their passwords are in your `.env` file.

Press Ctrl+C to stop. Your data stays in Docker.

**To read real photos with AI:** get a free key from https://aistudio.google.com/apikey, write
it after `GEMINI_API_KEY=` in your `.env` file, and run `docker compose up -d` again. Use
made-up cards only, because Google sees the photo. Never commit or share the key.

**Chat and backup:** the same Groq key runs the assistant's chat, so she understands sentences
such as "fill Pooja's card". Without it, she understands only simple words. When Google is slow, busy or over
its free limit, the ANM can press **Use backup AI**. It needs a free key from https://console.groq.com/keys after `GROQ_API_KEY=` in `.env`.

**To add entries to a Google Sheet:** first time only, at https://console.cloud.google.com

1. Create a project and turn on the **Google Sheets API**.
2. Under **Google Auth Platform**, choose **External**, and add your own Gmail address as a
   **test user**.
3. Create an **OAuth client** of the type **Web application**. As the authorised redirect URI,
   write `http://localhost:8000`, without a slash at the end.
4. In `.env`, write the client ID after `GOOGLE_CLIENT_ID=` and the client secret after
   `GOOGLE_CLIENT_SECRET=`. Run `docker compose up -d --build`.
5. Sign in as the ANM at http://localhost:8000 and press **Connect Google**.

While the Google project is in "Testing", Google ends the access after 7 days. Then press
**Connect Google** again; the same Sheet is used.

**To see every AI call:** sign in as the ANM and press **AI log** at the top. It shows the time,
tokens, cost and errors. No names or card details are kept.

## Run the tests

First time only, from the `backend` folder:

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements-dev.txt

Then, each time:

    .venv\Scripts\python -m pytest

The extension has its own tests: see [extension/README.md](extension/README.md).

## Change the website and see it at once

Keep `docker compose up` running. In a second terminal, in the `frontend` folder, run
`npm install` once and then `npm run dev`. Open http://localhost:5173

## Folders

| Folder | What is inside |
| --- | --- |
| `backend/` | Python server: login, roles, database |
| `frontend/` | React website |
| `extension/` | Chrome extension: the assistant, her chat and the form filling |
| `mock-uwin/` | Practice U-WIN site with made-up patients |
| `evals/` | AI test cases and scores |
| `docs/` | Design |
