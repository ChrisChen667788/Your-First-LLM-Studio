"use client";

import type { ComponentProps } from "react";
import {
  CompareLanePreviewPanel,
  CompareRunHandoffPanel,
} from "@/features/compare/components";

type CompareWorkbenchSidebarProps = ComponentProps<
  typeof CompareLanePreviewPanel
> &
  ComponentProps<typeof CompareRunHandoffPanel>;

export function CompareWorkbenchSidebar(props: CompareWorkbenchSidebarProps) {
  return (
    <aside className="space-y-5 2xl:sticky 2xl:top-5 2xl:self-start">
      <CompareLanePreviewPanel {...props} />
      <CompareRunHandoffPanel {...props} />
    </aside>
  );
}
