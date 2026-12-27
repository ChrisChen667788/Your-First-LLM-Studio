import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";

export function trailCopy(locale: AppLocale) {
  const t = interfaceText(locale);
  return {
    pattern: {
      again: t("修好后复发", "Failed again after a fix", "修好後復發", "해결 후 재발", "改善後に再発"),
      lost: t(
        "原先通过，当前失败",
        "Previously passed, now fails",
        "原先通過，目前失敗",
        "이전 통과, 현재 실패",
        "以前は合格、今回は不合格",
      ),
      fixed: t("已恢复", "Now passing", "已恢復", "다시 통과", "合格に回復"),
      failed: t("持续失败", "Always failed", "持續失敗", "계속 실패", "毎回不合格"),
      steady: t("持续通过", "Always passed", "持續通過", "계속 통과", "毎回合格"),
      unstable: t("同次有对有错", "Mixed within a run", "同次有對有錯", "회차 내 결과 혼재", "同一実行内にばらつき"),
      gap: t("无法连续比较", "Incomplete history", "無法連續比較", "연속 비교 불가", "継続比較不可"),
      manual: t("留给人评", "Human review", "交由人工評閱", "사람 검토", "人が評価"),
    },
    scope: {
      all: t("全部题目", "All tasks", "全部題目", "모든 문항", "全問"),
      required: t("必过题", "Required", "必過題", "필수 문항", "必須問題"),
      old: t("旧错", "Saved failures", "舊錯", "저장한 오답", "過去の誤答"),
      public: t("公开题", "Public", "公開題", "공개 문항", "公開問題"),
      other: t("其他题", "Other tasks", "其他題", "기타 문항", "その他"),
      slower: t("答对但超时", "Correct but late", "答對但超時", "정답이나 지연", "正解だが遅延"),
      baseline: t(
        "正确次数低于基准",
        "Fewer correct than baseline",
        "正確次數低於基準",
        "기준보다 적은 정답",
        "基準より正解が少ない",
      ),
      changed: t("时限改变结论", "Changed by deadline", "時限改變結論", "제한 시간에 따라 변경", "期限で傾向が変化"),
      risk: t("本次未全过", "Missed at least once now", "本次未全過", "이번에 한 번 이상 실패", "今回に不合格あり"),
    },
    sort: {
      required: t("必过题优先", "Required first", "必過題優先", "필수 우선", "必須を優先"),
      changes: t("变化最多", "Most reversals", "變化最多", "변화가 많은 순", "変化が多い順"),
      slow: t("本次最慢", "Slowest now", "本次最慢", "현재 가장 느린 순", "今回遅い順"),
    },
    gaps: {
      blind: t("人工复核", "Manual", "人工複核", "사람 검토", "人が評価"),
      absent: t("未选入", "Not sampled", "未選入", "미선정", "対象外"),
      revised: t(
        "题目或规则变更",
        "Task or rule changed",
        "題目或規則變更",
        "문항 또는 규칙 변경",
        "設問か規則が変更",
      ),
      ambiguous: t("匹配不唯一", "Multiple matches", "比對不唯一", "여러 항목 일치", "複数一致"),
      conditions: t("条件不同", "Settings differ", "條件不同", "설정 다름", "条件相違"),
      checkpoint: t("沿用答卷", "Reused answer", "沿用答卷", "기존 답변", "既存の回答"),
      unverified: t("无法核实", "Unverified", "無法核實", "미확인", "未確認"),
    },
    changes: {
      contextWindow: t("上下文", "Context", "上下文", "문맥", "コンテキスト"),
      maxTokens: t("输出上限", "Output limit", "輸出上限", "출력 한도", "出力上限"),
      changeKind: t("替换类型", "Switch type", "替換類型", "교체 유형", "変更種別"),
      thinkingMode: t("思考模式", "Reasoning", "思考模式", "추론", "思考モード"),
      baseline: t("基准配置", "Baseline", "基準設定", "기준 구성", "基準設定"),
      rounds: t("轮次", "Rounds", "輪次", "반복 횟수", "反復数"),
      build: t("软件构建", "Software build", "軟體組建", "빌드", "ビルド"),
    },
    stop: {
      root: t(
        "已到最初的题单",
        "First worksheet reached",
        "已到最初的題單",
        "첫 문제지에 도달",
        "最初の問題集まで確認",
      ),
      depth: t(
        "更早记录未读取",
        "Older runs not loaded",
        "更早紀錄未讀取",
        "이전 기록 미조회",
        "さらに前の記録は未読",
      ),
      missing: t("更早记录缺失", "Earlier record missing", "更早紀錄缺失", "이전 기록 누락", "以前の記録が不足"),
      scope: t(
        "已到项目或系列边界",
        "End of project or series",
        "已到專案或系列邊界",
        "프로젝트 또는 시리즈 끝",
        "別プロジェクト・シリーズ",
      ),
      loop: t("发现重复运行", "Repeated run detected", "發現重複執行", "반복 기록 감지", "重複実行を検出"),
      stale: t("原运行已被替换", "Original run replaced", "原執行已被替換", "기존 실행이 교체됨", "元の実行が変更"),
      incomplete: t(
        "更早运行未完成",
        "Earlier run incomplete",
        "更早執行未完成",
        "이전 실행 미완료",
        "以前の実行は未完了",
      ),
      invalid: t(
        "记录校验未通过",
        "Could not validate a record",
        "紀錄驗證未通過",
        "기록 검증 실패",
        "記録を検証できません",
      ),
    },
  };
}
