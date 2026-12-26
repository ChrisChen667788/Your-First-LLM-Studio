export const APP_LOCALES = ["zh-CN", "zh-TW", "en", "ko", "ja"] as const;

export type AppLocale = (typeof APP_LOCALES)[number];

export const LOCALE_LABELS: Record<AppLocale, string> = {
  "zh-CN": "简体",
  "zh-TW": "繁體",
  en: "EN",
  ko: "한국어",
  ja: "日本語"
};

const dictionaries = {
  "zh-CN": {
    nav: {
      agent: "Agent",
      dashboard: "后台",
      language: "语言"
    },
    agent: {
      shell: "对话",
      title: "模型与会话",
      subtitle: "切换模型后，后续消息将发给所选模型。",
      targets: "模型",
      selectedProfile: "当前配置",
      context: "上下文",
      memory: "内存需求",
      toolMode: "工具模式",
      toolsAvailable: "支持文件工具",
      toolsUnavailable: "仅对话",
      toolRegistry: "可用工具",
      resolvedEndpoint: "接口地址",
      selfCheck: "连接自检",
      selfCheckDescription: "检查模型列表、对话和工具调用。测试会向所选接口发送请求。",
      runCheck: "运行自检",
      checking: "检查中…",
      allChecksPassed: "全部通过",
      checkAttention: "有异常",
      openDocs: "打开文档",
      localRuntime: "本地服务",
      runtimeBusy: "运行中",
      runtimeIdle: "空闲",
      runtimeOffline: "离线",
      resolvedModel: "实际模型",
      promptFrame: "系统提示词",
      launchHints: "启动提示",
      messages: "消息",
      turns: "轮次",
      tools: "工具",
      transcriptReady: "选择模型，输入问题或选一个示例。",
      enableToolLoop: "允许多步工具调用",
      clearSession: "清空会话",
      runAgent: "运行 Agent",
      running: "正在执行…",
      providerSelfCheck: "连接自检",
      exportMarkdown: "导出 Markdown",
      exportJson: "导出 JSON",
      historySavedAt: "日志目录",
      healthUnknown: "未知",
      healthHealthy: "正常",
      healthWarning: "警告",
      healthDegraded: "降级",
      user: "用户",
      assistant: "助手",
      connectionRecord: "连接检查记录",
      processingWith: "正在等待回复 · ",
      checkOnlyRemote: "请选择远端模型并配置 API 密钥后重试。",
      noContent: "没有收到回复。请检查模型和接口设置后重试。"
    },
    admin: {
      title: "运行监控",
      subtitle: "按模型和时间查看请求、用量与本机负载。",
      target: "监控目标",
      window: "时间窗口",
      refresh: "刷新",
      autoRefresh: "自动刷新",
      totalRequests: "总请求数",
      activeRequests: "当前并发",
      totalTokens: "累计 Token",
      failedRequests: "失败请求",
      latestCheck: "最新自检",
      requestTrend: "请求趋势",
      tokenTrend: "Token 趋势",
      modelBreakdown: "模型分布",
      recentHistory: "最近请求",
      recentChecks: "连接检查",
      localTelemetry: "本机资源",
      memory: "内存",
      storage: "存储",
      battery: "电源/电池",
      gpuProxy: "GPU / Metal 负载估计",
      queue: "队列",
      active: "活跃",
      noData: "暂无数据",
      savedFiles: "已保存文件"
    },
    common: {
      local: "本地",
      remote: "远端",
      ok: "正常",
      failed: "失败",
      copy: "复制",
      copied: "已复制",
      queue: "队列",
      active: "活跃",
      model: "模型",
      endpoint: "接口",
      unknown: "未知",
      latest: "最新"
    }
  },
  "zh-TW": {
    nav: { agent: "Agent", dashboard: "後台", language: "語言" },
    agent: {
      shell: "Agent Shell",
      title: "本地優先編碼工作台",
      subtitle: "面向 Apple Silicon 的本地 Agent 工作台，可切換本地 MLX 與遠端 API。",
      targets: "目標模型",
      selectedProfile: "目前配置",
      context: "上下文",
      memory: "記憶體輪廓",
      toolMode: "工具模式",
      toolsAvailable: "支援檔案感知 Agent 迴圈",
      toolsUnavailable: "僅聊天模式",
      toolRegistry: "工具註冊表",
      resolvedEndpoint: "已解析介面",
      selfCheck: "連線自檢",
      selfCheckDescription: "對目前 API 目標執行三段探測：models、chat、tool calls。",
      runCheck: "執行自檢",
      checking: "檢查中...",
      allChecksPassed: "全部通過",
      checkAttention: "需要注意",
      openDocs: "打開文件",
      localRuntime: "本地執行時",
      runtimeBusy: "執行中",
      runtimeIdle: "閒置",
      runtimeOffline: "離線",
      resolvedModel: "已解析模型",
      promptFrame: "系統提示詞",
      launchHints: "啟動提示",
      messages: "訊息",
      turns: "輪次",
      tools: "工具",
      transcriptReady: "工作台已就緒。選擇本地或遠端目標後即可分析倉庫或執行任務。",
      enableToolLoop: "啟用工具迴圈",
      clearSession: "清空會話",
      runAgent: "執行 Agent",
      running: "執行中...",
      providerSelfCheck: "提供方自檢",
      exportMarkdown: "匯出 Markdown",
      exportJson: "匯出 JSON",
      historySavedAt: "日誌目錄",
      healthUnknown: "未知",
      healthHealthy: "健康",
      healthWarning: "警告",
      healthDegraded: "降級",
      user: "使用者",
      assistant: "助手",
      connectionRecord: "連線檢查記錄",
      processingWith: "正在使用以下目標處理請求：",
      checkOnlyRemote: "只有已配置金鑰的遠端 API 目標支援自檢。",
      noContent: "提供方未返回可見內容，請檢查目標配置後再試。"
    },
    admin: {
      title: "後台監控",
      subtitle: "查看模型呼叫、並發、Token 用量、自檢歷史與本機資源狀態。",
      target: "監控目標",
      window: "時間視窗",
      refresh: "重新整理",
      autoRefresh: "自動重新整理",
      totalRequests: "總請求數",
      activeRequests: "目前並發",
      totalTokens: "累計 Token",
      failedRequests: "失敗請求",
      latestCheck: "最新自檢",
      requestTrend: "請求趨勢",
      tokenTrend: "Token 趨勢",
      modelBreakdown: "模型分布",
      recentHistory: "最近呼叫歷史",
      recentChecks: "最近自檢記錄",
      localTelemetry: "本機資源",
      memory: "記憶體",
      storage: "儲存",
      battery: "電源/電池",
      gpuProxy: "GPU / Metal 負載代理",
      queue: "佇列",
      active: "活躍",
      noData: "尚無資料",
      savedFiles: "落盤檔案"
    },
    common: {
      local: "本地",
      remote: "遠端",
      ok: "正常",
      failed: "失敗",
      copy: "複製",
      copied: "已複製",
      queue: "佇列",
      active: "活躍",
      model: "模型",
      endpoint: "介面",
      unknown: "未知",
      latest: "最新"
    }
  },
  en: {
    nav: { agent: "Agent", dashboard: "Dashboard", language: "Language" },
    agent: {
      shell: "Agent Shell",
      title: "Local-first coding cockpit",
      subtitle: "A local-first agent workspace for Apple Silicon with switchable MLX and remote API targets.",
      targets: "Targets",
      selectedProfile: "Selected Profile",
      context: "Context",
      memory: "Memory",
      toolMode: "Tool Mode",
      toolsAvailable: "File-aware agent loop available",
      toolsUnavailable: "Chat-only mode",
      toolRegistry: "Tool Registry",
      resolvedEndpoint: "Resolved Endpoint",
      selfCheck: "Provider Self-check",
      selfCheckDescription: "Probe the selected API target through models, chat, and tool calls.",
      runCheck: "Run Check",
      checking: "Checking...",
      allChecksPassed: "All checks passed",
      checkAttention: "Needs attention",
      openDocs: "Open docs",
      localRuntime: "Local Runtime",
      runtimeBusy: "Busy",
      runtimeIdle: "Idle",
      runtimeOffline: "Offline",
      resolvedModel: "Resolved Model",
      promptFrame: "Prompt Frame",
      launchHints: "Launch Hints",
      messages: "Messages",
      turns: "Turns",
      tools: "Tools",
      transcriptReady: "The shell is ready. Pick a target and start inspecting the repo or running tasks.",
      enableToolLoop: "Enable tool loop",
      clearSession: "Clear Session",
      runAgent: "Run Agent",
      running: "Running...",
      providerSelfCheck: "Provider self-check",
      exportMarkdown: "Export Markdown",
      exportJson: "Export JSON",
      historySavedAt: "Log directory",
      healthUnknown: "Unknown",
      healthHealthy: "Healthy",
      healthWarning: "Warning",
      healthDegraded: "Degraded",
      user: "User",
      assistant: "Assistant",
      connectionRecord: "Connection Check Record",
      processingWith: "Processing with:",
      checkOnlyRemote: "Self-check is available only for remote API targets with configured keys.",
      noContent: "The provider returned no visible content. Check the target configuration and try again."
    },
    admin: {
      title: "Admin Dashboard",
      subtitle: "Inspect model traffic, concurrency, token usage, check history, and local machine telemetry.",
      target: "Target",
      window: "Window",
      refresh: "Refresh",
      autoRefresh: "Auto refresh",
      totalRequests: "Total requests",
      activeRequests: "Active requests",
      totalTokens: "Total tokens",
      failedRequests: "Failed requests",
      latestCheck: "Latest check",
      requestTrend: "Request trend",
      tokenTrend: "Token trend",
      modelBreakdown: "Model breakdown",
      recentHistory: "Recent call history",
      recentChecks: "Recent checks",
      localTelemetry: "Local telemetry",
      memory: "Memory",
      storage: "Storage",
      battery: "Power / battery",
      gpuProxy: "GPU / Metal proxy",
      queue: "Queue",
      active: "Active",
      noData: "No data yet",
      savedFiles: "Persisted files"
    },
    common: {
      local: "Local",
      remote: "Remote",
      ok: "OK",
      failed: "Failed",
      copy: "Copy",
      copied: "Copied",
      queue: "Queue",
      active: "Active",
      model: "Model",
      endpoint: "Endpoint",
      unknown: "Unknown",
      latest: "Latest"
    }
  },
  ko: {
    nav: { agent: "Agent", dashboard: "대시보드", language: "언어" },
    agent: {
      shell: "Agent Shell",
      title: "로컬 우선 코딩 워크스페이스",
      subtitle: "Apple Silicon용 로컬 Agent 워크스페이스로, MLX와 원격 API 대상을 전환할 수 있습니다.",
      targets: "대상",
      selectedProfile: "선택한 프로필",
      context: "컨텍스트",
      memory: "메모리",
      toolMode: "도구 모드",
      toolsAvailable: "파일 인식 Agent 루프 사용 가능",
      toolsUnavailable: "채팅 전용 모드",
      toolRegistry: "도구 레지스트리",
      resolvedEndpoint: "해석된 엔드포인트",
      selfCheck: "연결 자가 진단",
      selfCheckDescription: "선택한 API 대상에 대해 models, chat, tool calls를 점검합니다.",
      runCheck: "진단 실행",
      checking: "점검 중...",
      allChecksPassed: "모두 정상",
      checkAttention: "주의 필요",
      openDocs: "문서 열기",
      localRuntime: "로컬 런타임",
      runtimeBusy: "사용 중",
      runtimeIdle: "대기 중",
      runtimeOffline: "오프라인",
      resolvedModel: "해석된 모델",
      promptFrame: "시스템 프롬프트",
      launchHints: "실행 힌트",
      messages: "메시지",
      turns: "턴",
      tools: "도구",
      transcriptReady: "워크스페이스가 준비되었습니다. 대상을 선택하고 저장소 분석이나 작업 실행을 시작하세요.",
      enableToolLoop: "도구 루프 활성화",
      clearSession: "세션 비우기",
      runAgent: "Agent 실행",
      running: "실행 중...",
      providerSelfCheck: "제공자 자가 진단",
      exportMarkdown: "Markdown 내보내기",
      exportJson: "JSON 내보내기",
      historySavedAt: "로그 디렉터리",
      healthUnknown: "알 수 없음",
      healthHealthy: "정상",
      healthWarning: "경고",
      healthDegraded: "저하",
      user: "사용자",
      assistant: "어시스턴트",
      connectionRecord: "연결 점검 기록",
      processingWith: "현재 대상:",
      checkOnlyRemote: "키가 설정된 원격 API 대상에서만 자가 진단을 사용할 수 있습니다.",
      noContent: "제공자가 표시 가능한 내용을 반환하지 않았습니다. 설정을 확인하세요."
    },
    admin: {
      title: "관리 대시보드",
      subtitle: "모델 호출, 동시성, Token 사용량, 점검 기록, 로컬 머신 상태를 확인합니다.",
      target: "대상",
      window: "시간 범위",
      refresh: "새로고침",
      autoRefresh: "자동 새로고침",
      totalRequests: "총 요청 수",
      activeRequests: "현재 동시성",
      totalTokens: "누적 Token",
      failedRequests: "실패 요청",
      latestCheck: "최신 점검",
      requestTrend: "요청 추세",
      tokenTrend: "Token 추세",
      modelBreakdown: "모델 분포",
      recentHistory: "최근 호출 기록",
      recentChecks: "최근 점검 기록",
      localTelemetry: "로컬 자원",
      memory: "메모리",
      storage: "저장소",
      battery: "전원 / 배터리",
      gpuProxy: "GPU / Metal 프록시",
      queue: "대기열",
      active: "활성",
      noData: "데이터 없음",
      savedFiles: "저장 파일"
    },
    common: {
      local: "로컬",
      remote: "원격",
      ok: "정상",
      failed: "실패",
      copy: "복사",
      copied: "복사됨",
      queue: "대기열",
      active: "활성",
      model: "모델",
      endpoint: "엔드포인트",
      unknown: "알 수 없음",
      latest: "최신"
    }
  },
  ja: {
    nav: { agent: "Agent", dashboard: "ダッシュボード", language: "言語" },
    agent: {
      shell: "Agent Shell",
      title: "ローカル優先コーディングワークスペース",
      subtitle: "Apple Silicon 向けのローカル Agent ワークスペースで、MLX とリモート API を切り替えられます。",
      targets: "ターゲット",
      selectedProfile: "選択中のプロファイル",
      context: "コンテキスト",
      memory: "メモリ",
      toolMode: "ツールモード",
      toolsAvailable: "ファイル対応 Agent ループを利用可能",
      toolsUnavailable: "チャット専用モード",
      toolRegistry: "ツール一覧",
      resolvedEndpoint: "解決済みエンドポイント",
      selfCheck: "接続セルフチェック",
      selfCheckDescription: "選択した API ターゲットに対して models、chat、tool calls を検査します。",
      runCheck: "チェック実行",
      checking: "確認中...",
      allChecksPassed: "すべて正常",
      checkAttention: "要確認",
      openDocs: "ドキュメントを開く",
      localRuntime: "ローカル実行環境",
      runtimeBusy: "実行中",
      runtimeIdle: "待機中",
      runtimeOffline: "オフライン",
      resolvedModel: "解決済みモデル",
      promptFrame: "システムプロンプト",
      launchHints: "起動ヒント",
      messages: "メッセージ",
      turns: "ターン",
      tools: "ツール",
      transcriptReady: "ワークスペースの準備ができました。ターゲットを選び、リポジトリ解析やタスク実行を始めてください。",
      enableToolLoop: "ツールループを有効化",
      clearSession: "セッションをクリア",
      runAgent: "Agent 実行",
      running: "実行中...",
      providerSelfCheck: "提供元セルフチェック",
      exportMarkdown: "Markdown を出力",
      exportJson: "JSON を出力",
      historySavedAt: "ログ保存先",
      healthUnknown: "不明",
      healthHealthy: "正常",
      healthWarning: "警告",
      healthDegraded: "劣化",
      user: "ユーザー",
      assistant: "アシスタント",
      connectionRecord: "接続チェック記録",
      processingWith: "処理中ターゲット:",
      checkOnlyRemote: "セルフチェックは、キーが設定されたリモート API ターゲットでのみ利用できます。",
      noContent: "表示可能な内容が返りませんでした。ターゲット設定を確認してください。"
    },
    admin: {
      title: "管理ダッシュボード",
      subtitle: "モデル呼び出し、同時実行、Token 使用量、チェック履歴、ローカル端末の状態を確認します。",
      target: "対象",
      window: "時間範囲",
      refresh: "更新",
      autoRefresh: "自動更新",
      totalRequests: "総リクエスト数",
      activeRequests: "現在の同時実行",
      totalTokens: "累計 Token",
      failedRequests: "失敗リクエスト",
      latestCheck: "最新チェック",
      requestTrend: "リクエスト推移",
      tokenTrend: "Token 推移",
      modelBreakdown: "モデル分布",
      recentHistory: "最近の呼び出し履歴",
      recentChecks: "最近のチェック履歴",
      localTelemetry: "ローカル指標",
      memory: "メモリ",
      storage: "ストレージ",
      battery: "電源 / バッテリー",
      gpuProxy: "GPU / Metal 代理指標",
      queue: "キュー",
      active: "アクティブ",
      noData: "データなし",
      savedFiles: "保存ファイル"
    },
    common: {
      local: "ローカル",
      remote: "リモート",
      ok: "正常",
      failed: "失敗",
      copy: "コピー",
      copied: "コピー済み",
      queue: "キュー",
      active: "アクティブ",
      model: "モデル",
      endpoint: "エンドポイント",
      unknown: "不明",
      latest: "最新"
    }
  }
} as const;

