"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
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
  const ui = useInterfaceText();
  return (
    <>
      <div
        ref={transcriptRef}
        onScroll={onTranscriptScroll}
        className="cc-transcript"
        hidden={!turns.length && !pending}
        tabIndex={0}
        role="region"
        aria-label={ui("对话记录", "Messages", "對話記錄", "대화 기록", "会話履歴")}
      >
        <div className="cc-thread">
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

          {pending && (
            <p role="status" className="cc-generating">
              <span className="cc-busy" aria-hidden="true" />
              {dictionary.agent.processingWith} {pendingTargetLabel}…
            </p>
          )}
        </div>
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
