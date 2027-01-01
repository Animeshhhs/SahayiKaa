import { useEffect, useState, type DragEvent } from "react";
import { shrink } from "../../extension/src/photos.ts";
import * as api from "./api";
import CheckCard from "./CheckCard";

const MOST_PHOTOS = 4; // of one child

const STATUS = {
  waiting: "Waiting",
  reading: "Reading…",
  check: "Please check",
  failed: "Not read",
};

type Photo = { file: File; url: string };
type Props = { onError: (error: Error) => void };

/** The ANM adds many cards, checks each one, and the assistant fills them on U-WIN later. */
export default function BulkUpload({ onError }: Props) {
  const [children, setChildren] = useState<Photo[][]>([]); // chosen, but not sent yet
  const [uploads, setUploads] = useState<api.Upload[]>([]);
  const [saved, setSaved] = useState<api.SavedCard[]>([]);
  const [open, setOpen] = useState<{ id: string; details: api.UploadDetails } | null>(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");

  async function refresh() {
    const [newUploads, newSaved] = await Promise.all([api.getUploads(), api.getSavedCards()]);
    setUploads(newUploads);
    setSaved(newSaved);
    return newUploads;
  }

  /** Do something, then show the new lists. Any problem is shown at the top. */
  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      await refresh();
    } catch (error) {
      onError(error as Error);
    }
  }

  // Look for news every 3 seconds: a card was read, or the assistant finished one.
  useEffect(() => {
    run(async () => {});
    const timer = setInterval(() => refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, []);

  function choose(files: File[]) {
    const isSame = (a: File, b: File) =>
      a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    const chosen = children.flat().map((photo) => photo.file);
    const fresh = files.filter((file) => !chosen.some((old) => isSame(old, file)));
    const repeated = files.length - fresh.length;
    setNote(repeated ? `${repeated} photo(s) were already here, so I left them out.` : "");
    const added = fresh.map((file) => [{ file, url: URL.createObjectURL(file) }]);
    setChildren((now) => [...now, ...added]);
  }

  /** This photo belongs to the child before it. */
  function join(index: number) {
    const next = [...children];
    next.splice(index - 1, 2, [...children[index - 1], ...children[index]]);
    setChildren(next);
  }

  function remove(index: number) {
    children[index].forEach((photo) => URL.revokeObjectURL(photo.url));
    setChildren(children.filter((_, i) => i !== index));
  }

  async function send() {
    setSending(true);
    setNote("");
    const sent: Photo[][] = [];
    const problems: string[] = [];
    for (const photos of children) {
      try {
        const small = [];
        for (const photo of photos) small.push(await shrink(photo.file));
        await api.addUpload(small);
        sent.push(photos);
      } catch (error) {
        problems.push((error as Error).message);
      }
    }
    // Only the sent photos leave the page. Failed ones stay, and so do any she added meanwhile.
    setChildren((now) => now.filter((photos) => !sent.includes(photos)));
    sent.flat().forEach((photo) => URL.revokeObjectURL(photo.url));
    if (problems.length) setNote([...new Set(problems)].join(" "));
    setSending(false);
    run(async () => {});
  }

  const check = (id: string) => run(async () => setOpen({ id, details: await api.getUpload(id) }));

  async function approve(id: string, checked: api.CheckedCard) {
    await run(async () => {
      await api.approveUpload(id, checked);
      setOpen(null);
      const next = (await refresh()).find((upload) => upload.status === "check");
      if (next) await check(next.id);
    });
  }

  if (open) {
    return (
      <>
        {open.details.result?.pretend && (
          <p className="warning">
            The AI is not connected yet. These details are made up. They are NOT from your photo.
          </p>
        )}
        <CheckCard
          key={open.id}
          upload={open.details}
          onApprove={(checked) => approve(open.id, checked)}
          onClose={() => setOpen(null)}
        />
      </>
    );
  }

  const failed = uploads.filter((upload) => upload.status === "failed");
  const drop = (event: DragEvent) => {
    event.preventDefault();
    choose([...event.dataTransfer.files]);
  };

  return (
    <>
      <section>
        <h2>1. Add cards</h2>
        <label className="drop" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
          📷 Choose card photos, or drop them here
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => {
              choose([...event.target.files!]);
              event.target.value = ""; // so the same photo can be chosen again
            }}
          />
        </label>
        <p className="muted">
          Each photo is one child. If a child has two photos, press "Same child". Use made-up cards
          only, because Google's AI reads the photos.
        </p>
        <p className="error" role="alert">
          {note}
        </p>
        <ul className="photos">
          {children.map((photos, i) => (
            <li key={photos[0].url} aria-label={`Child ${i + 1}`}>
              <div>
                {photos.map((photo) => (
                  <img key={photo.url} src={photo.url} alt={photo.file.name} />
                ))}
              </div>
              <strong>Child {i + 1}</strong>
              {i > 0 && children[i - 1].length + photos.length <= MOST_PHOTOS && (
                <button className="secondary" disabled={sending} onClick={() => join(i)}>
                  Same child as {i}
                </button>
              )}
              <button className="secondary" disabled={sending} onClick={() => remove(i)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {children.length > 0 && (
          <button disabled={sending} onClick={send}>
            {sending ? "Sending…" : `Read ${children.length} card(s)`}
          </button>
        )}
      </section>

      <section>
        <h2>2. Check each card</h2>
        {uploads.length === 0 && <p className="muted">No cards to check.</p>}
        <ul className="lines">
          {uploads.map((upload, i) => (
            <li key={upload.id}>
              <span>
                {upload.child_name || `Card ${i + 1}`}
                {upload.error && <small className="error">{upload.error}</small>}
              </span>
              <span className={`status ${upload.status}`}>{STATUS[upload.status]}</span>
              {upload.status === "check" && <button onClick={() => check(upload.id)}>Check</button>}
              {upload.status === "failed" && (
                <>
                  <button onClick={() => run(() => api.retryUpload(upload.id))}>Try again</button>
                  <button
                    className="secondary"
                    onClick={() => run(() => api.retryUpload(upload.id, true))}
                  >
                    Use backup AI
                  </button>
                  <button className="secondary" onClick={() => check(upload.id)}>
                    Type it myself
                  </button>
                </>
              )}
              <button className="secondary" onClick={() => run(() => api.removeUpload(upload.id))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {failed.length > 1 && (
          <button onClick={() => run(() => Promise.all(failed.map((u) => api.retryUpload(u.id))))}>
            Try all {failed.length} again
          </button>
        )}
      </section>

      <section>
        <h2>3. Ready for the assistant</h2>
        {saved.length === 0 && <p className="muted">Checked cards appear here.</p>}
        <ul className="lines">
          {saved.map((card) => (
            <li key={card.id}>
              <span>{card.child_name || "Baby without a name"}</span>
              <span className={`status ${card.done ? "done" : "ready"}`}>
                {card.done ? "✓ Saved in U-WIN" : "Ready"}
              </span>
              <button className="secondary" onClick={() => run(() => api.removeSavedCard(card.id))}>
                Remove from list
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
