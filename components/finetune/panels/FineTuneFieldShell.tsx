import type { ReactNode } from "react";

type FineTuneFieldShellProps = {
  label: string;
  helper: string;
  children: ReactNode;
  className?: string;
};

export function FineTuneFieldShell({
  label,
  helper,
  children,
  className = "",
}: FineTuneFieldShellProps) {
  return (
    <label className={`block ${className}`}>
      <span className="tune-label">{label}</span>
      <span className="tune-input">{children}</span>
      {helper && <span className="tune-help">{helper}</span>}
    </label>
  );
}
