import type { useInterfaceText } from "@/components/layout/LocaleProvider";
export function startupLabels(t: ReturnType<typeof useInterfaceText>) {
  const state = {
    unsent: t("预热未发出", "Warmup not sent", "預熱未送出", "예열 요청 미전송", "予熱未送信"),
    timeout: t("预热等待超时", "Warmup timed out", "預熱等候逾時", "예열 시간 초과", "予熱がタイムアウト"),
    failure: t("预热请求失败", "Warmup failed", "預熱請求失敗", "예열 실패", "予熱失敗"),
    interrupted: t("预热被中止", "Warmup interrupted", "預熱中止", "예열 중단", "予熱中断"),
    success: t(
      "预热完成，单独计时",
      "Warmup completed separately",
      "預熱完成，單獨計時",
      "예열 완료, 별도 측정",
      "予熱完了、計測対象外",
    ),
  };
  const advice = {
    identity: t(
      "先核对模型文件、量化和服务版本。",
      "Verify the model file, quantization and server version first.",
      "先核對模型檔、量化和服務版本。",
      "모델 파일, 양자화와 서버 버전을 먼저 확인하세요.",
      "モデルファイル、量子化、サーバーのバージョンを確認してください。",
    ),
    pressure: t(
      "内存压力阻止继续。先检查压力，确认服务空闲后再试。延长等待不能释放内存。",
      "Memory pressure blocked progress. Check pressure and confirm the server is idle before retrying. Waiting longer cannot free memory.",
      "記憶體壓力阻止繼續。請先檢查壓力並確認服務閒置。延長等候無法釋放記憶體。",
      "메모리 부하로 중단되었습니다. 메모리와 서버 유휴 상태를 확인하세요. 대기 시간을 늘려도 메모리가 확보되지 않습니다.",
      "メモリ負荷のため停止しました。負荷とサーバーの空きを確認してください。待機延長だけではメモリは解放されません。",
    ),
    sensor: t(
      "先恢复压力读数，再考虑升档。",
      "Restore pressure readings before increasing load.",
      "先恢復壓力讀數，再考慮提高負載。",
      "부하를 높이기 전에 메모리 측정을 복구하세요.",
      "負荷を増やす前にメモリ計測を復旧してください。",
    ),
    budget: t(
      "总预算用尽。先缩短题单或减少窗口。",
      "Run budget exhausted. Reduce tasks or windows first.",
      "總預算用盡。先縮短題單或減少視窗。",
      "전체 시간이 소진되었습니다. 문제나 구간 수를 줄이세요.",
      "全体の制限時間を使い切りました。設問数か区間数を減らしてください。",
    ),
    cancel: t(
      "运行已取消。请先确认服务端已停止。",
      "Run cancelled. Confirm server-side work has stopped.",
      "已取消執行。請確認伺服器端已停止。",
      "실행이 취소되었습니다. 서버 처리가 중지됐는지 확인하세요.",
      "中止しました。サーバー側の処理停止を確認してください。",
    ),
    timeout: t(
      "核对服务是否仍在加载，再试算等待上限。超时不能说明实际加载了多久。",
      "Check whether the server is still loading before changing the timeout. A timeout does not measure loading time.",
      "先檢查服務是否仍在載入，再試算等候上限。逾時無法說明實際載入時間。",
      "서버가 로딩 중인지 먼저 확인하세요. 시간 초과로 실제 로딩 시간을 알 수 없습니다.",
      "待機時間を変える前に読込中か確認してください。タイムアウトは実際の読込時間を示しません。",
    ),
    transport: t(
      "检查服务地址、连接与流式结束标记。",
      "Check the endpoint, connection and final stream marker.",
      "檢查服務網址、連線及串流結束標記。",
      "주소, 연결과 스트림 종료 표시를 확인하세요.",
      "接続先、通信状態、ストリームの終了を確認してください。",
    ),
    service: t(
      "先检查推理服务的错误与负载，再试单请求。",
      "Check server errors and load before a single retry.",
      "請先檢查推論服務錯誤與負載，再試單一請求。",
      "서버 오류와 부하를 확인한 후 단일 요청으로 시험하세요.",
      "推論サービスのエラーと負荷を確認し、単独の要求で再確認してください。",
    ),
    payload: t(
      "检查响应格式、正文与输出上限。",
      "Check the response format, content and output limit.",
      "檢查回應格式、正文與輸出上限。",
      "응답 형식, 본문과 출력 한도를 확인하세요.",
      "応答形式、本文、出力上限を確認してください。",
    ),
    unsent: t(
      "未派发请求，先检查启动条件。",
      "No warmup request was sent. Review startup requirements.",
      "未派發預熱請求，請先檢查啟動條件。",
      "예열 요청을 보내지 않았습니다. 시작 조건을 확인하세요.",
      "予熱要求は送信されていません。起動条件を確認してください。",
    ),
    stage: t(
      "中断发生在预热后。请检查正式窗口。",
      "The stop came after warmup. Review the measured windows.",
      "預熱後才中斷。請檢查正式視窗。",
      "예열 후 중단되었습니다. 측정 구간을 확인하세요.",
      "予熱後に停止しました。計測区間を確認してください。",
    ),
    done: t(
      "请在正式窗口核对速度和正确率。",
      "Use the measured windows for speed and accuracy.",
      "請在正式視窗核對速度與正確率。",
      "속도와 정확도는 측정 구간에서 확인하세요.",
      "速度と正答率は計測区間で確認してください。",
    ),
  };
  const scope = {
    separate: t("不同运行", "Distinct attempts", "不同執行", "별도 실행", "別の実行"),
    model: t("模型名指纹", "Model-name hash", "模型名稱指紋", "모델명 해시", "モデル名ハッシュ"),
    artifact: t(
      "摘要、量化与引擎",
      "Digest, quantization and engine",
      "摘要、量化與引擎",
      "다이제스트, 양자화, 엔진",
      "ダイジェスト・量子化・エンジン",
    ),
    task: t("题型与题单", "Workload and tasks", "題型與題單", "작업 유형 및 문제", "課題と設問"),
    settings: t("其余运行配置", "Other settings", "其餘執行設定", "기타 설정", "その他の設定"),
    host: t(
      "本机声明与环境",
      "Local execution and environment",
      "本機宣告與環境",
      "로컬 실행 및 환경",
      "ローカル実行と環境",
    ),
    resident: t("预热前驻留", "Before warmup", "預熱前駐留", "예열 전 상주", "予熱前の常駐"),
    wait: t("单次等待上限", "Request timeout", "單次等候上限", "요청 시간 제한", "要求のタイムアウト"),
    budget: t("整次预算", "Run budget", "總預算", "전체 시간", "全体の時間枠"),
  };
  const room = {
    warmup: t(
      "预热可能用完整次预算。",
      "Warmup alone could consume the full budget.",
      "預熱可能用完整次預算。",
      "예열만으로 전체 시간이 소진될 수 있습니다.",
      "予熱だけで時間切れになる可能性があります。",
    ),
    first: t(
      "预热后可能不够跑完首窗。",
      "The first window may not fit after warmup.",
      "預熱後可能無法完成首個視窗。",
      "예열 후 첫 구간 시간이 부족할 수 있습니다.",
      "予熱後に最初の区間を完了できない可能性があります。",
    ),
    partial: t(
      "可容纳首窗的等待额度，全部串行可能超时。",
      "The first window fits. Serial waits may exceed the budget overall.",
      "可容納首個視窗的等待時間，全部循序執行可能逾時。",
      "첫 구간은 가능하지만 전체 순차 대기 시 초과할 수 있습니다.",
      "最初の区間は収まります。全件を順に待つと時間切れになる可能性があります。",
    ),
    all: t(
      "可容纳串行等待额度，另需预留额外开销。",
      "Serial waits fit. Allow extra time for overhead.",
      "可容納循序等待額度，另需預留額外開銷。",
      "순차 대기 시간은 충분합니다. 추가 처리 시간도 확보하세요.",
      "順次待機は収まります。他の処理時間も確保してください。",
    ),
  };
  const match = {
    same: t("一致", "Match", "一致", "일치", "一致"),
    different: t("不同", "Different", "不同", "다름", "相違"),
    unknown: t("未知", "Unknown", "未知", "미상", "不明"),
  };
  const resident = {
    resident: t("已驻留", "Resident", "已駐留", "상주", "常駐"),
    "not-resident": t("未驻留", "Not resident", "未駐留", "미상주", "非常駐"),
    unknown: match.unknown,
  };
  return { state, advice, scope, room, match, resident };
}
