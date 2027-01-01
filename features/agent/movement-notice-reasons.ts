import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import type { NoticeReasons } from "./movement-notice-graph";
export function noticeReasons(locale: string) {
  const t = interfaceText(normalizeLocale(locale));
  return {
    conflict: t(
      "同号异版，待选原件",
      "Conflicting revisions. Choose a source.",
      "同號異版，待選原件",
      "같은 번호의 다른 판본입니다. 원본을 선택하세요.",
      "同じ番号に異なる版があります。原本を選択してください。",
    ),
    references: t(
      "缺少前版或撤回对象",
      "Specify the prior revision or withdrawal target.",
      "缺少前版或撤回對象",
      "이전 버전 또는 철회 대상 누락",
      "前版または撤回対象が不明",
    ),
    sequence: t(
      "生效时间早于前版",
      "Effective before the prior revision",
      "生效時間早於前版",
      "이전 버전보다 먼저 발효됨",
      "前版より早く発効",
    ),
    ambiguous: t("顺序未核实", "Sequence unverified", "順序未核實", "순서 미확인", "順序未確認"),
    cycle: t("版本引用成环", "Circular revision chain", "版本循環引用", "순환 참조", "版の循環参照"),
    precision: t(
      "日期跨越期间边界，需精确时间",
      "The date overlaps a period boundary. Enter a time.",
      "日期跨越期間邊界，需精確時間",
      "기간 경계에 걸칩니다. 시각을 입력하세요.",
      "期間の境界です。時刻を入力してください。",
    ),
    unknown: t(
      "变更类型待核实",
      "Confirm the change type.",
      "變更類型待核實",
      "변경 유형 확인 필요",
      "変更の種類を要確認",
    ),
    dates: t(
      "收到时间早于发布",
      "Received before publication",
      "收到時間早於發布",
      "게시 전 수신",
      "発行前に受信",
    ),
    dependency: t(
      "前置通知待核",
      "Prior notice unresolved",
      "前置通知待核",
      "선행 통지 미확인",
      "前の通知が未確認",
    ),
    detached: t(
      "找不到前置通知",
      "Prior notice unavailable",
      "找不到前置通知",
      "선행 통지 없음",
      "前の通知なし",
    ),
  } satisfies NoticeReasons;
}