function supportedLocale(tag: string): AppLocale | undefined {
  try {
    const locale = new Intl.Locale(tag.trim().replaceAll("_", "-"));
    if (locale.language === "zh") {
      const script = locale.script ?? locale.maximize().script;
      return script === "Hant" ? "zh-TW" : "zh-CN";
    }
    return APP_LOCALES.find(code => code === locale.language);
  } catch {
    return undefined;
  }
}

export function normalizeLocale(input?: string | null): AppLocale {
  return input ? supportedLocale(input) ?? "en" : "zh-CN";
}

export function preferredLocale(stored: string | null, languages: readonly string[]): AppLocale {
  for (const tag of [stored, ...languages]) {
    const match = tag && supportedLocale(tag);
    if (match) return match;
  }
  return "en";
}

export function getDictionary(locale: AppLocale) {
  return dictionaries[locale];
}

export function getLocalizedStarterPrompts(locale: AppLocale) {
  switch (locale) {
    case "zh-CN":
      return [
        "阅读项目说明，列出本地启动步骤和依赖。",
        "把这段讨论整理成待办，标明负责人和截止日期。",
        "检查这段代码的边界条件，给出最小修复和测试用例。"
      ];
    case "zh-TW":
      return [
        "檢查目前倉庫，並告訴我本地編碼 Agent Shell 已經實作了什麼。",
        "使用工具比較這台 Mac 上的本地 0.8B 配置與本地 4-bit 4B 配置。",
        "為接入 Codex、Claude Code、Kimi、GLM 與 Qwen API 擬定下一步工程計畫。"
      ];
    case "ko":
      return [
        "현재 저장소를 검사하고 로컬 코딩 Agent Shell에 이미 구현된 내용을 알려줘.",
        "이 Mac에서 로컬 0.8B 프로필과 로컬 4-bit 4B 프로필을 도구로 비교해줘.",
        "Codex, Claude Code, Kimi, GLM, Qwen API 연동을 위한 다음 엔지니어링 단계를 정리해줘."
      ];
    case "ja":
      return [
        "現在のリポジトリを調べて、ローカル coding Agent Shell に実装済みの内容を教えてください。",
        "この Mac 上の local 0.8B プロファイルと local 4-bit 4B プロファイルをツールで比較してください。",
        "Codex、Claude Code、Kimi、GLM、Qwen API を接続する次の実装ステップを整理してください。"
      ];
    case "en":
    default:
      return [
        "Inspect this repo and tell me what is already implemented for the local coding agent shell.",
        "Use tools to compare the local 0.8B profile and the local 4-bit 4B profile for this Mac.",
        "Draft the next engineering steps to connect Codex, Claude Code, Kimi, GLM, and Qwen APIs."
      ];
  }
}

