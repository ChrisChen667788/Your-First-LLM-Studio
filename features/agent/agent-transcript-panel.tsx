"use client";

import type { ComponentProps, RefObject } from "react";
import type { getDictionary } from "@/lib/i18n";
import type { AgentTurn } from "./session-model";
import { AgentTranscriptTurnCard } from "./agent-transcript-turn-card";
import { TranscriptFollowBanner } from "./transcript-follow-banner";

type AgentDictionary = ReturnType<typeof getDictionary>;
type AgentTranscriptTurnCardSharedProps = Omit<
  ComponentProps<typeof AgentTranscriptTurnCard>,
  "turn" | "turnIndex" | "locale" | "dictionary" | "pending"
>;

type AgentTranscriptPanelProps = AgentTranscriptTurnCardSharedProps & {
  locale: string;
  dictionary: AgentDictionary;
  turns: AgentTurn[];
  transcriptRef: RefObject<HTMLDivElement>;
  transcriptPinnedToBottom: boolean;
  unseenTranscriptTurns: number;
  pending: boolean;
  pendingTargetLabel: string;
  onTranscriptScroll: () => void;
  onJumpToLatestTranscript: () => void;
};

export function AgentTranscriptPanel({
  locale,
  dictionary,
  turns,
  transcriptRef,
  transcriptPinnedToBottom,
  unseenTranscriptTurns,
  pending,
  pendingTargetLabel,
  onTranscriptScroll,
  onJumpToLatestTranscript,
  ...turnCardProps
}: AgentTranscriptPanelProps) {
  return (
    <>
      <div
        ref={transcriptRef}
        onScroll={onTranscriptScroll}
        className={`overflow-y-auto overscroll-contain px-5 py-5 text-sm leading-7 ${turns.length ? "h-[58vh] min-h-[320px] max-h-[76vh]" : "min-h-24"}`}
      >
        {turns.length === 0 ? (
          <p className="py-3 text-sm text-slate-400">{dictionary.agent.transcriptReady}</p>
        ) : (
          <div className="space-y-6">
            {turns.map((turn, turnIndex) => (
              <AgentTranscriptTurnCard
                key={turn.id}
                locale={locale}
                dictionary={dictionary}
                turn={turn}
                turnIndex={turnIndex}
                pending={pending}
                {...turnCardProps}
              />
            ))}

            {pending ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-4 text-sm leading-7 text-slate-400">
                <p role="status">
                  {dictionary.agent.processingWith} {pendingTargetLabel}…
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {!transcriptPinnedToBottom ? (
        <TranscriptFollowBanner
          locale={locale}
          pending={pending}
          unseenTranscriptTurns={unseenTranscriptTurns}
          onJumpToLatest={onJumpToLatestTranscript}
        />
      ) : null}
    </>
  );
}
