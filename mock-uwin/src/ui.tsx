// Small building blocks used on several screens.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { readDate, showDate, toIso } from "./dates.ts";

/** Close a pop-up when the user clicks anywhere outside it. */
function useClickOutside(onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const check = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onOutside();
    };
    document.addEventListener("mousedown", check);
    return () => document.removeEventListener("mousedown", check);
  });
  return ref;
}

type SelectProps = {
  label: string;
  placeholder?: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

/** A drop-down list. U-WIN draws its own list instead of using the browser's. */
export function Select({ label, placeholder, options, value, onChange, disabled }: SelectProps) {
  const [open, setOpen] = useState(false);
  const ref = useClickOutside(() => setOpen(false));
  return (
    <div className="select" ref={ref}>
      <button
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        disabled={disabled}
        className={value ? "" : "placeholder"}
        onClick={() => setOpen(!open)}
      >
        {value || placeholder}
        <span className="arrow" aria-hidden="true" />
      </button>
      {open && (
        <div role="listbox" aria-label={label} className="options">
          {options.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option === value}
              key={option}
              onClick={() => {
                onChange(option);
                setOpen(false);
              }}
            >
              {option}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type CheckProps = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  type?: "checkbox" | "radio";
};

export function Check({ label, checked, onChange, disabled, type = "checkbox" }: CheckProps) {
  return (
    <label className={disabled ? "check disabled" : "check"}>
      <input
        type={type}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

type DateBoxProps = {
  label: string;
  value: string; // the text in the box, dd/mm/yyyy
  onChange: (text: string) => void;
  min: string;
  max: string;
};

const MONTH_NAMES = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");

/** A date box that can be typed in, with a calendar button. */
export function DateBox({ label, value, onChange, min, max }: DateBoxProps) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState({ year: 0, month: 1 });
  const ref = useClickOutside(() => setOpen(false));

  function openCalendar() {
    const [year, month] = (readDate(value) ?? max).split("-").map(Number);
    setShown({ year, month });
    setOpen(!open);
  }

  function moveMonth(step: number) {
    const date = new Date(Date.UTC(shown.year, shown.month - 1 + step, 1));
    setShown({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });
  }

  const firstWeekday = new Date(Date.UTC(shown.year, shown.month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(shown.year, shown.month, 0)).getUTCDate();

  return (
    <div className="datebox" ref={ref}>
      <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <button type="button" aria-label={`Open calendar for ${label}`} onClick={openCalendar}>
        <Icon name="calendar" />
      </button>
      {open && (
        <div className="calendar" role="dialog" aria-label={`Calendar for ${label}`}>
          <div className="calendar-top">
            <span>
              {MONTH_NAMES[shown.month - 1]} {shown.year}
            </span>
            <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}>
              ‹
            </button>
            <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}>
              ›
            </button>
          </div>
          <div className="days">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
              <small key={day}>{day}</small>
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const iso = toIso(shown.year, shown.month, i + 1);
              return (
                <button
                  type="button"
                  key={iso}
                  aria-label={showDate(iso)}
                  disabled={iso < min || iso > max}
                  className={showDate(iso) === value ? "chosen" : ""}
                  style={i === 0 ? { gridColumnStart: firstWeekday + 1 } : undefined}
                  onClick={() => {
                    onChange(showDate(iso));
                    setOpen(false);
                  }}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** A label above a value, as on U-WIN's summary cards. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="detail">
      <small>{label}</small>
      <b>{children}</b>
    </div>
  );
}

const ICONS = {
  undo: "M9 5 3 10.500 9 16v-4h5a4 4 0 0 1 0 8H8v2h6a6 6 0 0 0 0-12H9V5Z",
  download: "M11 3h2v9h4l-5 5-5-5h4V3ZM5 19h14v2H5v-2Z",
  calendar:
    "M7 2v2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7ZM5 9h14v10H5V9Zm7 4h5v5h-5v-5Z",
  person:
    "M14 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3 0-8 1.300-8 4v2h16v-2c0-2.700-5-4-8-4ZM5 10V7H3v3H0v2h3v3h2v-3h3v-2H5Z",
  search:
    "M10 3a7 7 0 1 0 4.300 12.500l5.100 5.100 1.200-1.200-5.100-5.100A7 7 0 0 0 10 3Zm0 1.800a5.200 5.200 0 1 1 0 10.400 5.200 5.200 0 0 1 0-10.400Z",
  edit: "M3 17.200V21h3.800L17.800 10 14 6.200 3 17.200ZM20.700 7a1 1 0 0 0 0-1.400l-2.300-2.300a1 1 0 0 0-1.400 0L15.200 5 19 8.800 20.700 7Z",
};

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}
