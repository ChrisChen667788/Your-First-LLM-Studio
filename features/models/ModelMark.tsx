import { useId } from "react";

/** A small, brand-independent silhouette shared by the catalog and runtime. */
export function ModelMark({ adapter = false, external = false }: { adapter?: boolean; external?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="mw-mark" viewBox="0 0 44 44" width="44" height="44" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="10" y1="5" x2="31" y2="37" gradientUnits="userSpaceOnUse">
          <stop stopColor="currentColor" stopOpacity=".52" />
          <stop offset="1" stopColor="currentColor" />
        </linearGradient>
      </defs>
      <g strokeLinejoin="round" strokeWidth="1.3">
        <path d="m22 16 13 7v5l-13 7-13-7v-5Z" fill={"url(#" + id + ")"} stroke="currentColor"/>
        <path d="m22 12 13 7v4l-13 7-13-7v-4Z" fill="currentColor" stroke="var(--paper)" />
        <path d="m22 8 13 7v4l-13 7-13-7v-4Z" fill={"url(#" + id + ")"} stroke="var(--paper)" />
        <path d="m9 15 13 7 13-7M22 22v4" stroke="var(--paper)" />
        {adapter && <path d="m17 15 5-2.7 5 2.7-5 2.7Z" fill="var(--paper)" />}
        {external && <circle cx="22" cy="15" r="2" fill="var(--paper)" />}
      </g>
    </svg>
  );
}
