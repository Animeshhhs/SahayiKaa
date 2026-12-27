// Records doses: older ones under Previous Vaccination, today's under Current.

import { useState } from "react";
import { ASHAS, isChild, SITES, type Data, type Member } from "./data.ts";
import {
  daysBetween,
  readDate,
  showAge,
  showBirthDate,
  showDate,
  toIso,
  todayIso,
} from "./dates.ts";
import SidePanel from "./SidePanel.tsx";
import { Check, DateBox, Detail, Select } from "./ui.tsx";
import {
  ALL_VACCINES,
  currentVaccines,
  doseRows,
  isFinished,
  previousVaccines,
  type Given,
  type Vaccine,
} from "./vaccines.ts";

type Props = {
  member: Member;
  data: Data;
  setData: (data: Data) => void;
  onClose: () => void;
  onRejected: () => void;
  showGood: (text: string) => void;
};

function dayBefore(iso: string): string {
  const date = new Date(Date.parse(iso) - 86_400_000);
  return toIso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

const vaccineOf = (code: string) => ALL_VACCINES.find((v) => v.doses.some((d) => d.code === code))!;

export default function VaccinationPanel(props: Props) {
  const { member, data, setData, onClose, onRejected, showGood } = props;
  const today = todayIso();
  const yesterday = dayBefore(today);

  const [page, setPage] = useState<"choose" | "reviewPrevious" | "reviewCurrent" | "done">(
    "choose",
  );
  const [tab, setTab] = useState<"current" | "previous">("current");
  const [tagged, setTagged] = useState(false);
  const [village, setVillage] = useState("");
  const [asha, setAsha] = useState("");
  const [openVaccines, setOpenVaccines] = useState<string[]>([]); // names that are ticked
  const [current, setCurrent] = useState<string[]>([]); // dose codes for today
  const [previous, setPrevious] = useState<Given>({}); // dose code -> text in its date box

  const vaccines = currentVaccines(member.birth, today);
  const rowsOf = (vaccine: Vaccine) => doseRows(vaccine, member.given, member.birth, today);
  const eligible = vaccines.flatMap((vaccine) =>
    rowsOf(vaccine)
      .filter((row) => row.state === "eligible")
      .map((row) => ({ name: vaccine.name, code: row.code })),
  );
  const allChosen = eligible.length > 0 && eligible.every((dose) => current.includes(dose.code));

  function changeTab(next: "current" | "previous") {
    setTab(next);
    setOpenVaccines([]);
    setCurrent([]);
    setPrevious({});
  }

  /** Tick or untick a vaccine. Unticking also forgets the doses chosen under it. */
  function toggleVaccine(vaccine: Vaccine, on: boolean) {
    const codes = vaccine.doses.map((d) => d.code);
    setOpenVaccines(
      on ? [...openVaccines, vaccine.name] : openVaccines.filter((name) => name !== vaccine.name),
    );
    // A birth vaccine has only one dose, so under Previous it is ticked straight away.
    if (on && tab === "previous" && codes.length === 1)
      setPrevious({ ...previous, [codes[0]]: "" });
    if (!on) {
      setCurrent(current.filter((code) => !codes.includes(code)));
      setPrevious(
        Object.fromEntries(Object.entries(previous).filter(([code]) => !codes.includes(code))),
      );
    }
  }

  function chooseAll(on: boolean) {
    setOpenVaccines(on ? eligible.map((dose) => dose.name) : []);
    setCurrent(on ? eligible.map((dose) => dose.code) : []);
  }

  /** Tick or untick a previous dose. Unticking also removes the doses after it. */
  function togglePrevious(vaccine: Vaccine, code: string, on: boolean) {
    if (on) return setPrevious({ ...previous, [code]: "" });
    const codes = vaccine.doses.map((d) => d.code);
    const removed = codes.slice(codes.indexOf(code));
    setPrevious(
      Object.fromEntries(Object.entries(previous).filter(([key]) => !removed.includes(key))),
    );
  }

  /** The date is optional, but if there is one it must be real and before today. */
  function dateProblem(text: string): string {
    if (!text.trim()) return "";
    const date = readDate(text);
    if (!date) return "Write the date as DD/MM/YYYY";
    if (date < member.birth) return "Date is before birth";
    return date > yesterday ? "Date must be before today" : "";
  }

  const chosen = tab === "current" ? current : Object.keys(previous);
  const hasProblem = Object.values(previous).some((text) => dateProblem(text) !== "");

  function saveDoses(doses: Given, isToday: boolean) {
    const members = data.members.map((m) =>
      m.refId === member.refId
        ? { ...m, given: { ...m.given, ...doses }, village: village || m.village }
        : m,
    );
    if (!isToday) return setData({ ...data, members });
    setData({
      members,
      session: { ...data.session, [member.refId]: "Vaccinated" },
      todayDoses: { ...data.todayDoses, [member.refId]: Object.keys(doses) },
    });
  }

  function submitPrevious() {
    const doses = Object.entries(previous).map(([code, text]) => [code, readDate(text) ?? ""]);
    saveDoses(Object.fromEntries(doses), false);
    // As in the tutorial, these must be chosen again after saving previous doses.
    setVillage("");
    setAsha("");
    setTagged(false);
    changeTab("current");
    setPage("choose");
    showGood("Member Vaccination Details Updated Successfully");
  }

  function vaccinate() {
    saveDoses(Object.fromEntries(current.map((code) => [code, today])), true);
    setPage("done");
    showGood("Vaccinated Successfully");
  }

  const age = showAge(member.birth, today);

  if (page === "done") {
    return (
      <SidePanel title="Member Vaccination" onClose={onClose}>
        <div className="success">
          <span className="tick shield">✓</span>
          <h3>Member Vaccinated Successfully</h3>
        </div>
        <div className="card">
          <Detail label="BENEFICIARY REFERENCE ID">{member.refId}</Detail>
          <div className="two">
            <Detail label="NAME">{member.name}</Detail>
            <Detail label="AGE">{age}</Detail>
          </div>
          {current.map((code) => (
            <div key={code} className="two">
              <Detail label="VACCINE NAME">{vaccineOf(code).name}</Detail>
              <span />
              <Detail label="VACCINE DOSE">{code}</Detail>
              <Detail label="DATE OF VACCINATION">{showDate(member.given[code])}</Detail>
            </div>
          ))}
        </div>
      </SidePanel>
    );
  }

  if (page !== "choose") {
    const isCurrent = page === "reviewCurrent";
    // List doses in U-WIN's order, not in the order they were ticked.
    const inOrder = ALL_VACCINES.flatMap((v) => v.doses.map((d) => d.code)).filter((code) =>
      chosen.includes(code),
    );
    return (
      <SidePanel title="Member Vaccination" onClose={onClose}>
        <button className="link" onClick={() => setPage("choose")}>
          ‹ Back
        </button>
        <div className="card">
          <h3>MEMBER DETAILS</h3>
          {member.name} | {age} / {member.gender}
        </div>
        <div className="card">
          <h3>
            {isCurrent ? "Review VACCINATION DETAILS" : "Review Previous Vaccination Details"}
          </h3>
          {inOrder.map((code) => (
            <div key={code} className="two">
              <Detail label="VACCINE NAME">{vaccineOf(code).name}</Detail>
              <span />
              <Detail label="DOSE">{code}</Detail>
              <Detail
                label={!isCurrent && previous[code] ? "VACCINE RECEIVED" : "DATE OF VACCINATION"}
              >
                {isCurrent ? showDate(today) : previous[code] || "N/A"}
              </Detail>
            </div>
          ))}
        </div>
        {isCurrent ? (
          <>
            <button className="blue wide" onClick={vaccinate}>
              Vaccinate Member
            </button>
            <button className="red-outline wide" onClick={onRejected}>
              Reject Member
            </button>
          </>
        ) : (
          <button className="blue wide" onClick={submitPrevious}>
            Submit
          </button>
        )}
      </SidePanel>
    );
  }

  if (!isChild(member)) {
    return (
      <SidePanel title="Member Vaccination" onClose={onClose}>
        <p>The screens for adults and pregnant women are not in the practice site yet.</p>
      </SidePanel>
    );
  }

  return (
    <SidePanel
      title="Member Vaccination"
      onClose={onClose}
      footer={
        <button
          className="blue wide"
          disabled={chosen.length === 0 || hasProblem}
          onClick={() => setPage(tab === "current" ? "reviewCurrent" : "reviewPrevious")}
        >
          Save &amp; Continue
        </button>
      }
    >
      <div className="card">
        <h3>{member.name}</h3>
        {member.gender} | {age} | {showBirthDate(member.birth)}
      </div>
      {/* The tutorial shows these two for a new child. The recording of a returning child
          does not, so they are hidden once a village is saved. That link is a guess. */}
      {tab === "current" && !member.village && (
        <>
          <div className="field">
            <span>LGD Village</span>
            <Select
              label="LGD Village"
              placeholder="Select from the list"
              options={SITES}
              value={village}
              disabled={tagged}
              onChange={(value) => {
                setVillage(value);
                setAsha("");
              }}
            />
          </div>
          <div className="field">
            <span>Asha</span>
            <Select
              label="Asha"
              placeholder="Select from the list"
              options={village ? ASHAS : []}
              value={asha}
              disabled={tagged}
              onChange={setAsha}
            />
          </div>
        </>
      )}
      {tab === "current" && (
        <Check
          label="Tag To Session Site"
          checked={tagged}
          disabled={!!village}
          onChange={setTagged}
        />
      )}
      <div role="tablist" className="tabs">
        <button role="tab" aria-selected={tab === "current"} onClick={() => changeTab("current")}>
          Current Vaccination
        </button>
        <button role="tab" aria-selected={tab === "previous"} onClick={() => changeTab("previous")}>
          Previous Vaccination
        </button>
      </div>

      {tab === "current" && (
        <div className="doses green">
          <div className="select-all">
            <Check
              label="Select all doses for which eligible"
              checked={allChosen}
              disabled={eligible.length === 0}
              onChange={chooseAll}
            />
          </div>
          {vaccines.map((vaccine) => {
            const open = openVaccines.includes(vaccine.name);
            return (
              <div key={vaccine.name}>
                <Check
                  label={vaccine.name}
                  checked={open}
                  disabled={isFinished(vaccine, member.given)}
                  onChange={(on) => toggleVaccine(vaccine, on)}
                />
                {open && (
                  <div className="dose-list">
                    {rowsOf(vaccine).map(({ code, state, date }) => (
                      <div key={code} className={`dose ${state}`}>
                        {state === "eligible" ? (
                          <Check
                            type="radio"
                            label={code}
                            checked={current.includes(code)}
                            onChange={() => setCurrent([...current, code])}
                          />
                        ) : (
                          <span>{code}</span>
                        )}
                        <span>
                          {state === "done" && (date ? showDate(date) : "Updated")}
                          {state === "eligible" && "Eligible"}
                          {state === "upcoming" && "Upcoming"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === "previous" && (
        <div className="doses olive">
          {previousVaccines(member.birth, today).map((vaccine) => {
            const open = openVaccines.includes(vaccine.name);
            return (
              <div key={vaccine.name}>
                <Check
                  label={vaccine.name}
                  checked={open}
                  disabled={isFinished(vaccine, member.given)}
                  onChange={(on) => toggleVaccine(vaccine, on)}
                />
                {open && vaccine.doses.length === 1 && (
                  <div className="field single">
                    <span>Dose Date</span>
                    <DateBox
                      label={`${vaccine.doses[0].code} date`}
                      value={previous[vaccine.doses[0].code] ?? ""}
                      min={member.birth}
                      max={yesterday}
                      onChange={(text) =>
                        setPrevious({ ...previous, [vaccine.doses[0].code]: text })
                      }
                    />
                    <small role="alert">{dateProblem(previous[vaccine.doses[0].code] ?? "")}</small>
                  </div>
                )}
                {open && vaccine.doses.length > 1 && (
                  <div className="dose-list">
                    {vaccine.doses.map(({ code, minAge }, i) => {
                      if (code in member.given) {
                        const date = member.given[code];
                        return (
                          <div key={code} className="dose">
                            <span>{code}</span>
                            <span>{date ? showDate(date) : "Updated"}</span>
                          </div>
                        );
                      }
                      // A dose opens only after the one before it is recorded or ticked.
                      const before = vaccine.doses[i - 1]?.code;
                      const oldEnough = daysBetween(member.birth, today) >= minAge;
                      const ready =
                        oldEnough && (!before || before in member.given || before in previous);
                      const ticked = code in previous;
                      return (
                        <div key={code} className="dose">
                          <Check
                            label={code}
                            checked={ticked}
                            disabled={!ready}
                            onChange={(on) => togglePrevious(vaccine, code, on)}
                          />
                          {ticked && (
                            <DateBox
                              label={`${code} date`}
                              value={previous[code]}
                              min={member.birth}
                              max={yesterday}
                              onChange={(text) => setPrevious({ ...previous, [code]: text })}
                            />
                          )}
                          {ticked && dateProblem(previous[code]) && (
                            <small role="alert">{dateProblem(previous[code])}</small>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SidePanel>
  );
}
