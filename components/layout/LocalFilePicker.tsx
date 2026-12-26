"use client";

type FilePickerProps = {
  label: string;
  onFiles: (files: File[]) => unknown;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  className?: string;
  hint?: string;
};

/** Native picker, localized caption. Re-selecting the same file also triggers a read. */
export function LocalFilePicker({
  label,
  onFiles,
  accept = ".json,application/json",
  multiple,
  disabled,
  className = "",
  hint,
}: FilePickerProps) {
  return (
    <label
      className={
        "relative inline-flex min-h-10 max-w-full items-center justify-center gap-2 rounded-lg border border-[var(--control)] bg-[var(--paper)] px-3 py-2 text-sm text-[var(--blue)] focus-within:ring-2 focus-within:ring-[var(--blue)] focus-within:ring-offset-2 " +
        (disabled ? "cursor-not-allowed opacity-60 " : "cursor-pointer hover:border-[var(--blue)] ") +
        className
      }
    >
      <svg
        aria-hidden="true"
        className="shrink-0"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v1H6l-3 9z" />
        <path d="M3 19h16l3-9h-3" />
      </svg>
      {label}
      {hint && <span className="text-xs text-slate-400">{hint}</span>}
      <input
        className="sr-only"
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void onFiles(files);
        }}
      />
    </label>
  );
}
