import type { ComponentPropsWithoutRef } from "react";
import { StudioIcon } from "./StudioIcon";

/** Keep the browser's menu, keyboard navigation and form semantics for long option labels. */
export function StudioSelect(props: Omit<ComponentPropsWithoutRef<"select">, "multiple" | "size">) {
  return (
    <span className="studio-picker">
      <select {...props} />
      <StudioIcon name="down" size={16} />
    </span>
  );
}
