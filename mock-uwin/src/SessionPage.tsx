// Today's session: search for a person, add them, and follow their progress.

import { useState } from "react";
import { STATUSES, TOTAL_SLOTS, type Data, type Member, type Status } from "./data.ts";
import RegistrationPage from "./RegistrationPage.tsx";
import { Icon, Select } from "./ui.tsx";
import VaccinationPanel from "./VaccinationPanel.tsx";
import VerificationPanel from "./VerificationPanel.tsx";

const SEARCH_TYPES = [
  "Mobile Number",
  "Reference ID",
  "Aadhaar Card",
  "Driving License",
  "PAN Card",
];

type Props = {
  data: Data;
  setData: (data: Data) => void;
  onBack: () => void;
  showGood: (text: string) => void;
  showBad: (text: string) => void;
  notBuilt: () => void;
};

export default function SessionPage(props: Props) {
  const { data, setData, onBack, showGood, showBad, notBuilt } = props;
  const [searchBy, setSearchBy] = useState("");
  const [searchText, setSearchText] = useState("");
  const [results, setResults] = useState<Member[] | null>(null); // null = not searching
  const [tab, setTab] = useState<Status>("Scheduled");
  const [toAdd, setToAdd] = useState<Member | null>(null);
  const [openId, setOpenId] = useState("");
  const [registering, setRegistering] = useState(false);

  const withStatus = (status: Status) =>
    data.members.filter((member) => data.session[member.refId] === status);
  const rows = results ?? withStatus(tab);
  const openMember = data.members.find((member) => member.refId === openId);

  function search() {
    const text = searchText.trim();
    if (!searchBy || !text) return showBad("Choose Search By and type what to search for");
    setResults(
      data.members.filter((member) => {
        if (searchBy === "Mobile Number") return member.mobile === text;
        if (searchBy === "Reference ID") return member.refId === text;
        // An ID number only finds people registered with that same kind of ID.
        return member.idType === searchBy && member.idNumber === text;
      }),
    );
  }

  function clearSearch() {
    setSearchBy("");
    setSearchText("");
    setResults(null);
  }

  function setStatus(member: Member, status: Status) {
    setData({ ...data, session: { ...data.session, [member.refId]: status } });
  }

  function askToAdd(member: Member) {
    if (data.session[member.refId]) showBad("This person is already in the session");
    else setToAdd(member);
  }

  function addToSession(member: Member) {
    setStatus(member, "Scheduled");
    setToAdd(null);
    clearSearch();
    setTab("Scheduled");
    showGood("Beneficiary Allocated To Session");
  }

  /** Remove only the doses given in today's session. */
  function undo(member: Member) {
    const given = { ...member.given };
    for (const code of data.todayDoses[member.refId] ?? []) delete given[code];
    setData({
      members: data.members.map((m) => (m.refId === member.refId ? { ...m, given } : m)),
      session: { ...data.session, [member.refId]: "Verified" },
      todayDoses: { ...data.todayDoses, [member.refId]: [] },
    });
    showGood("Vaccination undone");
  }

  function openRow(member: Member) {
    if (results) return; // people in search results must be added first
    if (tab === "Scheduled" || tab === "Verified") setOpenId(member.refId);
  }

  if (registering) {
    return (
      <RegistrationPage
        data={data}
        setData={setData}
        onBack={() => setRegistering(false)}
        onChildAdded={() => {
          setRegistering(false);
          clearSearch();
          setTab("Scheduled");
        }}
        showGood={showGood}
        showBad={showBad}
        notBuilt={notBuilt}
      />
    );
  }

  return (
    <main>
      <h1>
        <button className="plain" aria-label="Back" onClick={onBack}>
          ‹
        </button>
        RI - Children And Pregnant Women | 0 - 49Y (Today) (6:48 AM - 3:00 PM)
      </h1>
      <div className="bar">
        <span>
          SLOTS AVAILABLE #{" "}
          <b>
            {TOTAL_SLOTS - Object.keys(data.session).length} / {TOTAL_SLOTS}
          </b>
        </span>
        <button className="outline right" onClick={() => setRegistering(true)}>
          <Icon name="person" /> On-Site Registration
        </button>
      </div>
      <form
        className="bar search"
        onSubmit={(event) => {
          event.preventDefault();
          search();
        }}
      >
        <Select
          label="Search By"
          placeholder="Search By"
          options={SEARCH_TYPES}
          value={searchBy}
          onChange={(value) => {
            setSearchBy(value);
            setSearchText("");
          }}
        />
        <div className="search-box">
          <input
            aria-label="Search Members"
            placeholder="Search Members"
            autoComplete="off"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
          />
          <Icon name="search" />
        </div>
        <button className="blue" type="submit">
          Search
        </button>
        <button className="red-link" type="button" onClick={clearSearch}>
          Cancel
        </button>
      </form>

      <h2>MEMBERS IN CURRENT VACCINATION SESSION</h2>
      <div role="tablist" className="tabs">
        {results ? (
          <button role="tab" aria-selected="true">
            Allocate <i>{results.length}</i>
          </button>
        ) : (
          STATUSES.map((status) => (
            <button
              role="tab"
              aria-selected={status === tab}
              key={status}
              onClick={() => setTab(status)}
            >
              {status} <i>{withStatus(status).length}</i>
            </button>
          ))
        )}
      </div>
      <table>
        <thead>
          <tr>
            {["Name", "Mobile Number", "ID Proof", "ID Number", "Type", "Action"].map((title) => (
              <th key={title}>{title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((member) => (
            <tr key={member.refId}>
              <td>
                <button className="plain" onClick={() => openRow(member)}>
                  {member.name}
                </button>
              </td>
              <td>{member.mobile}</td>
              <td>{member.idType}</td>
              <td>********{member.idNumber.slice(-4)}</td>
              <td>{member.type}</td>
              <td>
                {results ? (
                  <button
                    className="plain"
                    aria-label={`Add ${member.name} to this session`}
                    title="Add member to this session"
                    onClick={() => askToAdd(member)}
                  >
                    <Icon name="person" />
                  </button>
                ) : tab === "Vaccinated" ? (
                  <>
                    <button
                      className="plain"
                      aria-label={`Undo Vaccination Detail for ${member.name}`}
                      title="Undo Vaccination Detail"
                      onClick={() => undo(member)}
                    >
                      <Icon name="undo" />
                    </button>
                    <button
                      className="plain"
                      aria-label={`Download certificate for ${member.name}`}
                      title="Download"
                      onClick={notBuilt}
                    >
                      <Icon name="download" />
                    </button>
                  </>
                ) : (
                  <button className="plain" aria-label={`Edit ${member.name}`} onClick={notBuilt}>
                    <Icon name="edit" />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="empty">
                No records found!
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="bar">
        <button className="outline right" onClick={notBuilt}>
          End Session
        </button>
      </div>

      {toAdd && (
        <ConfirmMobile
          member={toAdd}
          onCancel={() => setToAdd(null)}
          onConfirm={() => addToSession(toAdd)}
        />
      )}
      {openMember && data.session[openId] === "Scheduled" && (
        <VerificationPanel
          key={openId}
          member={openMember}
          onClose={() => setOpenId("")}
          onVerified={() => {
            setStatus(openMember, "Verified");
            setTab("Verified");
          }}
          showGood={showGood}
          showBad={showBad}
          notBuilt={notBuilt}
        />
      )}
      {openMember && data.session[openId] !== "Scheduled" && (
        <VaccinationPanel
          key={openId}
          member={openMember}
          data={data}
          setData={setData}
          onClose={() => {
            setOpenId("");
            setTab("Scheduled");
          }}
          onRejected={() => {
            setStatus(openMember, "Rejected");
            setOpenId("");
          }}
          showGood={showGood}
        />
      )}
    </main>
  );
}

type ConfirmProps = { member: Member; onCancel: () => void; onConfirm: () => void };

function ConfirmMobile({ member, onCancel, onConfirm }: ConfirmProps) {
  const [mobile, setMobile] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="shade center">
      <form
        className="dialog"
        role="dialog"
        aria-label="Confirm Mobile Number"
        onSubmit={(event) => {
          event.preventDefault();
          if (mobile.trim() === member.mobile) onConfirm();
          else setError("Mobile number does not match");
        }}
      >
        <h3>Confirm Mobile Number</h3>
        <input
          aria-label="Please Re-enter Mobile Number"
          placeholder="Please Re-enter Mobile Number"
          autoComplete="off"
          autoFocus
          value={mobile}
          onChange={(event) => setMobile(event.target.value)}
        />
        <p role="alert">{error}</p>
        <div className="bar">
          <button className="link right" type="button" onClick={onCancel}>
            CANCEL
          </button>
          <button className="link" type="submit">
            CONTINUE
          </button>
        </div>
      </form>
    </div>
  );
}