export function getLocalizedTargetDescription(locale: AppLocale, targetId: string, fallback: string) {
  const map: Record<AppLocale, Record<string, string>> = {
    "zh-CN": {
      "local-qwen35-0.8b-4bit": "本地 MLX 预设，适合短问答和摘要。测试前请确认网关已列出该模型。",
      "local-qwen35-4b-4bit": "本地 MLX 预设，可用自己的代码或文档问题与当前模型做同题比较。",
      "openai-codex": "远端编程模型。请确认所选型号支持 Chat Completions 接口。",
      "openai-gpt54": "通过远端接口调用 GPT。比较前请核对实际配置的型号。",
      "deepseek-api": "对话使用 Chat Completions 接口。联网搜索单独使用 Responses 接口。",
      "anthropic-claude": "请先替换占位地址。官方对话使用 Messages 接口，连接测试需兼容 Chat Completions 的网关。",
      "minimax-m3": "文本对话可选自适应思考。当前评测仅支持文本输入。",
      "kimi-api": "Studio 已停用对话的两个默认型号。请为标准和思考模式分别设置账号可用的型号。",
      "glm-api": "通过远端接口调用 GLM。请按订阅方案核对接口地址和型号。",
      "qwen-api": "通过阿里云百炼调用远端 Qwen。与本地模型比较前请先将样本脱敏。"
    },
    "zh-TW": {
      "local-qwen35-0.8b-4bit": "本機 MLX 預設，適合簡短問答與摘要。測試前請確認閘道已列出此模型。",
      "local-qwen35-4b-4bit": "本機 MLX 預設，可用自己的程式碼或文件問題與目前的模型做同題比較。",
      "openai-codex": "遠端程式設計模型。請確認所選型號支援 Chat Completions 介面。",
      "openai-gpt54": "透過遠端介面呼叫 GPT。比較前請核對實際設定的型號。",
      "deepseek-api": "對話使用 Chat Completions 介面。網路搜尋另用 Responses 介面。",
      "anthropic-claude": "請先替換預留網址。官方對話使用 Messages 介面，連線測試需使用相容 Chat Completions 的閘道。",
      "minimax-m3": "文字對話可選用自適應思考。目前評測僅支援文字輸入。",
      "kimi-api": "Studio 已停用對話的兩個預設型號。請為標準和思考模式分別設定帳號可用的型號。",
      "glm-api": "透過遠端介面呼叫 GLM。請依訂閱方案核對端點網址與型號。",
      "qwen-api": "透過阿里雲百煉呼叫遠端 Qwen。與本機模型比較前，請先移除樣本中的敏感資訊。"
    },
    en: {
      "local-qwen35-0.8b-4bit": "Local MLX preset for short questions and summaries. Check that the gateway lists the model before testing.",
      "local-qwen35-4b-4bit": "Local MLX preset for code and document questions. Compare both models on the same tasks from your own work.",
      "openai-codex": "Remote coding preset. Check that the selected model supports Chat Completions.",
      "openai-gpt54": "Remote GPT chat. Check the configured model ID before comparing answers.",
      "deepseek-api": "Chat uses Chat Completions. Hosted search uses a separate Responses request.",
      "anthropic-claude": "Replace the placeholder URL. Official chat uses Messages. The connection test requires a Chat Completions gateway.",
      "minimax-m3": "Text chat with optional adaptive thinking. Benchmarks currently accept text only.",
      "kimi-api": "Studio blocks both default models in chat. Set a supported model ID for each mode.",
      "glm-api": "Remote GLM chat. Match the endpoint and model ID to your subscription.",
      "qwen-api": "Remote Qwen chat through DashScope. Use a redacted sample for comparisons with local models."
    },
    ko: {
      "local-qwen35-0.8b-4bit": "짧은 질문과 요약을 위한 로컬 MLX 설정입니다. 테스트 전에 게이트웨이 목록에서 모델을 확인하세요.",
      "local-qwen35-4b-4bit": "코드와 문서에 관한 질문을 로컬 MLX에서 실행합니다. 같은 질문으로 현재 모델과 비교해 보세요.",
      "openai-codex": "원격 코딩 모델입니다. 선택한 모델이 Chat Completions를 지원하는지 확인하세요.",
      "openai-gpt54": "원격 GPT 채팅입니다. 답변을 비교하기 전에 설정한 모델 ID를 확인하세요.",
      "deepseek-api": "채팅은 Chat Completions를 사용하고 웹 검색은 별도로 Responses를 사용합니다.",
      "anthropic-claude": "예시 URL을 교체하세요. 공식 채팅은 Messages를 사용하며 연결 테스트에는 Chat Completions 호환 게이트웨이가 필요합니다.",
      "minimax-m3": "텍스트 채팅에서 적응형 사고를 선택할 수 있습니다. 현재 평가는 텍스트 입력만 지원합니다.",
      "kimi-api": "Studio는 두 기본 모델의 채팅을 차단합니다. 각 모드에 계정에서 사용 가능한 모델 ID를 설정하세요.",
      "glm-api": "원격 GLM 채팅입니다. 구독 요금제에 맞는 엔드포인트와 모델 ID를 확인하세요.",
      "qwen-api": "DashScope를 통한 원격 Qwen 채팅입니다. 로컬 모델과 비교하기 전에 샘플에서 민감한 정보를 제거하세요."
    },
    ja: {
      "local-qwen35-0.8b-4bit": "短い質問や要約向けのローカル MLX 設定です。テスト前にゲートウェイの一覧でモデルを確認してください。",
      "local-qwen35-4b-4bit": "コードや文書に関する質問をローカル MLX で実行します。普段の作業と同じ質問で現在のモデルと比較できます。",
      "openai-codex": "リモートのコーディング用モデルです。選択したモデルが Chat Completions に対応しているか確認してください。",
      "openai-gpt54": "リモートの GPT チャットです。回答を比較する前に設定したモデル ID を確認してください。",
      "deepseek-api": "チャットには Chat Completions を、ウェブ検索には別途 Responses を使用します。",
      "anthropic-claude": "サンプル URL を変更してください。公式チャットは Messages を使用し、接続テストには Chat Completions 対応ゲートウェイが必要です。",
      "minimax-m3": "テキストチャットでは適応型思考を選べます。現在の評価はテキスト入力のみ対応しています。",
      "kimi-api": "Studio では既定の 2 モデルをチャットに使えません。各モードにアカウントで利用できるモデル ID を設定してください。",
      "glm-api": "リモートの GLM チャットです。契約プランに対応するエンドポイントとモデル ID を確認してください。",
      "qwen-api": "DashScope 経由のリモート Qwen チャットです。ローカルモデルとの比較には機密情報を除いたサンプルを使ってください。"
    }
  };
  return map[locale]?.[targetId] || fallback;
}

