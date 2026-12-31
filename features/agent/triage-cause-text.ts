import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";

export function causeCopy(locale: string) {
  const t = interfaceText(normalizeLocale(locale));
  const unknown = t("未观测", "Unobserved", "未觀測", "관측 안 됨", "未観測");
  const checks = {
    request: t("接口原请求", "Original API request", "介面原請求", "원본 API 요청", "元の API リクエスト"),
    compression: t("压缩前后的要求", "Requirements before and after compaction", "壓縮前後的要求", "압축 전후 요구 사항", "圧縮前後の要件"),
    render: t("推理实际输入", "Actual inference input", "推論實際輸入", "실제 추론 입력", "実際の推論入力"),
    engine: t("引擎收到的请求", "Engine request", "引擎收到的請求", "엔진 수신 요청", "エンジンの受信内容"),
    query: t("独立查询记录", "Independent query", "獨立查詢紀錄", "독립 조회 기록", "独立した照会記録"),
    host: t("宿主回执", "Host receipt", "主機回執", "호스트 기록", "ホスト記録"),
    budget: t("同轮输出额度", "Output budget for this turn", "同輪輸出額度", "같은 차례의 출력 한도", "同じターンの出力枠"),
    response: t("原始回包", "Original response", "原始回應", "원본 응답", "元の応答"),
  };
  const status = {
    possible: t("待查", "Open", "待查", "확인 필요", "未確認"),
    excluded: t("已排除", "Ruled out", "已排除", "배제됨", "除外済み"),
    observed: t("已观察到", "Observed", "已觀察到", "관측됨", "確認済み"),
  };
  const hypotheses = {
    send: t("修订未传入", "Revision lost before sending", "修訂未傳入", "보내기 전 수정 누락", "送信前に修正が欠落"),
    compression: t("压缩时丢失修订", "Compaction lost the revision", "壓縮時遺失修訂", "압축 시 수정 누락", "圧縮時に修正が欠落"),
    trim: t("请求后又发生裁剪", "Later trimming removed it", "請求後又發生裁剪", "요청 후 잘림", "リクエスト後に切り捨て"),
    instruction: t("收到修订但未遵循", "Revision received but ignored", "收到修訂但未遵循", "수정을 받았지만 따르지 않음", "修正を受け取ったが未反映"),
    host: t("业务结果仍不明确", "Business outcome unresolved", "業務結果仍不明確", "업무 결과 미확정", "業務結果が不明"),
    quota: t("输出空间耗尽", "Output capacity exhausted", "輸出空間耗盡", "출력 한도 소진", "出力枠を使い切った"),
    wrapper: t("外层完成掩盖内部错误", "Completion masks a generation error", "外層完成掩蓋內部錯誤", "완료 표시가 내부 오류를 가림", "完了表示が内部エラーを隠している"),
  };
  const conditions = {
    send: t("原请求含修订原句即可排除。", "An exact user revision in the request rules this out.",
      "原請求含修訂原句即可排除。", "원본 요청에 수정 원문이 있으면 배제합니다.", "元のリクエストに修正原文があれば除外できます。"),
    compression: t("相邻版本保留修订可排除此处遗漏。若修订消失，只能确认这次遗漏。",
      "Retention across adjacent versions rules out this loss. A gap confirms loss at this step only.",
      "相鄰版本保留修訂可排除此處遺漏。若修訂消失，只能確認這次遺漏。",
      "인접 버전에 수정이 남으면 이 누락을 배제합니다. 사라져도 이 단계의 누락만 확인됩니다.",
      "前後の版に修正が残っていればここでの欠落を除外できます。消失しても確認できるのはこの段階の欠落のみです。"),
    trim: t("实际输入含修订原句可排除后续裁剪。预览无法证明。",
      "The exact revision in the executed input rules out later trimming. A preview cannot prove this.",
      "實際輸入含修訂原句可排除後續裁剪。預覽無法證明。",
      "실제 입력에 수정 원문이 있으면 잘림을 배제합니다. 미리보기만으로는 알 수 없습니다.",
      "実入力に修正原文があれば切り捨てを除外できます。プレビューだけでは不明です。"),
    instruction: t("若完整推理输入缺少修订原句，可排除模型收到这句原话。", "If the full inference input lacks the exact revision, it did not receive those words.",
      "若完整推論輸入缺少修訂原句，可排除模型收到這句原話。", "전체 추론 입력에 원문이 없다면 해당 문장이 전달되지 않았습니다.",
      "推論入力の全体に修正原文がなければ、その文は届いていません。"),
    host: t("同一操作的完整独立查询可核实有效记录。宿主回执仅说明宿主报告的状态。",
      "An independent, complete query can verify active records. A receipt only shows the host’s report.",
      "同一操作的完整獨立查詢可核實有效紀錄。主機回執僅說明主機回報的狀態。",
      "같은 작업의 전체 독립 조회로 유효 기록을 확인하세요. 영수증에는 호스트 보고만 나옵니다.",
      "同じ操作の独立した全件照会で有効な記録を確認できます。受領記録はホストの報告に限られます。"),
    quota: t("窗口和生成上限均有余量可排除耗尽。", "Space under both limits rules out exhaustion.",
      "視窗和生成上限均有餘量可排除耗盡。", "두 한도 모두 남았다면 소진을 배제합니다.", "両方に残りがあれば枯渇を除外できます。"),
    wrapper: t("同次内层错误与外层完成冲突时，不能按完整答复关闭。", "An inner error contradicts outer completion and blocks closure as a complete answer.",
      "同次內層錯誤與外層完成衝突時，不能按完整答覆關閉。", "내부 오류가 외부 완료와 충돌하면 완전한 답변으로 종료할 수 없습니다.",
      "内部エラーが外側の完了と矛盾する場合、完全な回答として終了できません。"),
  };
  const next = {
    request: conditions.send, compression: conditions.compression,
    render: t("含修订原句可排除后续裁剪，缺少原句则不能认定已收到却忽略。",
      "If present, rule out trimming. If absent, do not blame the model for ignoring those words.",
      "含修訂原句可排除後續裁剪，缺少原句則不能認定已收到卻忽略。",
      "원문이 있으면 잘림을 배제하고, 없으면 원문을 무시했다고 판단할 수 없습니다.",
      "原文があれば切り捨てを除外し、なければ原文を無視したとはいえません。"),
    engine: t("可定位到达引擎前的变化。最终输入仍未知。", "Check for changes before the engine. The final input remains unknown.",
      "可定位到達引擎前的變化。最終輸入仍未知。", "엔진 도달 전 변경만 확인합니다. 최종 입력은 알 수 없습니다.", "エンジン到達前の変化を確認できます。最終入力は不明です。"),
    query: conditions.host, host: conditions.host, response: conditions.wrapper, budget: conditions.quota,
  };
  return { t, unknown, checks, status, hypotheses, conditions, next };
}
