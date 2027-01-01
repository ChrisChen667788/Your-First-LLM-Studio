import { batchWords } from "./batch-copy";
import type { LedgerReason } from "./movement-ledger";
import type { Operation, ChangeLine } from "./movement-types";
export function movementWords(locale: string) {
  const b = batchWords(locale),
    { t } = b;
  return {
    ...b,
    title: t(
      "核对后续变更",
      "Review subsequent changes",
      "核對後續變更",
      "이후 변경 검토",
      "その後の変更を照合",
    ),
    opening: t("期初已收", "Opening receipts", "期初已收", "기초 수령", "期首受領"),
    closing: t("期末已收", "Closing receipts", "期末已收", "기말 수령", "期末受領"),
    received: t("已收", "Received", "已收", "수령", "受領済み"),
    transit: t("在途", "In transit", "在途", "운송 중", "輸送中"),
    net: t("净变化", "Net change", "淨變化", "순변동", "純増減"),
    start: t("基准版", "Baseline", "基準版", "기준본", "基準版"),
    end: t("待核版", "Revision", "待核版", "변경본", "改訂版"),
    unknown: t("待核", "Unverified", "待核", "확인 필요", "要確認"),
    changes: t("只看变动", "Changes only", "只看變動", "변경만", "変更のみ"),
    items: t("应查明细", "Items to check", "應查明細", "검토 항목", "確認対象"),
    noHistory: t(
      "快照只能核对两个时点，无法判断期间的办理经过或在途量。",
      "Snapshots show two points in time. History and transit are unknown.",
      "快照只能核對兩個時點，無法推斷經過或在途量。",
      "스냅샷만으로는 중간 처리 경과나 운송량을 알 수 없습니다.",
      "スナップショットだけでは途中の経緯や輸送量は分かりません。",
    ),
    timeline: t("变更经过", "Change history", "變更經過", "변경 내역", "変更履歴"),
    undo: t("撤销本次修改", "Undo revision", "復原本次修改", "수정 취소", "変更を取り消す"),
    back: t("返回明细", "Back to list", "返回明細", "목록으로", "一覧に戻る"),
    prev: t("依据版本", "Based on", "依據版本", "근거 버전", "前提とする版"),
    verify: t("复核", "Inspect", "複核", "재검토", "再確認"),
    basis: t("来源", "Source", "來源", "출처", "出典"),
    view: {
      net: t("期间净变化", "Net change", "期間淨變化", "기간 순변동", "期間の純増減"),
      closing: t("期末现状", "Closing position", "期末現況", "기말 현황", "期末状況"),
      history: t("完整经过", "Full history", "完整經過", "전체 내역", "全履歴"),
    },
    op: {
      set: t("改为", "Set quantity", "改為", "수량 수정", "数量の訂正"),
      delta: t("增减", "Adjustment", "增減", "증감", "増減"),
      confirm: t("重报", "Restated", "重報", "재보고", "再報告"),
      replace: t("替换", "Replacement", "替換", "교체", "差し替え"),
      rename: t("改号", "Renumber", "改號", "번호 변경", "番号変更"),
      transfer: t("转仓", "Transfer", "轉倉", "창고 이동", "倉庫間移動"),
      split: t("拆单", "Split", "拆單", "분할", "分割"),
      reverse: t("冲销", "Reversal", "沖銷", "상계 취소", "取消処理"),
      withdraw: t("撤回更正", "Withdraw correction", "撤回更正", "정정 철회", "訂正の撤回"),
      ship: t("发出", "Dispatched", "發出", "발송", "発送"),
      receive: t("签收", "Receipt", "簽收", "수령", "受領"),
      reject: t("拒收", "Rejected", "拒收", "수령 거절", "受領拒否"),
      return: t("退回途中", "Returning", "退回途中", "반송 중", "返送中"),
      returned: t("退回完成", "Returned", "退回完成", "반송 완료", "返品完了"),
      delete: t("消息已删", "Message removed", "訊息已刪", "메시지 삭제", "メッセージ削除"),
      revoke: t("授权撤回记录", "Access withdrawn", "授權撤回紀錄", "권한 철회 기록", "許可の撤回記録"),
      unknown: t("状态待核", "Check status", "狀態待核", "상태 확인", "状態の確認"),
    } satisfies Record<Operation, string>,
    kinds: {
      added: t("新增", "Added", "新增", "추가", "追加"),
      removed: t("移除", "Removed", "移除", "제거", "削除"),
      changed: t("有变动", "Changed", "有變動", "변경", "変更"),
      restored: t("改后恢复", "Restored", "改後復原", "변경 후 복원", "変更後に復元"),
      pending: b.pending,
      same: t("未变", "Unchanged", "未變", "동일", "変更なし"),
      display: t("仅格式", "Formatting only", "僅格式", "표시만 변경", "書式のみ"),
      converted: t("换算等量", "Equivalent units", "換算等量", "단위 환산 시 동일", "換算後同量"),
      activity: t("仅有办理记录", "Activity only", "僅有辦理紀錄", "처리 내역만", "処理履歴のみ"),
    } satisfies Record<ChangeLine["kind"], string>,
    reasons: {
      duplicate: t(
        "重复通知，不再计算",
        "Already applied",
        "重複通知，不再計算",
        "중복 알림",
        "重複のため除外",
      ),
      metadata: t("仅影响可核实性", "Evidence change only", "只影響可核實性", "근거만 변경", "根拠のみ変更"),
      conflict: t("同号内容冲突", "Conflicting notices", "同號內容衝突", "내용 충돌", "同じ番号の内容が矛盾"),
      evidence: t("补充原始凭证", "Check the original record", "補充原始憑證", "원본 확인", "原本を確認"),
      version: t(
        "前置版本不匹配",
        "Earlier version does not match",
        "前置版本不符",
        "이전 버전 불일치",
        "前提の版が不一致",
      ),
      dependent: t(
        "后续改单仍依赖此项",
        "A later change depends on this",
        "後續修訂仍依賴此項",
        "후속 수정의 근거",
        "後続の変更が依存",
      ),
      identity: t("缺少唯一对应依据", "No unique match", "缺少唯一對應依據", "대상 불명확", "対応先が未確定"),
      quantity: t(
        "核对数量与增减方向",
        "Verify quantity and direction",
        "核對數量與增減方向",
        "수량 및 방향 확인",
        "数量と増減方向を確認",
      ),
      excess: t("超出可用数量", "Exceeds the available balance", "超出可用量", "잔량 초과", "残量超過"),
      unit: t("单位不一致", "Units differ", "單位不一致", "단위 불일치", "単位が不一致"),
      destination: t(
        "去向未确认",
        "Destination not confirmed",
        "去向未確認",
        "도착지 미확인",
        "移動先未確認",
      ),
      blocked: t(
        "先核对前一步",
        "Check the preceding entry first",
        "先核對上一步",
        "이전 처리 먼저 확인",
        "前段を先に確認",
      ),
    } satisfies Record<LedgerReason, string>,
    citation: {
      stale: t("旧依据已过期", "Old reference expired", "舊依據過期", "이전 근거 만료", "旧根拠は失効"),
      need: t("待补新依据", "New reference required", "待補新依據", "새 근거 필요", "新たな根拠が必要"),
      confirmed: t(
        "已核对新引用",
        "New reference verified",
        "已核對新引用",
        "새 인용 확인",
        "新しい参照を確認済み",
      ),
      mismatch: t(
        "引用与本版不符",
        "Reference does not match",
        "引用與本版不符",
        "인용 불일치",
        "参照先が不一致",
      ),
      retain: t("可沿用核对", "Previous check applies", "可沿用核對", "이전 검토 유지", "前回の確認を引継ぎ"),
      pending: b.pending,
    },
  };
}
export type MovementWords = ReturnType<typeof movementWords>;
export function amount(value?: string, unit?: string) {
  return value === undefined ? "—" : value + (unit ? " " + unit : "");
}
export function signed(value?: string, unit?: string) {
  return value === undefined
    ? "—"
    : (value.startsWith("-") ? "−" + value.slice(1) : value === "0" ? "0" : "+" + value) +
        (unit ? " " + unit : "");
}
export function iso(value?: number) {
  return value === undefined || !Number.isFinite(new Date(value).valueOf())
    ? "—"
    : new Date(value)
        .toISOString()
        .replace("T", " ")
        .replace(/:00\.000Z$/, "Z");
}
