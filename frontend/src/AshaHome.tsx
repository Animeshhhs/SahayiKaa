// The ASHA's page: the children of her village, a chat, practice SMS and home visits.

import { useCallback, useEffect, useState } from "react";
import {
  askAsha,
  getChildren,
  getSms,
  getVisitResults,
  markVisit,
  sendSms,
  type ChatMessage,
  type FamilyChild,
} from "./api";
import { hideAadhaar } from "../../extension/src/text.ts";

const STATUS = {
  overdue: "Overdue",
  due: "Due now",
  soon: "Due soon",
  ask_anm: "Ask the ANM",
  nothing_due: "Nothing due",
};
const showDate = (day: string) => day.split("-").reverse().join("/");

// What is open under a child: the SMS she can edit, or the visit she can save.
type Open = { id: number; sms?: string; visit?: string };

type Props = { onError: (error: Error) => void; onRetry: () => void };

export default function AshaHome({ onError, onRetry }: Props) {
  const [children, setChildren] = useState<FamilyChild[]>([]);
  const [visits, setVisits] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Open | null>(null);
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getChildren().then(setChildren).catch(onError), []);

  useEffect(() => {
    load();
    getVisitResults().then(setVisits).catch(onError);
  }, [load]);

  /** Runs one action. The buttons wait, so a double tap cannot do it twice. */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setDone("");
    onRetry(); // hides the last error
    try {
      await action();
    } catch (error) {
      onError(error as Error);
    }
    setBusy(false);
  }

  const save = (child: FamilyChild) =>
    run(async () => {
      if (open?.sms !== undefined) {
        await sendSms(child.id, open.sms);
        setDone(`Practice SMS saved for ${child.name}'s family. No real SMS was sent.`);
      } else {
        await markVisit(child.id, open!.visit!);
        setDone(`Visit to ${child.name}'s family saved.`);
      }
      setOpen(null);
      await load();
    });

  return (
    <>
      <AshaChat onDraft={setOpen} />
      <section>
        <h2>Children in your village</h2>
        <p role="status" className="status done">
          {done}
        </p>
        <ul className="lines">
          {children.map((child) => (
            <li key={child.id}>
              <span>
                <strong>{child.name}</strong>
                <small className="muted">
                  Mother: {child.mother_name || "not known"} · {child.phone} · born{" "}
                  {showDate(child.birth_date)}
                </small>
                {child.due.map((dose) => (
                  <small key={dose.dose}>
                    {dose.dose}: {STATUS[dose.status]}, from {showDate(dose.due)}
                  </small>
                ))}
                {child.last_sms && (
                  <small className="muted">Last SMS: {showDate(child.last_sms)}</small>
                )}
                {child.last_visit && (
                  <small className="muted">
                    Last visit: {showDate(child.last_visit)}, {child.last_visit_result}
                  </small>
                )}
              </span>
              <span className={`status ${child.status}`}>{STATUS[child.status]}</span>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  run(async () => setOpen({ id: child.id, sms: (await getSms(child.id)).text }))
                }
              >
                SMS
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => setOpen({ id: child.id, visit: "reminded" })}
              >
                Visit
              </button>
              {open?.id === child.id && (
                <div className="draft">
                  {open.sms !== undefined ? (
                    <textarea
                      aria-label={`SMS for ${child.name}`}
                      maxLength={400}
                      value={open.sms}
                      onChange={(event) => setOpen({ ...open, sms: event.target.value })}
                    />
                  ) : (
                    <select
                      aria-label={`Visit to ${child.name}`}
                      value={open.visit}
                      onChange={(event) => setOpen({ ...open, visit: event.target.value })}
                    >
                      {Object.entries(visits).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                  <button disabled={busy || open.sms === ""} onClick={() => save(child)}>
                    {open.sms !== undefined ? "Send practice SMS" : "Save visit"}
                  </button>
                  <button className="secondary" onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function AshaChat({ onDraft }: { onDraft: (open: Open) => void }) {
  const [talk, setTalk] = useState<ChatMessage[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);

  async function ask(typed: string) {
    const { shown } = hideAadhaar(typed); // the number never leaves this page
    const question: ChatMessage = { who: "user", text: shown };
    setText("");
    setOptions([]);
    setTalk([...talk, question]);
    setThinking(true);
    let reply: string;
    try {
      const answer = await askAsha(shown, talk.slice(-6));
      reply = answer.reply;
      setOptions(answer.options);
      // Only prepared. She still presses Send or Save under the child.
      if (answer.child_id && answer.sms) onDraft({ id: answer.child_id, sms: answer.sms });
      if (answer.child_id && answer.visit) onDraft({ id: answer.child_id, visit: answer.visit });
    } catch (error) {
      reply = (error as Error).message;
    }
    setTalk([...talk, question, { who: "assistant", text: reply.slice(0, 500) }]);
    setThinking(false);
  }

  return (
    <section>
      <h2>Ask the assistant</h2>
      <div className="talk" aria-live="polite">
        {talk.map((message, index) => (
          <p key={index} className={message.who}>
            {message.text}
          </p>
        ))}
        {thinking && <p className="muted">Thinking...</p>}
      </div>
      {options.map((option) => (
        <button key={option} className="secondary" onClick={() => ask(option)}>
          {option}
        </button>
      ))}
      <form
        className="ask"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim() && !thinking) ask(text.trim());
        }}
      >
        <input
          aria-label="Message"
          maxLength={500}
          placeholder="Who is overdue? / Anaya ki maa ko SMS likho"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button disabled={thinking}>Ask</button>
      </form>
    </section>
  );
}
