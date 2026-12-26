import React from "react";

/** The studio mark is also engraved in the workbench illustration. */
export function StudioMark() {
  return (
    <i aria-hidden="true" className="studio-mark">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M8.5 9H33l-4.8 6H8.5Z" fill="#fff" />
        <path d="M8.5 17.5h18l-4.8 6H8.5Z" fill="#dcedff" />
        <path d="M8.5 26H20l-4.8 6H8.5Z" fill="#b5edff" />
      </svg>
    </i>
  );
}
