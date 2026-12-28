# Sahayika

An assistant that helps ANM and ASHA health workers in Bihar with vaccine records.
The full plan is in [docs/design.md](docs/design.md). It uses fake data only.

**Status:** Phase 2 is built. Login works for the ANM and the ASHA. The practice U-WIN
site covers registration, verification and vaccination. The agent's rules for each
situation are written and tested: see [docs/situations.md](docs/situations.md). The Chrome
extension finishes whole entries on the practice site with made-up cards. Card upload and
AI card reading come next.

## Run it

You need Docker Desktop to be open. Run these in PowerShell, in this folder.

1. Create your settings file (first time only): `Copy-Item .env.example .env`
2. Start everything: `docker compose up --build`
3. Open http://localhost:8000
4. Open the practice U-WIN site at http://localhost:8000/mock-uwin/
5. Add the assistant to Chrome: see [extension/README.md](extension/README.md)

The demo usernames are `anm.demo` and `asha.demo`. Their passwords are in your `.env` file.

Press Ctrl+C to stop. Your data stays in Docker.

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
| `evals/` | AI test cases and scores (Phase 3) |
| `docs/` | Design |
