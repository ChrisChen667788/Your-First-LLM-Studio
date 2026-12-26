import React from "react";
import { StudioIcon, type StudioIconName } from "./StudioIcon";

/** A small, neutral illustration for empty surfaces. It carries no result information. */
export function SurfaceSymbol({ name }: { name: StudioIconName }) {
  return (
    <span aria-hidden="true" className="surface-symbol">
      <svg viewBox="0 0 128 76" fill="none" aria-hidden="true">
        <path
          d="M15 38h10m-5-5v10M100 15h8m-4-4v8M88 59h7m-3.5-3.5v7"
          stroke="currentColor"
          strokeLinecap="round"
          strokeWidth="1.6"
          opacity=".6"
        />
        <circle cx="36" cy="61" r="2" fill="currentColor" opacity=".45" />
        <circle cx="109" cy="42" r="2.8" stroke="currentColor" strokeWidth="1.6" opacity=".36" />
      </svg>
      <i>
        <StudioIcon name={name} size={27} />
      </i>
    </span>
  );
}
