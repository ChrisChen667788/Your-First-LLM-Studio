"use client";

import type { AgentWorkbenchMode } from "@/lib/agent/types";

export function AgentWorkbenchPromptStrip({
  locale,
  mode,
  starterPrompts,
  onSelectPrompt,
}: {
  locale: string;
  mode: AgentWorkbenchMode;
  starterPrompts: string[];
  onSelectPrompt: (prompt: string) => void;
}) {
  if (mode !== "chat" || !starterPrompts.length) return null;
  return (
    <div role="group" aria-label={locale.startsWith("en") ? "Examples" : "示例问题"} className="flex flex-wrap gap-2 border-b border-white/10 px-5 py-3">
      {starterPrompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          onClick={() => onSelectPrompt(prompt)}
          className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-left text-xs text-slate-300 hover:border-cyan-400/30 hover:text-white"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}
