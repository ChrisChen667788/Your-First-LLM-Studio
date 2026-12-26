import type { ReactNode } from "react";

type StudioAccent = "cyan" | "emerald" | "amber" | "orange";

function classes(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function StudioSurface({
  children,
  className,
}: {
  accent?: StudioAccent;
  children: ReactNode;
  className?: string;
}) {
  return (
    <main
      className={classes(
        "workbench px-3 py-5 sm:px-5 xl:px-6 2xl:px-8",
      )}
    >
      <div
        className={classes("mx-auto w-full max-w-[1960px]", className)}
      >
        {children}
      </div>
    </main>
  );
}

export function StudioIdentityBand({
  title,
  description,
  side,
  className,
}: {
  accent?: StudioAccent;
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  side?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={classes(
        "flex flex-wrap items-center justify-between gap-4 py-1",
        className,
      )}
    >
      <div>
        <h1 className="text-2xl font-semibold text-white">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {description}
          </p>
        ) : null}
      </div>
      {side ? <div>{side}</div> : null}
    </header>
  );
}

export function StudioSegmentedChips({
  labels,
  className,
  wide = true,
}: {
  labels: ReactNode[];
  className?: string;
  wide?: boolean;
}) {
  return (
    <div
      className={classes(
        "grid gap-2 text-xs text-slate-300 sm:grid-cols-3",
        wide && "2xl:min-w-[520px]",
        className,
      )}
    >
      {labels.map((label, index) => (
        <span
          key={index}
          className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-center font-semibold"
        >
          {label}
        </span>
      ))}
    </div>
  );
}