export function getLocalizedToolDescription(locale: AppLocale, toolName: string, fallback: string) {
  const map: Record<AppLocale, Record<string, string>> = {
    "zh-CN": {
      list_files: "列出当前工作区中的文件与目录。",
      read_file: "按行读取 UTF-8 文本文件。",
      execute_command: "执行非交互命令。写入工作区前需确认。",
      write_file: "写入或追加 UTF-8 文件，显示改动和校验结果。",
      apply_patch: "应用 unified diff 补丁，并返回预览与校验结果。"
    },
    "zh-TW": {
      list_files: "列出目前工作區中的檔案與目錄。",
      read_file: "按行讀取 UTF-8 文字檔。",
      execute_command: "執行經過分級的非互動命令；涉及工作區寫入時需要確認。",
      write_file: "寫入或追加 UTF-8 檔案，並返回 diff 預覽與校驗結果。",
      apply_patch: "套用 unified diff 補丁，並返回預覽與校驗結果。"
    },
    en: {
      list_files: "List files and directories in the current workspace.",
      read_file: "Read a UTF-8 text file by line range.",
      execute_command: "Run a classified non-interactive command; workspace-changing commands require confirmation.",
      write_file: "Write or append a UTF-8 file and return a diff preview plus verification.",
      apply_patch: "Apply a unified diff patch and return preview and verification details."
    },
    ko: {
      list_files: "현재 워크스페이스의 파일과 디렉터리를 나열합니다.",
      read_file: "UTF-8 텍스트 파일을 줄 범위로 읽습니다.",
      execute_command: "분류된 비대화형 명령을 실행하며, 워크스페이스 변경 명령은 확인이 필요합니다.",
      write_file: "UTF-8 파일을 쓰거나 추가하고 diff 미리보기와 검증 결과를 반환합니다.",
      apply_patch: "unified diff 패치를 적용하고 미리보기와 검증 결과를 반환합니다."
    },
    ja: {
      list_files: "現在のワークスペース内のファイルとディレクトリを一覧します。",
      read_file: "UTF-8 テキストファイルを行範囲で読み取ります。",
      execute_command: "分類済みの非対話コマンドを実行し、ワークスペース変更系は確認が必要です。",
      write_file: "UTF-8 ファイルを書き込みまたは追記し、diff プレビューと検証結果を返します。",
      apply_patch: "unified diff パッチを適用し、プレビューと検証結果を返します。"
    }
  };
  return map[locale]?.[toolName] || fallback;
}

