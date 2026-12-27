import React, { useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { UpgradeReportInput } from "./upgrade-report";
import type { ReviewProps } from "./ArchiveReviewControls";
import DeliveryReview from "./DeliveryReview";
import StabilityReview from "./StabilityReview";
import type { UpgradeSession } from "./upgrade-session";
import IdentityReview from "./IdentityReview";
import styles from "./AnswerContract.module.css";
import local from "./ArchiveReview.module.css";

export default function ArchiveReview({
  items,
  locale,
  inspect,
  input,
  session,
}: ReviewProps & { input: UpgradeReportInput; session?: UpgradeSession }) {
  const t = interfaceText(locale);
  const [view, setView] = useState<"delivery" | "identity" | "stability">("delivery");
  return (
    <div className={styles.body}>
      <p>
        {t(
          "仅含本场景中题面一致的规则题，按题次统计。盲评不参与。",
          "Counts each matching rule task and round in this scenario. Blind reviews are excluded.",
          "僅含本情境中題面一致的規則題，按題次統計。盲評不參與。",
          "이 시나리오에서 일치하는 규칙 문제를 회차별로 집계합니다. 블라인드 평가는 제외합니다.",
          "このシナリオの一致するルール評価問題を各回ごとに集計します。ブラインド評価は除きます。",
        )}
      </p>
      <div
        role="group"
        aria-label={t("复查项目", "Review area", "複查項目", "검토 항목", "確認項目")}
        className={local.switch}
      >
        <button
          type="button"
          data-show-delivery
          aria-pressed={view === "delivery"}
          onClick={() => setView("delivery")}
        >
          {t("答卷交付", "Answer delivery", "答卷交付", "응답 전달", "回答の受信")}
        </button>
        <button
          type="button"
          data-show-identity
          aria-pressed={view === "identity"}
          onClick={() => setView("identity")}
        >
          {t("运行一致性", "Run consistency", "執行一致性", "실행 일관성", "実行の一貫性")}
        </button>
        <button
          type="button"
          data-show-stability
          aria-pressed={view === "stability"}
          onClick={() => setView("stability")}
        >
          {t("多轮稳定性", "Repeat stability", "多輪穩定性", "반복 안정성", "繰り返しの安定性")}
        </button>
      </div>
      {view === "stability" ? (
        <StabilityReview items={items} locale={locale} inspect={inspect} session={session} />
      ) : view === "delivery" ? (
        <DeliveryReview items={items} locale={locale} inspect={inspect} />
      ) : (
        <IdentityReview items={items} locale={locale} inspect={inspect} input={input} />
      )}
    </div>
  );
}
