import type { ReactNode } from "react";

type Props = { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode };

/** The panel that slides in from the right. */
export default function SidePanel({ title, onClose, children, footer }: Props) {
  return (
    <div className="shade">
      <aside role="dialog" aria-label={title}>
        <div className="panel-title">
          <h2>{title}</h2>
          <button className="plain" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="panel-body">{children}</div>
        {footer && <div className="panel-footer">{footer}</div>}
      </aside>
    </div>
  );
}

/** The circle that shows which of the 3 steps we are on. */
export function Steps({ step, title, next }: { step: number; title: string; next: string }) {
  return (
    <div className="steps">
      <span
        className="ring"
        style={{ background: `conic-gradient(#4a5bc4 ${step * 120}deg, #ddd 0)` }}
      >
        <b>{step}/3</b>
      </span>
      <div>
        <strong>{title}</strong>
        <span>Next: {next}</span>
      </div>
    </div>
  );
}
