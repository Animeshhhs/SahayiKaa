# Sahayika

An assistant that helps ANM and ASHA health workers in Bihar with vaccine records.
The full plan is in [docs/design.md](docs/design.md). It uses fake data only.

**Status:** Phase 1. Login works, with separate home pages for the ANM and the ASHA.

## Run it

You need Docker Desktop to be open. Run these in PowerShell, in this folder.

1. Create your settings file (first time only): `Copy-Item .env.example .env`
2. Start everything: `docker compose up --build`
3. Open http://localhost:8000

The demo usernames are `anm.demo` and `asha.demo`. Their passwords are in your `.env` file.

Press Ctrl+C to stop. Your data stays in Docker.

## Run the tests

First time only, from the `backend` folder:

    python -m venv .venv
    .venv\Scripts\python -m pip install -r requirements-dev.txt

Then, each time:

    .venv\Scripts\python -m pytest

## Change the website and see it at once

Keep `docker compose up` running. In a second terminal, in the `frontend` folder, run
`npm install` once and then `npm run dev`. Open http://localhost:5173

## Folders

| Folder | What is inside |
| --- | --- |
| `backend/` | Python server: login, roles, database |
| `frontend/` | React website |
| `extension/` | Chrome extension (Phase 2); mascot drawings |
| `mock-uwin/` | Practice U-WIN site (Phase 2) |
| `evals/` | AI test cases and scores (Phase 3) |
| `docs/` | Design |
