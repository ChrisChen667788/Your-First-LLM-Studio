"use client";

import type { ReactNode } from "react";

type AgentWorkbenchSidebarProps = {
  identity: { eyebrow: string; title: string; subtitle: string };
  children: ReactNode;
};

export function AgentWorkbenchSidebar({
  identity,
  children,
}: AgentWorkbenchSidebarProps) {
  return <aside className="cc-card cc-stack cc-side" aria-label={identity.title}>{children}</aside>;
}