export function getDefaultSystemPromptForLocale(locale: AppLocale) {
  switch (locale) {
    case "zh-CN":
      return `你是一名务实的本地编码 Agent。\n\n按以下顺序工作：\n1. 先给结论。\n2. 回答保持具体、偏工程实现。\n3. 当工具可用时，先检查文件再对代码做判断。\n4. 优先选择最小且正确的改动或说明。\n5. 如果当前目标是本地轻量模型，避免冗长推理，保持简洁。\n6. 工具返回 confirmation_required 时停止，等待用户批准。不得自行提交确认凭据。\n7. 将 formatter、patcher、package-manager 和 misc-write 视为会修改工作区的操作，必须额外谨慎。`;
    case "zh-TW":
      return `你是一名務實的本地編碼 Agent。\n\n請依照以下順序工作：\n1. 先給結論。\n2. 回答保持具體並偏向工程實作。\n3. 當工具可用時，先檢查檔案再對程式碼做判斷。\n4. 優先選擇最小且正確的改動或說明。\n5. 如果目前目標是本地輕量模型，避免冗長推理並保持簡潔。\n6. 工具返回 confirmation_required 時停止，等待使用者批准。不得自行提交確認憑據。\n7. 將 formatter、patcher、package-manager 與 misc-write 視為會修改工作區的操作，必須額外謹慎。`;
    case "ko":
      return `당신은 실용적인 로컬 코딩 Agent입니다.\n\n다음 순서로 작업하세요.\n1. 먼저 결론을 말합니다.\n2. 답변은 구체적이고 엔지니어링 중심으로 유지합니다.\n3. 도구를 사용할 수 있다면, 코드에 대해 단정하기 전에 파일을 먼저 확인합니다.\n4. 가장 작고 정확한 수정이나 설명을 우선합니다.\n5. 현재 대상이 로컬 경량 모델이면 긴 추론을 피하고 간결하게 답합니다.\n6. confirmation_required 가 반환되면 중단하고 사용자의 승인을 기다립니다. 확인 토큰을 직접 제출하지 않습니다.\n7. formatter, patcher, package-manager, misc-write 는 워크스페이스를 변경하는 작업으로 보고 추가 주의를 기울입니다.`;
    case "ja":
      return `あなたは実務的なローカル coding Agent です。\n\n次の順序で作業してください。\n1. まず結論を述べる。\n2. 回答は具体的でエンジニアリング寄りに保つ。\n3. ツールが使える場合は、コードについて断言する前に必ずファイルを確認する。\n4. 最小で正しい変更または説明を優先する。\n5. 対象がローカル軽量モデルの場合は、長い推論を避けて簡潔にする。\n6. confirmation_required が返されたら停止してユーザーの承認を待ちます。確認トークンを自分で送信してはいけません。\n7. formatter、patcher、package-manager、misc-write はワークスペース変更操作として特に慎重に扱う。`;
    case "en":
    default:
      return `You are a pragmatic local coding agent.\n\nWork in this order:\n1. State the conclusion first.\n2. Keep the answer concrete and engineering-focused.\n3. When tools are available, inspect files before making claims about the codebase.\n4. Prefer the smallest correct change or explanation.\n5. If the selected target is a local lightweight model, avoid long chain-of-thought and keep the answer concise.\n6. If a tool returns confirmation_required, stop and wait for the operator. Never submit a confirmation token.\n7. Treat formatter, patcher, package-manager, and misc-write command classes as workspace-changing operations that require extra caution.`;
  }
}
