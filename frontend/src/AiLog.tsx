// Every question to an AI service: its time, tokens, cost and result. No names or card details.

import { useEffect, useState } from "react";
import * as api from "./api";

type Props = { onError: (error: Error) => void };

const TASKS: Record<string, string> = { card: "Reading a card", chat: "Chat" };
const PERIODS = [
  [1, "Last 24 hours"],
  [7, "Last 7 days"],
  [30, "Last 30 days"],
] as const;

const whole = (number: number) => number.toLocaleString("en-IN");
/** One call costs far less than a cent, so small amounts need more digits. */
const dollars = (cost: number | null) =>
  cost === null ? "not known" : `$${cost.toFixed(cost > 0 && cost < 1 ? 4 : 2)}`;
const time = (at: string) =>
  new Date(at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "medium" });

export default function AiLog({ onError }: Props) {
  const [days, setDays] = useState(7);
  const [log, setLog] = useState<api.AiLog | null>(null);

  const load = () => api.getAiLog(days).then(setLog).catch(onError);
  useEffect(() => {
    load();
  }, [days]);

  if (!log) return null;
  const sum = (count: (group: api.AiGroup) => number) =>
    log.groups.reduce((total, group) => total + count(group), 0);
  const calls = sum((group) => group.calls);
  const errors = sum((group) => group.errors);
  const seconds = calls ? sum((group) => group.seconds * group.calls) / calls : 0;

  return (
    <section>
      <h2>AI log</h2>
      <p className="muted">
        Each time the assistant asked an AI. No names, numbers or card details are kept. The cost is
        at the normal price; on a free plan you pay nothing.
      </p>
      <div className="period">
        <select
          aria-label="Period"
          value={days}
          onChange={(event) => setDays(Number(event.target.value))}
        >
          {PERIODS.map(([number, name]) => (
            <option key={number} value={number}>
              {name}
            </option>
          ))}
        </select>
        <button className="secondary" onClick={load}>
          Refresh
        </button>
      </div>

      <dl className="tiles">
        <div>
          <dt>AI calls</dt>
          <dd>{whole(calls)}</dd>
        </div>
        <div>
          <dt>Errors</dt>
          <dd>
            {whole(errors)}
            {calls > 0 && <small> ({Math.round((errors / calls) * 100)}%)</small>}
          </dd>
        </div>
        <div>
          <dt>Average time</dt>
          <dd>{seconds.toFixed(1)} s</dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>{dollars(sum((group) => group.cost ?? 0))}</dd>
        </div>
      </dl>

      {calls === 0 && <p className="muted">No AI calls in this time.</p>}
      {calls > 0 && (
        <>
          <h3>By job and model</h3>
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Model</th>
                  <th className="number">Calls</th>
                  <th className="number">Errors</th>
                  <th className="number">Average time</th>
                  <th className="number">Tokens</th>
                  <th className="number">Cost</th>
                </tr>
              </thead>
              <tbody>
                {log.groups.map((group) => (
                  <tr key={group.task + group.model}>
                    <td>{TASKS[group.task] ?? group.task}</td>
                    <td>{group.model}</td>
                    <td className="number">{whole(group.calls)}</td>
                    <td className="number">{whole(group.errors)}</td>
                    <td className="number">{group.seconds.toFixed(1)} s</td>
                    <td className="number">{whole(group.tokens)}</td>
                    <td className="number">{dollars(group.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Newest calls{log.recent.length === 50 && " (only the last 50)"}</h3>
          <div className="table">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Job</th>
                  <th>Result</th>
                  <th className="number">Time</th>
                  <th className="number">Tokens sent</th>
                  <th className="number">Tokens received</th>
                  <th className="number">Cost</th>
                </tr>
              </thead>
              <tbody>
                {log.recent.map((call) => (
                  <tr key={call.id}>
                    <td>{time(call.at)}</td>
                    <td>{TASKS[call.task] ?? call.task}</td>
                    <td className={call.result === "ok" ? "" : "failed"}>
                      {call.result === "ok" ? "OK" : `⚠ ${call.result}`}
                    </td>
                    <td className="number">{call.seconds.toFixed(1)} s</td>
                    <td className="number">{whole(call.tokens_in)}</td>
                    <td className="number">{whole(call.tokens_out)}</td>
                    <td className="number">{dollars(call.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
