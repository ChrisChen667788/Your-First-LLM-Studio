import { workCopy } from "./workload-copy";
export function adoptionCopy(locale: string) {
  const c = workCopy(locale),
    t = c.t;
  return {
    ...c,
    dayLabel: (n: number) => t("第 " + n + " 天", "Day " + n, "第 " + n + " 天", n + "일차", n + " 日目"),
    compareAgain: t("核对原件", "Verify materials", "核對原件", "원본 확인", "原本を照合"),
    changedFile: t(
      "材料版本、顺序或选段与标记不符。请重选原件，或清空本次材料后另记。",
      "The version, order or selection changed. Restore the originals or clear materials and start separately.",
      "版本、順序或選段不符。請重選原件，或清空材料另記。",
      "자료 버전, 순서 또는 선택이 다릅니다. 원본을 다시 선택하거나 새로 시작하세요.",
      "版・順序・範囲が異なります。元の資料を選び直すか、消去して別に記録してください。",
    ),
    steps: [
      t("选工作", "Job", "選工作", "작업", "作業"),
      t("找回复", "Replies", "找回覆", "답변", "回答"),
      t("对成稿", "Final", "對成稿", "최종본", "完成稿"),
      t("确认交付", "Confirm", "確認交付", "전달 확인", "納品を確認"),
    ],
    next: t("继续", "Continue", "繼續", "계속", "次へ"),
    change: t("换一件", "Change job", "換一件", "다른 작업", "別の作業"),
    titleText: t(
      "从聊天和成稿补记",
      "Review a delivery",
      "從聊天和成稿補記",
      "대화와 최종본 대조",
      "会話と完成稿の照合",
    ),
    draft: t("仅有回复", "Draft only", "僅有回覆", "초안만", "回答のみ"),
    final: t("已有成稿", "Final available", "已有成稿", "최종본 있음", "完成稿あり"),
    statement: t("本人陈述", "Self-reported", "本人陳述", "직접 보고", "本人申告"),
    content: t(
      "材料只在此页核对。切换到其他工作区、关闭或清除会丢弃原文。",
      "Texts stay here. Leaving this view, closing or clearing removes them.",
      "材料僅在此頁核對。離開、關閉或清除會丟棄原文。",
      "다른 화면으로 이동하거나 닫거나 지우면 원문이 사라집니다.",
      "原文はこの画面のみ。移動、終了、消去で破棄します。",
    ),
    from: t("原模型", "Original", "原模型", "이전 모델", "従来のモデル"),
    pendingText: t("待核记录", "Pending review", "待核紀錄", "확인 대기", "未確認の記録"),
    resetText: t("清空本次材料", "Clear materials", "清空本次材料", "자료 지우기", "資料を消去"),
    conflictText: t("有分歧", "Conflict", "有分歧", "불일치", "相違"),
    same: t("一致", "Agrees", "一致", "일치", "一致"),
    different: t("有分歧", "Conflict", "有分歧", "불일치", "相違"),
    parent: t("交付记录", "Delivery", "交付紀錄", "전달 기록", "納品記録"),
    how: {
      delivery: t("本次交付", "This delivery", "本次交付", "이번 전달", "今回の納品"),
      revision: t("原交付的修订", "Revision of this delivery", "原交付的修訂", "기존 작업 수정", "納品後の改訂"),
      copy: t("仅为副本", "Copy only", "僅為副本", "복사본만", "複製のみ"),
    },
    work: t("任务类别", "Task category", "工作類別", "작업 유형", "作業分類"),
    newJob: t("新记录", "New entry", "新紀錄", "새 기록", "新規記録"),
    redoText: t("下周返工", "Reworked next week", "下週返工", "다음 주 재작업", "翌週の手戻り"),
    relation: t("与原记录的关系", "Relationship", "與原紀錄的關係", "기존 기록과의 관계", "元の記録との関係"),
    select: t("选择这件工作", "Review this job", "選擇這件工作", "이 작업 선택", "この作業を照合"),
    drop: t("撤回关联", "Remove link", "撤回關聯", "연결 취소", "関連を解除"),
    batch: t("撤回整批", "Undo batch", "撤回整批", "일괄 취소", "一括で戻す"),
    correction: t(
      "后续修订保留，请核对",
      "Later edits kept. Verify them.",
      "保留後續修訂，請核對",
      "후속 수정 유지, 확인 필요",
      "後の変更は保持。要確認",
    ),
    rejected: t(
      "请核对来源顺序、归属、结果和工时。未确认的项目不会写入。",
      "Check order, attribution, outcome and times. Unconfirmed entries stay out.",
      "請核對來源順序、歸屬、結果與工時。未確認項目不會寫入。",
      "출처 순서, 기여자, 결과, 시간을 확인하세요. 미확인 항목은 기록되지 않습니다.",
      "出典順、担当、結果と時間を確認。未確認の項目は記録されません。",
    ),
  };
}
export type Copy = ReturnType<typeof adoptionCopy>;
// Two deliveries share the introduction but have different boundaries.
export function lesson(locale: string) {
  const { t } = workCopy(locale);
  const intro = t(
    "本周进度正常。",
    "On schedule this week.",
    "本週進度正常。",
    "이번 주 일정은 정상입니다.",
    "今週は予定通りです。",
  );
  const table = "| ID | " + t("数量", "Count", "數量", "수량", "数量") + " |\n| --- | --- |\n| 007 | 11 |";
  const note = t(
    "备注由项目组补充。",
    "Note added by the team.",
    "備註由專案組補充。",
    "팀이 비고를 추가했습니다.",
    "注記はチームが追記。",
  );
  return {
    intro,
    table,
    note,
    text: [intro, table, note].join("\n\n"),
    sources: [intro, intro, table, table.slice(0, -5)].map((text, i) => ({
      text,
      turn: i + 1,
      id: "sample" + i,
      origin: "lm" as const,
      complete: i !== 3,
      label: ["B", "B · " + t("副本", "Copy", "副本", "사본", "複製"), "A", "B"][i],
    })),
  };
}
