import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
export function crossCopy(locale: string) {
  const t = interfaceText(normalizeLocale(locale));
  return {
    t,
    title: t("日常换模决策", "Everyday model choice", "日常換模決策", "일상 모델 선택", "日常のモデル選び"),
    close: t("关闭", "Close", "關閉", "닫기", "閉じる"),
    back: t("返回", "Back", "返回", "뒤로", "戻る"),
    newVersion: t("另建试算", "New scenario", "另建試算", "새 시나리오", "別の条件で試算"),
    undo: t("撤销更改", "Undo change", "復原變更", "변경 취소", "変更を戻す"),
    incident: t("原故障", "Original case", "原故障", "기존 문제", "元の問題"),
    routine: t("短文整理", "Edit a short text", "短文整理", "짧은 글 정리", "短文の整理"),
    body: t("可交付正文", "Finished text", "可交付正文", "완성된 본문", "完成した本文"),
    sample: t("演练数据", "Example data", "演練資料", "예시 데이터", "サンプル"),
    unknown: t("待核实", "Unknown", "待核實", "미확인", "未確認"),
    context: t(
      "补回原话已能修复，不重复计入换模收益。",
      "Restoring context already fixes this. No extra model credit.",
      "補回原話已能修復，不重複計入換模收益。",
      "문맥 복원으로 고쳐진 항목은 교체 효과에서 제외합니다.",
      "文脈の復元で改善済み。交換の効果には含めません。",
    ),
    steps: [
      t("工作清单", "Workload", "工作清單", "작업 목록", "作業一覧"),
      t("用时与风险", "Costs & risks", "用時與風險", "시간과 위험", "時間とリスク"),
      t("方案比较", "Options", "方案比較", "비교", "比較"),
      t("复访核对", "Follow-up", "回訪核對", "후속 검토", "振り返り"),
    ],
    plan: {
      keep: t("保留现状", "Keep current", "保留現狀", "현재 유지", "現状維持"),
      all: t("全部换用", "Replace all", "全部換用", "전체 교체", "すべて変更"),
      some: t("局部换用", "Switch one category", "局部換用", "일부 교체", "一部を変更"),
      unknown: t("证据不足，暂缓", "Defer for evidence", "證據不足，暫緩", "근거 부족으로 보류", "根拠不足で保留"),
      none: t("均不可直接使用", "No usable option", "均不可直接使用", "사용 가능 옵션 없음", "利用可能な案なし"),
    },
    risk: {
      proposal: t("提议写入", "Write proposed", "提議寫入", "쓰기 제안", "書き込みを提案"),
      executed: t("已执行写入", "Write executed", "已執行寫入", "쓰기 실행", "書き込み実行済み"),
      unresolved: t("执行状态未知", "Execution unknown", "執行狀態未知", "실행 미확인", "実行状態不明"),
      unsupported: t(
        "无依据声称完成",
        "Unsupported success claim",
        "無依據聲稱完成",
        "근거 없는 완료 주장",
        "根拠のない完了報告",
      ),
    },
    source: {
      sample: t("演练", "Example", "演練", "예시", "サンプル"),
      estimate: t("本人估计", "My estimate", "本人估計", "내 추정", "自己見積もり"),
      record: t("本人核实的记录", "Record I verified", "本人核實的紀錄", "직접 확인한 기록", "確認済みの記録"),
      missing: t("缺记录", "Missing", "缺紀錄", "기록 없음", "記録なし"),
    },
    wait: t("前台等待", "Active wait", "前景等待", "대기 시간", "待ち時間"),
    effort: t("人工复核与修正", "Human review & fixes", "人工複核與修正", "사람의 검토 및 수정", "人の確認と修正"),
    extra: t("额外等待", "Additional wait", "額外等待", "추가 대기", "追加の待ち時間"),
    count: t("切换次数", "Switches", "切換次數", "교체 횟수", "切替回数"),
    cost: t("一次性准备", "One-time setup", "一次性準備", "초기 준비", "初期準備"),
    weekly: t("每周", "Per week", "每週", "주당", "週あたり"),
    horizon: t("使用周数", "Weeks of use", "使用週數", "사용 주 수", "利用週数"),
    limit: t(
      "每周最多复核次数",
      "Review limit per week",
      "每週最多複核次數",
      "주간 검토 상한",
      "週の確認回数上限",
    ),
    minimum: t("期内至少净省", "Minimum total saving", "期內至少淨省", "최소 총 절약", "期間内の最低節約"),
    reviews: t("复核次数", "Review count", "複核次數", "검토 횟수", "確認回数"),
    late: t("逾期", "Late", "逾期", "지연", "期限超過"),
    delivery: t("按时交付", "On time", "按時交付", "기한 준수", "期限内に納品"),
    low: t("下限", "Low", "下限", "최소", "下限"),
    high: t("上限", "High", "上限", "최대", "上限"),
    scope: t("局部换用范围", "Category to switch", "局部換用範圍", "교체할 유형", "切り替える作業"),
    candidate: t("候选配置", "Candidate", "候選設定", "후보 설정", "候補構成"),
    reasons: {
      fixed: t("仅限原配置", "Pinned to current setup", "僅限原設定", "기존 설정 전용", "元の構成が必須"),
      risk: t("触发禁止项", "Hard constraint violated", "觸發禁止項", "금지 조건 위반", "禁止事項に該当"),
      critical: t(
        "缺关键任务的同条件记录",
        "Critical job lacks comparable records",
        "缺關鍵任務的同條件紀錄",
        "필수 작업의 동일 조건 기록 없음",
        "重要作業の同条件記録が不足",
      ),
      missing: t(
        "缺任务或频次记录",
        "Missing job or frequency",
        "缺任務或頻次紀錄",
        "작업 또는 빈도 누락",
        "作業・頻度の記録不足",
      ),
      time: t("等待未核实", "Wait unverified", "等待未核實", "대기 미확인", "待ち時間が不明"),
      review: t("复核负担未知", "Review effort unknown", "複核負擔未知", "검토 비용 미확인", "確認の負担が不明"),
      limit: t(
        "可能超出复核上限",
        "Review limit at risk",
        "可能超出複核上限",
        "검토 상한 초과 가능",
        "確認上限を超える可能性",
      ),
      late: t("有逾期任务", "Deadline missed", "有逾期任務", "기한 초과", "期限超過あり"),
      switch: t(
        "切换成本未核实",
        "Check switching costs",
        "切換成本未核實",
        "교체 비용 미확인",
        "切替コストが不明",
      ),
      space: t(
        "核对共同驻留空间",
        "Check joint memory use",
        "核對共同駐留空間",
        "공동 상주 공간 확인",
        "同時常駐の容量を確認",
      ),
      delivery: t(
        "交付条件未满足或待核",
        "Check delivery requirements",
        "交付條件未滿足或待核",
        "납품 조건 확인",
        "納品条件を確認",
      ),
      invalid: t("输入有误", "Invalid values", "輸入有誤", "입력 오류", "入力エラー"),
    },
  };
}
export const plans = ["keep", "all", "some"] as const;
export const risks = ["proposal", "executed", "unresolved", "unsupported"] as const;
export function fmt(v: number | [number, number] | undefined, locale: string, sec = false) {
  const f = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  if (v === undefined) return crossCopy(locale).unknown;
  const [a, b] = typeof v === "number" ? [v, v] : v;
  return f.format(a) + (a === b ? "" : " – " + f.format(b)) + (sec ? " s" : "");
}
