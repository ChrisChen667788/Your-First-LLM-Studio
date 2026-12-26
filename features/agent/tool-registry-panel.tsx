"use client";

import { useLocale } from "@/components/layout/LocaleProvider";
import { agentToolSpecs } from "@/lib/agent/catalog";
import { getLocalizedToolDescription, type AppLocale } from "@/lib/i18n";
import { TicketReplayPanel } from "./ticket-replay-panel";

export function AgentToolRegistryPanel({ locale }: { locale: AppLocale }) {
  const { dictionary } = useLocale();
  return (
    <details className="cc-disclosure">
      <summary>{dictionary.agent.toolRegistry} · {agentToolSpecs.length}</summary>
      <small>{dictionary.agent.toolsAvailable}</small>
      <div className="mt-4 space-y-3">
        <TicketReplayPanel locale={locale} />
        {agentToolSpecs.map((tool) => (
          <div key={tool.name} className="rounded-2xl border border-white/10 bg-black/20 p-3">
            <p className="font-mono text-xs text-cyan-300">{tool.name}</p>
            <p className="mt-2 text-sm leading-6 text-slate-400">{getLocalizedToolDescription(locale, tool.name, tool.description)}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
