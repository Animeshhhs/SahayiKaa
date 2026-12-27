// First page: choose the session site, then open today's session.

import { FACILITY, SITES, TOTAL_SLOTS, type Data } from "./data.ts";
import { Detail, Icon, Select } from "./ui.tsx";

type Props = {
  data: Data;
  site: string;
  setSite: (site: string) => void;
  onOpenSession: () => void;
  notBuilt: () => void;
};

export default function DashboardPage({ data, site, setSite, onOpenSession, notBuilt }: Props) {
  const slotsLeft = TOTAL_SLOTS - Object.keys(data.session).length;
  return (
    <main>
      <div className="bar">
        <div className="field">
          <span>Select Facility</span>
          <Select
            label="Select Facility"
            options={[FACILITY]}
            value={FACILITY}
            onChange={() => {}}
          />
        </div>
        <div className="field">
          <span>Session Sites</span>
          <Select label="Session Sites" options={SITES} value={site} onChange={setSite} />
        </div>
        <div className="right">
          <button className="blue" onClick={notBuilt}>
            <Icon name="person" /> Pre Registration
          </button>
          <button className="outline" onClick={notBuilt}>
            Create ABHA
          </button>
        </div>
      </div>
      <div className="bar">
        <h2>SESSION DETAILS</h2>
        <button className="link right" onClick={notBuilt}>
          Session History
        </button>
      </div>
      <button className="session-card" onClick={onOpenSession}>
        <mark>On Going</mark>
        <Detail label="SESSION NAME">RI - Children And Pregnant Women</Detail>
        <span className="columns">
          <Detail label="AGE GROUP">0 - 49Y</Detail>
          <Detail label="DATE">Today (6:48 AM-3:00 PM)</Detail>
          <Detail label="SLOTS LEFT">{slotsLeft}</Detail>
        </span>
      </button>
      <p>Note: Published sessions of next 1 week will be visible</p>
    </main>
  );
}
