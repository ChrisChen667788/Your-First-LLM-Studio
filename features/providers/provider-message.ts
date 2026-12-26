import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";

// Keep unexpected backend responses intact. Only translate known system messages.
export function providerMessageText(locale: string) {
  const ui = interfaceText(preferredLocale(locale, []));
  const labels: Record<string, string> = {
    "Interactive speed": ui("低延迟对话", "Interactive speed", "低延遲對話", "빠른 대화", "低遅延の会話"),
    "Balanced release": ui("均衡", "Balanced", "均衡", "균형", "バランス"),
    "Tool / thinking": ui("工具与推理", "Tools and reasoning", "工具與推理", "도구 및 추론", "ツールと推論"),
    "speed": ui("速度优先", "Speed", "速度優先", "속도 우선", "速度優先"),
    "balanced": ui("均衡", "Balanced", "均衡", "균형", "バランス"),
    "tool-first": ui("工具优先", "Tools first", "工具優先", "도구 우선", "ツール優先"),
    "standard": ui("标准", "Standard", "標準", "표준", "標準"),
    "thinking": ui("深度思考", "Thinking", "深度思考", "심층 사고", "思考"),
    "No recent traffic; run a connection check or smoke request before release.": ui("近期没有流量，请在发布前检查连接或发送测试请求。", "No recent traffic. Test the connection before release.", "近期沒有流量，請在發布前檢查連線或發送測試請求。", "최근 요청이 없습니다. 출시 전 연결을 확인하세요.", "最近の通信がありません。リリース前に接続を確認してください。"),
    "Connection check is failing before production traffic.": ui("上线前连接检查失败。", "Pre-release connection check failed.", "上線前連線檢查失敗。", "출시 전 연결 확인 실패.", "リリース前の接続確認に失敗しました。"),
    "Authentication failures detected; this provider should not be used for release evidence.": ui("身份验证失败，请暂停使用此服务的发布记录。", "Authentication failed. Exclude this provider from release checks.", "身份驗證失敗，請暫停使用此服務的發布記錄。", "인증 실패. 출시 검사에서 제외하세요.", "認証に失敗しました。リリース確認から除外してください。"),
    "Rate-limit or quota pressure is visible in recent traffic.": ui("近期请求触发限流或额度限制。", "Recent requests hit rate or quota limits.", "近期請求觸發限流或額度限制。", "최근 요청이 속도 또는 한도 제한에 도달했습니다.", "最近の通信がレートまたは利用枠の制限に達しました。"),
    "Reliability is below release comfort; timeouts or failures need review.": ui("稳定性未达标，需检查超时和失败请求。", "Review timeouts and failures before release.", "穩定性未達標，需檢查超時和失敗請求。", "출시 전 시간 초과와 실패를 확인하세요.", "リリース前にタイムアウトと失敗を確認してください。"),
    "First-token latency is high compared with interactive usage expectations.": ui("首字等待过长，影响交互体验。", "First-token latency is high for chat.", "首字等待過長，影響交互體驗。", "대화 시 첫 토큰 대기가 깁니다.", "会話で最初のトークンまでの待ち時間が長くなっています。"),
    "Recent provider traffic is within the current release comfort band.": ui("近期运行表现符合当前发布要求。", "Recent requests meet current release criteria.", "近期執行表現符合當前發布要求。", "최근 요청이 출시 기준을 충족합니다.", "最近のリクエストは現行のリリース基準を満たしています。"),
    "Verify API key and base URL.": ui("核对 API 密钥和地址", "Verify API key and base URL", "核對 API 密鑰和地址", "API 키와 주소 확인", "API キーと URL を確認"),
    "Run a provider connection check.": ui("检查服务连接", "Check the connection", "檢查服務連線", "서비스 연결 확인", "接続を確認"),
    "Keep this target out of release benchmarks.": ui("暂不纳入发布评测", "Exclude from release benchmarks", "暫不納入發布評測", "출시 평가에서 제외", "リリース評価から除外"),
    "Run a smoke request.": ui("发送测试请求", "Send a test request", "發送測試請求", "테스트 요청 전송", "テストリクエストを送信"),
    "Add this target to the provider regression batch.": ui("加入服务回归测试", "Include in regression tests", "加入服務回歸測試", "회귀 테스트에 추가", "回帰テストに追加"),
    "Rotate or re-check the API key.": ui("检查或更换 API 密钥", "Check or replace the API key", "檢查或更換 API 密鑰", "API 키 확인 또는 교체", "API キーを確認または交換"),
    "Confirm endpoint/base URL.": ui("确认接口地址", "Check endpoint URL", "確認接口地址", "주소 확인", "接続先を確認"),
    "Re-run connection check after fixing credentials.": ui("修复凭据后重新检查", "Retest after fixing credentials", "修復憑據後重新檢查", "인증 수정 후 재확인", "認証情報の修正後に再確認"),
    "Lower concurrency.": ui("降低并发数", "Reduce concurrency", "降低並行數", "동시 요청 수 줄이기", "同時数を削減"),
    "Switch release benchmark to a cheaper profile.": ui("改用低成本配置", "Use a lower-cost profile", "改用低成本設定", "저비용 설정 사용", "低コスト設定を使用"),
    "Check quota/billing before long runs.": ui("长测前核对额度与费用", "Check costs and quota before long runs", "長測前核對額度與費用", "장기 실행 전 한도와 비용 확인", "長時間実行前に料金と利用枠を確認"),
    "Increase first-token or total timeout for long tasks.": ui("为长任务延长首字或总超时", "Extend first-token or total timeout", "為長任務延長首字或總超時", "긴 작업 시간 제한 연장", "初回トークンまたは合計の制限時間を延長"),
    "Compare speed vs balanced profile.": ui("对比速度优先与均衡配置", "Compare speed and balanced profiles", "對比速度優先與均衡設定", "속도 우선과 균형 설정 비교", "速度優先とバランスを比較"),
    "Inspect latest failure summaries before retrying.": ui("重试前检查最近失败", "Review failures before retrying", "重試前檢查最近失敗", "재시도 전 실패 확인", "再試行前に失敗履歴を確認"),
    "Use speed profile for short turns.": ui("短对话优先速度", "Prioritize speed for short turns", "短對話優先速度", "짧은 대화는 속도 우선", "短い会話は速度優先"),
    "Reserve thinking mode for complex tasks.": ui("复杂任务再启用思考", "Use thinking for complex tasks", "複雜任務再啓用思考", "복잡한 작업에 사고 모드 사용", "複雑な課題に思考モードを使用"),
    "Check provider status page if latency jumped recently.": ui("延迟骤升时检查服务状态", "Check service status after latency spikes", "延遲驟升時檢查服務狀態", "지연 급증 시 서비스 상태 확인", "遅延急増時にサービス状態を確認"),
    "Keep this provider in the regression batch.": ui("继续纳入回归测试", "Keep in regression tests", "繼續納入回歸測試", "회귀 테스트 유지", "回帰テストを継続"),
    "Review cost trend before larger benchmark runs.": ui("扩大评测前查看成本趋势", "Review costs before larger runs", "擴大評測前檢視成本趨勢", "대규모 평가 전 비용 확인", "評価拡大前に費用を確認"),
  };
  return (source: string) => Object.hasOwn(labels, source) ? labels[source] : source;
}
