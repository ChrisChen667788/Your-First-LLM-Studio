import { adoptionCopy } from "./adoption-copy";
import { impactWords } from "./adoption-impact-copy";
export function revisionWords(locale: string) {
  const c = impactWords(locale),
    t = c.t;
  return {
    ...c,
    dayLabel: adoptionCopy(locale).dayLabel,
    addCheck: c.add,
    kinds: {
      draft: t("草稿", "Draft", "草稿", "초안", "下書き"),
      review: t("审阅稿", "For review", "審閱稿", "검토본", "確認用"),
      sent: t("已发稿", "Sent", "已發稿", "발송본", "送付済み"),
      correction: t("更正稿", "Correction", "更正稿", "정정본", "訂正版"),
    },
    causes: {
      checked: t("已核实", "Verified", "已核實", "확인함", "確認済み"),
      fact: t("事实纠错", "Fact correction", "事實糾錯", "사실 정정", "事実訂正"),
      new: t("新要求", "New requirement", "新要求", "새 요구", "新しい要件"),
      style: t("措辞", "Style", "措辭", "문체", "表現"),
      format: t("排版", "Formatting", "排版", "서식", "書式"),
      source: t("资料更新", "Updated sources", "資料更新", "자료 갱신", "資料更新"),
      cut: t("主动删减", "Intentional cut", "主動刪減", "의도적 삭제", "意図して削除"),
      omitted: t("必要项遗漏", "Missing requirement", "必要項遺漏", "필수 항목 누락", "必須項目の欠落"),
      open: t("待定", "Pending", "待定", "미정", "保留"),
    },
    order: {
      known: t("先后已确认", "Order verified", "先後已確認", "순서 확인", "順序を確認済み"),
      gap: t("缺中间稿", "Missing steps", "缺中間稿", "중간본 누락", "途中の版が欠落"),
      unknown: t("顺序不明", "Unordered", "順序不明", "순서 불명", "順序不明"),
    },
    add: t("追加新稿", "Add version", "追加新稿", "새 버전 추가", "版を追加"),
    reselect: t("重新选择原件", "Reselect original", "重新選取原件", "원본 다시 선택", "原本を再選択"),
    versions: t("稿件", "Versions", "稿件", "버전", "版"),
    timing: t("实际顺序", "Actual order", "實際順序", "실제 순서", "実際の順序"),
    branch: t("基于哪一稿", "Based on", "基於哪一稿", "기준 버전", "元の版"),
    delivery: t(
      "已交付给使用者",
      "Delivered to user",
      "已交付給使用者",
      "사용자에게 전달함",
      "利用者へ送付済み",
    ),
    inaccessible: t(
      "请按顺序选回这条分支的原件。核对完成前，原有标记暂停使用。",
      "Reselect each original on this branch in order. Earlier checks are on hold.",
      "請依序選回這條分支的原件，完成前暫停使用舊標記。",
      "이 경로의 원본을 순서대로 다시 선택하세요. 이전 확인은 보류됩니다.",
      "この分岐の原本を順に選び直してください。照合するまで判断は保留します。",
    ),
    invalid: t(
      "原件不匹配或无法读取。请检查选段、编码与大小。",
      "Original differs or cannot be read. Check range, encoding and size.",
      "原件不符或無法讀取，請核對選段、編碼及大小。",
      "원본이 다르거나 읽을 수 없습니다. 범위, 인코딩과 크기를 확인하세요.",
      "原本が異なるか読み取れません。範囲・文字コード・サイズをご確認ください。",
    ),
    originTitle: t("来源", "Source", "來源", "출처", "出典"),
    clearDraft: t(
      "撤回本稿授权",
      "Revoke this version",
      "撤回本稿授權",
      "이 버전 승인 철회",
      "この版の利用を取り消す",
    ),
    why: t("本次核对", "Review decision", "本次核對", "검토 결과", "照合結果"),
    copyOnly: t(
      "内容副本，不计为新交付",
      "Copy, no new delivery",
      "內容副本，不列為新交付",
      "사본은 별도 납품에서 제외",
      "複製は別の納品として集計しません",
    ),
    privacy: t(
      "原文只在当前页面核对。保存时仅保留核对标记、原件校验值和已确认的计时记录。",
      "Text stays on this page. Saving keeps only review data, fingerprints and confirmed timing.",
      "原文僅供本頁核對。僅儲存核對標記、校驗值及已確認計時。",
      "원문은 이 화면에서만 사용합니다. 검토 정보, 확인값과 확정한 시간만 저장합니다.",
      "本文はこの画面のみ。保存対象は確認情報、照合値と確定した計測記録です。",
    ),
    today: t("本页原件", "Originals on this page", "本頁原件", "현재 원본", "この画面の原本"),
    ask: t("必须重新提供", "Supply again", "必須重新提供", "다시 제공할 자료", "再提供が必要"),
    supply: {
      table: t("原表与单位", "Table and units", "原表與單位", "표와 단위", "表と単位"),
      instructions: t(
        "原要求及禁止项",
        "Requirements and restrictions",
        "原要求及禁止項",
        "요구 사항과 금지 조건",
        "要件と禁止事項",
      ),
      document: t("对应资料", "Source document", "對應資料", "근거 자료", "根拠資料"),
      chat: t("前文", "Chat history", "前文", "대화 내용", "会話履歴"),
    },
    statusLabels: {
      wrong: t("本稿仍有错", "Wrong in this version", "本稿仍有錯", "이 버전 오류", "この版で誤り"),
      fixed: t("由本稿改正", "Fixed here", "由本稿改正", "여기서 수정", "この版で修正"),
    },
    outcomesByDraft: {
      direct: t("首稿即通过", "Right first time", "首稿即通過", "초안 통과", "初稿で合格"),
      revised: t("发出前修好", "Fixed before sending", "發出前修好", "전달 전 수정", "送付前に修正"),
      after: t(
        "交付后更正或仍有错",
        "Late correction or open error",
        "交付後更正或仍有錯",
        "전달 후 수정 또는 오류 남음",
        "送付後の訂正または未解決",
      ),
      unknown: c.unknown,
    },
  };
}
export type RevisionWords = ReturnType<typeof revisionWords>;
export function reportExample(locale: string) {
  const t = revisionWords(locale).t;
  const names = [
    t("编号", "ID", "編號", "번호", "番号"),
    t("数量", "Qty", "數量", "수량", "数量"),
    t("单位", "Unit", "單位", "단위", "単位"),
    t("截止日", "Due", "截止日", "기한", "期限"),
  ];
  const opening = t("周报更新", "Weekly update", "週報更新", "주간 소식", "週報の更新");
  const row = (n: number, d: number, flip = false) =>
    [names, ["0012", String(n), "kg", "2026-01-0" + d]]
      .map((r) => (flip ? r.slice().reverse() : r).join(","))
      .join("\n");
  return { opening, raw: row(21, 1), sent: row(12, 1), fixed: row(12, 2), copy: row(12, 2, true) };
}
