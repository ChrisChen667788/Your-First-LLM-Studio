import {useInterfaceText} from "@/components/layout/LocaleProvider";

export function useDiagnosticText(){
  const t=useInterfaceText();
  const errors={
    disabled:t("当前环境未开启本机试跑。可使用下方命令。","Local runs are disabled here. Use the command below.","目前環境未開啟本機試跑。可使用下方指令。","로컬 실행이 꺼져 있습니다. 아래 명령을 사용하세요.","ローカル実行は無効です。下のコマンドをご利用ください。"),
    busy:t("已有测试在运行。请等它结束后再读取。","Another test is active. Refresh when it finishes.","已有測試在執行，請等結束後再讀取。","다른 검사가 끝나면 다시 불러오세요.","別のテストが終了してから再取得してください。"),
    expired:t("模型列表已过期，请重新读取。","Model list expired. Refresh it to continue.","模型清單已過期，請重新讀取。","모델 목록이 만료되었습니다. 다시 불러오세요.","モデル一覧の有効期限が切れました。再取得してください。"),
    pressure:t("设备内存紧张或无法确认可用内存。请稍后再试。","Memory is low or unknown. Try again later.","裝置記憶體不足或無法確認。請稍後再試。","메모리가 부족하거나 확인할 수 없습니다. 잠시 후 다시 시도하세요.","メモリ不足または確認不能です。しばらくしてから再試行してください。"),
    cancelled:t("已停止等待。重试前请确认服务已空闲。","Stopped waiting. Check the server is idle before retrying.","已停止等待。重試前請確認服務已閒置。","대기를 중단했습니다. 재시도 전 서버 상태를 확인하세요.","待機を停止しました。再試行前にサーバーの状態を確認してください。"),
    timeout:t("请求超时，请检查服务状态。","Request timed out. Check the services.","請求逾時，請檢查服務狀態。","시간이 초과되었습니다. 서비스를 확인하세요.","タイムアウトしました。サービスの状態を確認してください。"),
    unavailable:t("未找到可用的双侧模型。请检查默认端口与已加载的实例。","Could not reach both models. Check default ports and loaded instances.","找不到雙側可用模型，請檢查預設連接埠與已載入的實例。","두 모델을 찾을 수 없습니다. 기본 포트와 로드된 인스턴스를 확인하세요.","両方のモデルを確認できません。標準ポートと読み込み済みのインスタンスを確認してください。"),
    invalid:t("配置无法核对。请重新选择两个模型。","Could not verify settings. Reselect both models.","設定無法核對。請重新選擇兩個模型。","설정을 확인할 수 없습니다. 두 모델을 다시 선택하세요.","設定を確認できません。両方のモデルを選び直してください。"),
    uncertain:t("未收到可核对的结果。服务可能仍在运行，重试前请先检查。","No verified result. Check for a pending request before retrying.","未收到可核對的結果。重試前請檢查服務是否仍在執行。","결과를 확인하지 못했습니다. 재시도 전 진행 중인 요청을 확인하세요.","結果を確認できません。再試行前に処理中のリクエストを確認してください。"),
  };
  const stops={
    identity:t("模型或实例发生变化，结果已隔离。","Model or instance changed. Results withheld.","模型或實例發生變化，結果已隔離。","모델 또는 인스턴스가 변경되어 결과를 제외했습니다.","モデルまたはインスタンスが変わったため結果を除外しました。"),
    cancelled:errors.cancelled,timeout:errors.timeout,
    budget:t("已到时间上限。","Time budget reached.","已達時間上限。","시간 한도에 도달했습니다.","制限時間に達しました。"),
    service:t("本机服务中断。","Local service interrupted.","本機服務中斷。","로컬 서비스가 중단되었습니다.","ローカルサービスが中断しました。"),
    protocol:t("无法识别响应。","Unsupported response.","無法辨識回應。","응답을 인식할 수 없습니다.","応答を認識できません。"),
    limit:t("响应超过大小限制。","Response too large.","回應超過大小限制。","응답 크기가 한도를 넘었습니다.","応答が上限を超えました。"),
  };
  return {errors,stops};
}
