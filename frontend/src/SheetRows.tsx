// Saved entries that the ANM can add to her own Google Sheet, one tap for each.

import { useEffect, useState } from "react";
import * as api from "./api";

type Props = { onError: (error: Error) => void; onRetry: () => void };
const show = (day: string | null) => (day ? day.split("-").reverse().join("/") : "not known");

export default function SheetRows({ onError, onRetry }: Props) {
  const [page, setPage] = useState<api.SheetPage | null>(null);
  const [busy, setBusy] = useState(""); // the row being added, or "google"
  const [failed, setFailed] = useState<string[]>([]);

  const load = () => api.getSheetPage().then(setPage);

  async function run(what: string, action: () => Promise<void>) {
    setBusy(what);
    onRetry(); // hides the last error
    try {
      await action();
      setFailed((rows) => rows.filter((row) => row !== what));
    } catch (error) {
      setFailed((rows) => [...rows, what]);
      onError(error as Error);
    }
    await load().catch(onError);
    setBusy("");
  }

  useEffect(() => {
    // Google sends her back to this page with a code in the address.
    const answer = new URLSearchParams(location.search);
    const code = answer.get("code");
    if (code || answer.get("error")) history.replaceState(null, "", location.pathname);
    if (code) run("google", () => api.connectGoogle(code, answer.get("state") ?? ""));
    else load().catch(onError);
    if (answer.get("error")) onError(new Error("Google is not connected, because you said no."));
    // A new entry appears when the assistant has finished a card.
    const timer = setInterval(() => load().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, []);

  if (!page) return null;
  return (
    <section>
      <h2>Google Sheet</h2>
      {!page.set_up && <p className="muted">Google Sheets is not set up on this server yet.</p>}
      {page.set_up && !page.sheet_url && (
        <button
          disabled={busy !== ""}
          onClick={() => {
            location.href = page.connect_url;
          }}
        >
          {busy === "google" ? "Connecting…" : "Connect Google"}
        </button>
      )}
      {page.sheet_url && (
        <p>
          <a href={page.sheet_url} target="_blank" rel="noreferrer">
            Open your Sheet
          </a>{" "}
          <button
            className="secondary"
            disabled={busy !== ""}
            onClick={() => run("google", api.disconnectGoogle)}
          >
            Disconnect
          </button>
        </p>
      )}
      {page.rows.length > 0 && (
        <p className="muted">
          Each child has one row, and a later visit changes it. It also gets the full phone and
          Aadhaar numbers, so do not share your Sheet.
        </p>
      )}
      <ul className="lines">
        {page.rows.map((row) => (
          <li key={row.id}>
            <span>
              <strong>{row.name}</strong>
              <small className="muted">
                Born {show(row.birth_date)} · {row.vaccines} · next due {show(row.next_due)}
              </small>
            </span>
            {row.added_at ? (
              <span className="status done">Added</span>
            ) : (
              <button
                disabled={busy !== "" || !page.sheet_url}
                onClick={() => run(row.id, () => api.addToSheet(row.id))}
              >
                {busy === row.id
                  ? "Adding…"
                  : failed.includes(row.id)
                    ? "Try again"
                    : "Add to Sheet"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!page.rows.length && (
        <p className="muted">Entries appear here after the assistant has saved and checked them.</p>
      )}
    </section>
  );
}
