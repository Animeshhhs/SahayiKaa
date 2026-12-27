// On-Site Registration: first the parent, then the child with the same mobile number.

import { useEffect, useState } from "react";
import { isChild, type Data, type Member } from "./data.ts";
import { daysBetween, readDate, showAge, todayIso } from "./dates.ts";
import { Check, DateBox, Select } from "./ui.tsx";

const ID_TYPES = ["Aadhaar Card", "Driving License", "PAN Card", "Passport", "Pension Passbook"];
const PARENT_TYPES = ["Pregnant Woman", "Citizen/Guardian"];
const CHILD_TYPES = ["Infant", "Children"];
const GENDERS = ["Male", "Female", "Others"] as const;

const EMPTY = {
  mobile: "",
  confirm: "",
  year: "",
  birth: "", // dd/mm/yyyy, only for a child
  category: "",
  pvtg: "",
  guardianId: "",
  name: "",
  gender: "" as "" | Member["gender"],
  weight: "",
  relation: "",
  father: "",
  idType: "",
  idNumber: "",
};

type Props = {
  data: Data;
  setData: (data: Data) => void;
  onBack: () => void;
  onChildAdded: () => void;
  showGood: (text: string) => void;
  showBad: (text: string) => void;
  notBuilt: () => void;
};

export default function RegistrationPage(props: Props) {
  const { data, setData, onBack, onChildAdded, showGood, showBad, notBuilt } = props;
  const [form, setForm] = useState(EMPTY);
  const [listOpen, setListOpen] = useState(false);
  const [guardianSearch, setGuardianSearch] = useState("");
  const [registered, setRegistered] = useState(false);
  const change = (part: Partial<typeof EMPTY>) => setForm({ ...form, ...part });

  // U-WIN's "registered" message closes by itself.
  useEffect(() => {
    if (!registered) return;
    const timer = setTimeout(() => setRegistered(false), 2500);
    return () => clearTimeout(timer);
  }, [registered]);

  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const yearOk = /^\d{4}$/.test(form.year) && +form.year > 1900 && +form.year <= thisYear;
  // Assumed: U-WIN treats a year of birth less than 18 years ago as a child.
  const forChild = yearOk && thisYear - Number(form.year) < 18;
  const mobileOk = /^\d{10}$/.test(form.mobile) && form.confirm === form.mobile;
  const existing = mobileOk ? data.members.filter((m) => m.mobile === form.mobile) : [];
  const guardian = existing.find((m) => m.refId === form.guardianId);
  const birth = readDate(form.birth);

  function changeYear(year: string) {
    const child = /^\d{4}$/.test(year) && thisYear - Number(year) < 18 && +year <= thisYear;
    // As in the tutorial, the birth date starts as 1 January of that year.
    change({ year, birth: child ? `01/01/${year}` : "", category: "", guardianId: "" });
  }

  function changeBirth(text: string) {
    const date = readDate(text);
    const category = date ? (daysBetween(date, today) < 365 ? "Infant" : "Children") : "";
    change({ birth: text, category });
  }

  function problem(): string {
    if (!/^\d{10}$/.test(form.mobile)) return "Please enter valid mobile number";
    if (form.confirm !== form.mobile) return "Entered Mobile Number Did Not Match";
    if (!yearOk) return "Please enter valid year";
    if (!form.category || !form.name.trim() || !form.gender) return "Fill every box marked *";
    if (existing.length >= 10) return "10 people already use this mobile number";
    if (forChild) {
      if (!birth || birth > today) return "Please enter valid date of birth";
      if (birth.slice(0, 4) !== form.year) return "Date of birth and year do not match";
      if (!form.pvtg || !form.relation) return "Fill every box marked *";
      if (!guardian) return "Please select a guardian from the list for this child";
    } else if (!form.idType || !form.idNumber.trim()) return "Fill every box marked *";
    return "";
  }

  function submit() {
    if (form.category === "Pregnant Woman") return notBuilt();
    const text = problem();
    if (text) return showBad(text);
    const lastId = Math.max(...data.members.map((m) => Number(m.refId)));
    const member: Member = {
      refId: String(lastId + 1).padStart(13, "0"),
      name: form.name.trim(),
      gender: form.gender as Member["gender"],
      birth: forChild ? birth! : `${form.year}-01-01`,
      mobile: form.mobile,
      idType: guardian?.idType ?? form.idType,
      idNumber: guardian?.idNumber ?? form.idNumber.trim(),
      type: forChild ? (form.category as Member["type"]) : "Citizen",
      guardian: guardian?.name,
      father: form.father.trim(),
      weight: form.weight,
      given: {},
    };
    // Only the child joins today's session. The parent is just registered.
    const session = forChild
      ? { ...data.session, [member.refId]: "Scheduled" as const }
      : data.session;
    setData({ ...data, members: [...data.members, member], session });
    showGood("Beneficiary Added Successfully");
    if (forChild) return onChildAdded();
    setForm(EMPTY);
    setRegistered(true);
  }

  const idType = guardian?.idType ?? form.idType;
  const idLabel = idType || "Photo ID Number";

  return (
    <main>
      <h1>
        <button className="plain" aria-label="Back" onClick={onBack}>
          ←
        </button>
        On-Site Registration
      </h1>
      <div className="switch">
        <button className="blue">Mobile Number</button>
        <button className="plain" onClick={notBuilt}>
          ABHA Number
        </button>
        <button className="plain" onClick={notBuilt}>
          Aadhaar Number
        </button>
      </div>

      <div className="form">
        <div>
          <Field label="Mobile Number" required>
            <input
              aria-label="Mobile Number"
              placeholder="+91"
              autoComplete="off"
              value={form.mobile}
              onChange={(event) => change({ mobile: event.target.value, guardianId: "" })}
            />
          </Field>
          <Field label="Confirm Mobile Number" required>
            <input
              aria-label="Confirm Mobile Number"
              placeholder="Confirm Mobile Number"
              className="dots"
              autoComplete="off"
              value={form.confirm}
              onChange={(event) => change({ confirm: event.target.value, guardianId: "" })}
            />
            {form.confirm && form.confirm !== form.mobile && (
              <small role="alert">Entered Mobile Number Did Not Match</small>
            )}
          </Field>
          <Field label="Year of Birth" required>
            <input
              aria-label="Year of Birth"
              placeholder="Year of Birth"
              autoComplete="off"
              value={form.year}
              onChange={(event) => changeYear(event.target.value)}
            />
            {form.year && !yearOk && <small role="alert">Please enter valid year</small>}
          </Field>
          {/* The blank form shows this box too. It goes away when the year is an adult's. */}
          {(forChild || !yearOk) && (
            <Field label="Date of Birth" required>
              <DateBox
                label="Date of Birth"
                value={form.birth}
                min={forChild ? `${form.year}-01-01` : `${thisYear - 17}-01-01`}
                max={forChild && form.year !== String(thisYear) ? `${form.year}-12-31` : today}
                onChange={changeBirth}
              />
            </Field>
          )}
          <Field label="Type of Category" required>
            <Select
              label="Type of Category"
              placeholder="Select from the list"
              options={forChild ? CHILD_TYPES : PARENT_TYPES}
              value={form.category}
              onChange={(category) => change({ category })}
            />
          </Field>
          {(forChild || !form.category) && (
            <fieldset aria-label="PVTG">
              <legend>
                PVTG <em>*</em>
              </legend>
              {["Yes", "No"].map((answer) => (
                <Check
                  key={answer}
                  type="radio"
                  label={answer}
                  checked={form.pvtg === answer}
                  onChange={() => change({ pvtg: answer })}
                />
              ))}
            </fieldset>
          )}
          {existing.length > 0 && (
            <div className="members">
              <button type="button" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
                <span>Existing Members</span>
                {forChild && <span>Select Primary Guardian</span>}
                <span className="arrow" aria-hidden="true" />
              </button>
              {listOpen && (
                <div role="group" aria-label="Existing Members">
                  <input
                    aria-label="Search existing members"
                    placeholder="Search"
                    value={guardianSearch}
                    onChange={(event) => setGuardianSearch(event.target.value)}
                  />
                  {existing
                    .filter((m) => m.name.toLowerCase().includes(guardianSearch.toLowerCase()))
                    .map((m) => (
                      <div key={m.refId} className="member">
                        {forChild ? (
                          <Check
                            type="radio"
                            label={m.name}
                            checked={form.guardianId === m.refId}
                            onChange={() => change({ guardianId: m.refId })}
                          />
                        ) : (
                          <span>{m.name}</span>
                        )}
                        <span>{m.gender}</span>
                        <span>{shortAge(m, today)}</span>
                      </div>
                    ))}
                </div>
              )}
              {forChild && !guardian && (
                <small role="alert">Please select a guardian from the list for this child</small>
              )}
            </div>
          )}
        </div>

        <div>
          <Field label="Full Name" required>
            <input
              aria-label="Full Name"
              placeholder="Full name (as per Aadhaar)"
              autoComplete="off"
              value={form.name}
              onChange={(event) => change({ name: event.target.value })}
            />
          </Field>
          <fieldset aria-label="Gender">
            <legend>
              Gender <em>*</em>
            </legend>
            {GENDERS.map((gender) => (
              <Check
                key={gender}
                type="radio"
                label={gender}
                checked={form.gender === gender}
                onChange={() => change({ gender })}
              />
            ))}
          </fieldset>
          {forChild && (
            <>
              <Field label="Child Weight at Birth In KGs">
                <input
                  aria-label="Child Weight at Birth In KGs"
                  placeholder="Child Weight at Birth In KGs"
                  type="number"
                  min="0"
                  step="0.1"
                  value={form.weight}
                  onChange={(event) => change({ weight: event.target.value })}
                />
              </Field>
              <Field label="Relationship of child to Guardian" required>
                <Select
                  label="Relationship of child to Guardian"
                  placeholder="Relationship of child to Guardian"
                  options={["Mother", "Guardian"]}
                  value={form.relation}
                  onChange={(relation) => change({ relation })}
                />
              </Field>
              <Field label="Father's Name">
                <input
                  aria-label="Father's Name"
                  placeholder="Enter Father's Name"
                  autoComplete="off"
                  value={form.father}
                  onChange={(event) => change({ father: event.target.value })}
                />
              </Field>
            </>
          )}
          <Field label="Photo ID Type" required>
            <Select
              label="Photo ID Type"
              placeholder="Photo ID Type"
              options={ID_TYPES}
              value={idType}
              disabled={!!guardian}
              onChange={(value) => change({ idType: value })}
            />
          </Field>
          <Field label={idLabel} required>
            <input
              aria-label={idLabel}
              placeholder={idLabel}
              className="dots"
              autoComplete="off"
              // The child's ID is copied from the guardian and cannot be changed.
              value={guardian ? guardian.idNumber : form.idNumber}
              disabled={!!guardian}
              onChange={(event) => change({ idNumber: event.target.value })}
            />
          </Field>
        </div>
      </div>
      <div className="bar">
        <button className="blue right" onClick={submit}>
          Submit
        </button>
      </div>

      {registered && (
        <div className="shade center">
          <div
            className="dialog success"
            role="dialog"
            aria-label="Beneficiary Registered Successfully"
          >
            <span className="tick">✓</span>
            <h3>Beneficiary Registered Successfully</h3>
            <p>Looking to add citizen as guardian?</p>
          </div>
        </div>
      )}
    </main>
  );
}

/** "33 yrs" for an adult and "6 m" for a baby, as in the guardian list. */
function shortAge(member: Member, today: string): string {
  const [years, months] = showAge(member.birth, today).split(" ");
  if (!isChild(member) || years !== "0y") return `${parseInt(years)} yrs`;
  return `${parseInt(months)} m`;
}

type FieldProps = { label: string; required?: boolean; children: React.ReactNode };

function Field({ label, required, children }: FieldProps) {
  return (
    <div className="field">
      <span>
        {label} {required && <em>*</em>}
      </span>
      {children}
    </div>
  );
}
