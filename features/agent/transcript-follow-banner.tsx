"use client";

import { ConversationIcon } from "@/components/agent/ConversationControls";

type TranscriptFollowBannerProps = {
  locale: string;
  pending: boolean;
  unseenTranscriptTurns: number;
  onJumpToLatest: () => void;
};

export function TranscriptFollowBanner({
  locale,
  pending,
  unseenTranscriptTurns,
  onJumpToLatest,
}: TranscriptFollowBannerProps) {
  const isEnglish = locale.startsWith("en");

  return (
    <div className="cc-row cc-follow">
      <small role="status">
        {pending
          ? isEnglish
            ? "Still generating. Auto-scroll paused."
            : "正在生成，已暂停自动滚动。"
          : isEnglish
            ? "Auto-scroll paused"
            : "已暂停自动滚动"}
      </small>
      <button type="button" className="cc-link" onClick={onJumpToLatest}>
        <ConversationIcon name="down" />
        {isEnglish ? "Jump to latest" : "回到最新"}
        {unseenTranscriptTurns > 0 && " (" + unseenTranscriptTurns + ")"}
      </button>
    </div>
  );
}
