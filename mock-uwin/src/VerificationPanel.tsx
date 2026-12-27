// Checks who the person is: identification, then personal details and OTP.

import { useEffect, useState } from "react";
import { isChild, type Member } from "./data.ts";
import { showAge, todayIso } from "./dates.ts";
import SidePanel, { Steps } from "./SidePanel.tsx";
import { Check, DateBox, Detail, Select } from "./ui.tsx";

const REFERENCE_ID = "Last 4 Digits Of Beneficiary Reference ID";
const YEAR_OF_BIRTH = "Year Of Birth";
const AUTH_TYPES = [REFERENCE_ID, "Multifactorial Password", YEAR_OF_BIRTH];

type Props = {
  member: Member;
  onClose: () => void;
  onVerified: () => void;
  showGood: (text: string) => void;
  showBad: (text: string) => void;
  notBuilt: () => void;
};

export default function VerificationPanel(props: Props) {
  const { member, onClose, onVerified, showGood, showBad, notBuilt } = props;
  const [step, setStep] = useState<"identification" | "details" | "verified">("identification");
  const [weight, setWeight] = useState("");
  const [father, setFather] = useState("");
  const [hbDate, setHbDate] = useState("");
  const [hbValue, setHbValue] = useState("");
  const [counselled, setCounselled] = useState("");
  const [pvtg, setPvtg] = useState(false);
  const [otpSkipped, setOtpSkipped] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [authType, setAuthType] = useState("");
  const [answer, setAnswer] = useState("");
  const [seconds, setSeconds] = useState(180);

  // Count down the "Resend code" timer.
  useEffect(() => {
    if (step !== "details") return;
    const timer = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [step]);

  function verify() {
    if (!otpSkipped) return showBad("The practice site sends no OTP. Use skip OTP.");
    if (!confirmed) return showBad("Tick the box to confirm that the OTP was not received");
    const answers: Record<string, string> = {
      [YEAR_OF_BIRTH]: member.birth.slice(0, 4),
      [REFERENCE_ID]: member.refId.slice(-4),
    };
    if (!authType) return showBad("Select Authentication Type");
    if (answer.trim() !== answers[authType]) return showBad(`${authType} does not match`);
    setStep("verified");
    showGood("Beneficiary Verified Successfully!");
  }

  if (step === "identification") {
    return (
      <SidePanel title="Member Verification" onClose={onClose}>
        <Steps step={1} title="Identification" next="Personal Details" />
        <div className="switch">
          <button className="blue">MANUAL VERIFICATION</button>
          <button className="plain" onClick={notBuilt}>
            AADHAAR EKYC
          </button>
        </div>
        <label className="field">
          <span>
            Photo ID Type <em>*</em>
          </span>
          <input value={member.idType} disabled />
        </label>
        <label className="field">
          <span>
            Photo ID Number <em>*</em>
          </span>
          <input value="••••••••••••" disabled />
        </label>
        <button className="upload" onClick={notBuilt}>
          UPLOAD PHOTO ID FILE
          <small>Click &amp; Upload</small>
        </button>
        <button className="blue wide" onClick={() => setStep("details")}>
          Continue ›
        </button>
      </SidePanel>
    );
  }

  if (step === "verified") {
    return (
      <SidePanel
        title="Member Verification"
        onClose={() => {
          onVerified();
          onClose();
        }}
      >
        <div className="success">
          <span className="tick">✓</span>
          <h3>Member Verified Successfully</h3>
        </div>
        <div className="card two">
          <Detail label="NAME">{member.name}</Detail>
          <Detail label="MOBILE NUMBER">{member.mobile}</Detail>
          <Detail label="AGE / GENDER">
            {showAge(member.birth, todayIso())} / {member.gender}
          </Detail>
          <Detail label="CATEGORY">{member.type}</Detail>
          <Detail label="PHOTO ID">
            {member.idType} / {member.idNumber.slice(-4)}
          </Detail>
          {member.guardian && <Detail label="MOTHER / GUARDIAN">{member.guardian}</Detail>}
          {member.father && <Detail label="FATHER NAME">{member.father}</Detail>}
        </div>
        <div className="bar">
          <button className="blue right" onClick={onVerified}>
            Continue ›
          </button>
        </div>
      </SidePanel>
    );
  }

  return (
    <SidePanel
      title="Member Details"
      onClose={onClose}
      footer={
        <button className="blue wide" onClick={verify}>
          Verify &amp; Continue
        </button>
      }
    >
      <Steps step={2} title="Personal Details" next="Vaccination Details" />
      <Detail label={member.idType}>********{member.idNumber.slice(-4)}</Detail>
      <Detail label="Name">{member.name}</Detail>
      <Detail label="Gender">{member.gender}</Detail>
      {/* Details given at registration are shown as text. Missing ones get a box. */}
      {member.weight && <Detail label="Child Weight">{member.weight} Kg</Detail>}
      {member.father && <Detail label="Father Name">{member.father}</Detail>}
      {isChild(member) && (
        <>
          {!member.weight && (
            <label className="field">
              <span>Child Weight at Birth In KG’s</span>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="Child Weight at Birth In KG’s"
                value={weight}
                onChange={(event) => setWeight(event.target.value)}
              />
            </label>
          )}
          {!member.father && (
            <label className="field">
              <span>Father Name</span>
              <input
                placeholder="Enter Father’s Name"
                value={father}
                onChange={(event) => setFather(event.target.value)}
              />
            </label>
          )}
        </>
      )}
      <fieldset aria-label="PVTG">
        <legend>
          PVTG <em>*</em>
        </legend>
        <Check type="radio" label="Yes" checked={pvtg} onChange={() => setPvtg(true)} />
        <Check type="radio" label="No" checked={!pvtg} onChange={() => setPvtg(false)} />
      </fieldset>
      {/* Seen for an infant in the tutorial, but not for the older child in the recording. */}
      {member.type === "Infant" && (
        <>
          <div className="field">
            <span>Date Of Hb Testing</span>
            <DateBox
              label="Date Of Hb Testing"
              value={hbDate}
              min={member.birth}
              max={todayIso()}
              onChange={setHbDate}
            />
          </div>
          <label className="field">
            <span>Hb Value (g/dL)</span>
            <input value={hbValue} onChange={(event) => setHbValue(event.target.value)} />
          </label>
          <fieldset aria-label="Whether Counselling has been done?">
            <legend>Whether Counselling has been done?</legend>
            {["Yes", "No"].map((answer) => (
              <Check
                key={answer}
                type="radio"
                label={answer}
                checked={counselled === answer}
                onChange={() => setCounselled(answer)}
              />
            ))}
          </fieldset>
        </>
      )}
      <p>
        OTP has been sent to mobile number ******{member.mobile.slice(-4)} <em>*</em>
      </p>
      <div className="otp">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <input key={n} aria-label={`OTP digit ${n}`} maxLength={1} autoComplete="off" />
        ))}
      </div>
      <p className="hint">Didn't get a code? Resend code in {seconds}s</p>
      <p className="warn">
        Do you want to{" "}
        <button className="link underline" onClick={() => setOtpSkipped(true)}>
          skip OTP
        </button>
        ?
      </p>
      {otpSkipped && (
        <Check
          label="I hereby confirm that the beneficiary did not receive the One Time Password (OTP)"
          checked={confirmed}
          onChange={setConfirmed}
        />
      )}
      {otpSkipped && confirmed && (
        <div className="field">
          <span>
            Select Authentication Type <em>*</em>
          </span>
          <Select
            label="Select Authentication Type"
            placeholder="Select from the list"
            options={AUTH_TYPES}
            value={authType}
            onChange={(value) => {
              setAuthType(value);
              setAnswer("");
            }}
          />
        </div>
      )}
      {otpSkipped && confirmed && authType && (
        <label className="field">
          <span>{authType === YEAR_OF_BIRTH ? "Year of Birth" : authType}</span>
          <input
            placeholder={authType === YEAR_OF_BIRTH ? "Year of Birth" : authType}
            autoComplete="off"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
        </label>
      )}
    </SidePanel>
  );
}
