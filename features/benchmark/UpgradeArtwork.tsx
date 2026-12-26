import React, { useId } from "react";

/** Small, decorative paper icons for empty workspaces. No sample metrics. */
export function UpgradeArtwork({ kind }: { kind: "history" | "restore" | "suite" }) {
  const id = useId();
  return (
    <svg viewBox="0 0 120 92" className="eval-artwork" width="116" height="88" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="var(--paper)" />
          <stop offset="1" stopColor="var(--selected)" />
        </linearGradient>
      </defs>
      <ellipse cx="61" cy="79" rx="40" ry="5" fill="var(--line)" opacity=".48"/>
      <rect x="35" y="14" width="48" height="61" rx="8" transform="rotate(-15 59 45)" fill="var(--selected)" stroke="var(--control)"/>
      <g transform="rotate(7 64 44)">
        <rect x="42" y="12" width="48" height="62" rx="8" fill={`url(#${id})`} stroke="var(--control)"/>
        <path d="M53 26h16" stroke="var(--blue)" strokeWidth="3.5" strokeLinecap="round"/>
        <path d="M53 36h25M53 44h25M53 52h14" stroke="var(--control)" strokeWidth="3" strokeLinecap="round"/>
      </g>
      {kind === "restore" && <path d="M24 42h23l5 6h43l-5 22a7 7 0 0 1-7 6H34a7 7 0 0 1-7-6L22 45a3 3 0 0 1 2-3Z" fill={`url(#${id})`} stroke="var(--control)" />}
      <g transform="translate(84 62)" strokeLinejoin="round" strokeLinecap="round" strokeWidth="2">
        <circle r="15" fill="var(--action)" stroke="var(--paper)" strokeWidth="3" />
        {kind === "history" ? <path d="M-7-6v5h5M-7-1a7 7 0 1 1 1 5M0-4V0l3 2" stroke="white" strokeWidth="1.6"/>
          : kind === "restore" ? <path d="M0 6V-6m-5 5 5-5 5 5" stroke="white"/>
          : <path d="M-3-6 6 0l-9 6Z" fill="white" stroke="white"/>}
      </g>
    </svg>
  );
}
