import type { AppLocale } from "@/lib/i18n";

// Older integrations pass a boolean. The editor passes the exact interface locale.
type Language = AppLocale | boolean;
type Label = [string, string, string, string];

function localized(label: Label, language: Language) {
  return label[language === "zh-TW" ? 1 : language === "ko" ? 2 : language === "ja" ? 3 : 0];
}

// UI only. Persisted labels, graph IDs, event types and API values are left intact.
const builtInLabels: Record<string, Label> = {
  "Agent protected tool and resume": ["工具审批与恢复", "工具審批與復原", "도구 승인 및 재개", "ツール承認と再開"],
  "Retrieval grounded answer": ["知识库问答", "知識庫問答", "지식 베이스 질의응답", "ナレッジベースで回答"],
  "User prompt": ["用户输入", "使用者輸入", "사용자 입력", "ユーザー入力"],
  "Plan tool call": ["选择工具", "選擇工具", "도구 선택", "ツールを選択"],
  "Review protected action": ["审批操作", "審批操作", "작업 승인", "操作を承認"],
  "Execute protected action": ["执行已批准的操作", "執行已批准的操作", "승인된 작업 실행", "承認済み操作を実行"],
  "Verify tool result": ["检查工具结果", "檢查工具結果", "도구 결과 확인", "ツールの結果を確認"],
  "Final answer": ["最终回答", "最終回答", "최종 답변", "最終回答"],
  Question: ["问题", "問題", "질문", "質問"],
  "Retrieve ACL-filtered evidence": ["按权限检索", "按權限檢索", "권한에 따라 검색", "権限に基づく検索"],
  "Generate cited answer": ["生成带引用的回答", "生成帶引用的回答", "인용을 포함한 답변 생성", "引用付きの回答を生成"],
  "Verify citations": ["核对引用", "核對引用", "인용 확인", "引用を確認"],
  "Grounded answer": ["返回回答", "返回回答", "답변 반환", "回答を返す"],
  "Agent balanced": ["均衡", "均衡", "균형", "バランス"],
  "RAG grounded": ["知识库问答", "知識庫問答", "지식 베이스 질의응답", "ナレッジベースで回答"],
  "Workflow default": ["默认配置", "預設設定", "기본 설정", "既定の設定"],
  Input: ["输入", "輸入", "입력", "入力"],
  Model: ["模型", "模型", "모델", "モデル"],
  Retrieval: ["检索", "檢索", "검색", "検索"],
  Tool: ["工具", "工具", "도구", "ツール"],
  Guard: ["条件分支", "條件分支", "조건 분기", "条件分岐"],
  Approval: ["审批", "審批", "승인", "承認"],
  Evaluator: ["评测", "評測", "평가", "評価"],
  Output: ["输出", "輸出", "출력", "出力"],
};

const zh: Record<string, Label> = {
  ...builtInLabels,
  input: ["输入", "輸入", "입력", "入力"],
  model: ["模型", "模型", "모델", "モデル"],
  retrieval: ["检索", "檢索", "검색", "検索"],
  tool: ["工具", "工具", "도구", "ツール"],
  guard: ["条件分支", "條件分支", "조건 분기", "条件分岐"],
  approval: ["审批", "審批", "승인", "承認"],
  evaluator: ["评测", "評測", "평가", "評価"],
  output: ["输出", "輸出", "출력", "出力"],
  error: ["错误", "錯誤", "오류", "エラー"],
  none: ["无", "無", "없음", "なし"],
  read: ["读取", "讀取", "읽기", "読み取り"],
  write: ["写入", "寫入", "쓰기", "書き込み"],
  external: ["外部操作", "外部操作", "외부 작업", "外部操作"],
  "replay-safe": ["允许重放", "允許重放", "재생 가능", "再生可"],
  "idempotency-key": ["按操作号去重", "按操作號去重", "작업 ID로 중복 제거", "操作 ID で重複排除"],
  "manual-review": ["人工复核", "人工復核", "수동 검토", "手動確認"],
  idle: ["未开始", "未開始", "시작 전", "未開始"],
  running: ["运行中", "執行中", "실행 중", "実行中"],
  "paused-breakpoint": ["已在断点暂停", "已在斷點暫停", "중단점에서 멈춤", "ブレークポイントで停止"],
  "waiting-approval": ["等待批准", "等待批准", "승인 대기", "承認待ち"],
  completed: ["已完成", "已完成", "완료", "完了"],
  rejected: ["已拒绝", "已拒絕", "거부됨", "却下"],
  failed: ["失败", "失敗", "실패", "失敗"],
  current: ["当前", "當前", "현재", "現在"],
  breakpoint: ["断点", "斷點", "중단점", "ブレークポイント"],
  draft: ["草稿", "草稿", "초안", "下書き"],
  published: ["已发布", "已發布", "게시됨", "公開済み"],
  retired: ["已停用", "已停用", "사용 중지", "廃止"],
  "node-succeeded": ["节点完成", "節點完成", "노드 완료", "ノード完了"],
  "approval-granted": ["已批准", "已批准", "승인됨", "承認済み"],
  "approval-rejected": ["已拒绝", "已拒絕", "거부됨", "却下"],
  start: ["开始运行", "開始執行", "시작", "実行開始"],
  resume: ["恢复运行", "復原執行", "재개", "再開"],
  continue: ["继续运行", "繼續執行", "계속 실행", "実行を続行"],
  state: ["状态变更", "狀態變更", "상태 변경", "状態変更"],
  pass: ["通过", "通過", "통과", "合格"],
  hold: ["待确认", "待確認", "확인 대기", "確認待ち"],
  blocked: ["未通过", "未通過", "미통과", "未合格"],
  "evidence-needed": ["待验证", "待驗證", "검증 대기", "要検証"],
  pending: ["待检查", "待檢查", "점검 대기", "未確認"],
  redacted: ["已脱敏", "已脫敏", "가려짐", "マスク済み"],
  "not-recorded": ["无记录", "無記錄", "기록 없음", "履歴なし"],
  approved: ["已批准", "已批准", "승인됨", "承認済み"],
  protected_tool_requested: ["需要审批", "需要審批", "승인 필요", "要承認"],
  off: ["关闭", "關閉", "꺼짐", "オフ"],
  auto: ["自动", "自動", "자동", "自動"],
  required: ["必须使用", "必須使用", "사용 필수", "必須"],
  "tool-policy": ["工具策略", "工具策略", "도구 정책", "ツールポリシー"],
  "knowledge-base": ["知识库", "知識庫", "지식 베이스", "ナレッジベース"],
  prompt: ["提示词", "提示詞", "프롬프트", "プロンプト"],
  profile: ["配置", "設定", "설정", "設定"],
  dataset: ["数据集", "資料集", "데이터 세트", "データセット"],
  active: ["当前模型", "當前模型", "현재 모델", "現在のモデル"],
  "Typed request entry": ["接收请求", "接收請求", "요청 수신", "リクエストを受信"],
  "Profile-pinned inference": ["使用指定模型生成回答", "使用指定模型生成回答", "지정한 모델로 답변 생성", "指定モデルで回答を生成"],
  "ACL-filtered evidence": ["按权限查找资料", "按權限查找資料", "권한에 맞는 자료 검색", "権限に応じて資料を検索"],
  "Audited capability call": ["调用工具并记录操作", "呼叫工具並記錄操作", "도구 호출과 작업 기록", "ツールの呼び出しと記録"],
  "Conditional policy branch": ["按条件选择下一步", "按條件選擇下一步", "다음 단계 선택", "条件に応じて次へ"],
  "Human protected-action gate": ["等待人工确认", "等待人工確認", "사용자 확인 대기", "手動確認を待機"],
  "Quality or policy check": ["检查结果是否符合要求", "檢查結果是否符合要求", "요건 충족 여부 확인", "要件を満たすか確認"],
  "Typed response exit": ["返回处理结果", "返回處理結果", "결과 반환", "結果を返す"],
  "Workflow graph must contain exactly one input node.": ["请保留一个输入节点。", "請保留一個輸入節點。", "입력 노드를 하나만 유지하세요.", "入力ノードは 1 つにしてください。"],
  "Workflow graph must contain at least one output node.": ["请添加输出节点。", "請添加輸出節點。", "출력 노드를 추가하세요.", "出力ノードを追加してください。"],
  "Workflow graph contains a cycle.": ["连线形成了循环，请移除回到上游的连线。", "連線形成了循環，請移除回到上游的連線。", "순환하는 연결을 제거하세요.", "循環しています。前段に戻る接続を削除してください。"],
  "Workflow graph must contain 2 to 64 nodes.": ["工作流需要 2 至 64 个节点。", "工作流需要 2 至 64 個節點。", "노드는 2~64개가 필요합니다.", "ノード数は 2～64 個にしてください。"],
  "No output node is reachable from the input node.": ["请将输入节点连接到输出节点。", "請將輸入節點連線到輸出節點。", "입력에서 출력까지 연결하세요.", "入力から出力まで接続してください。"],
  "No immutable runtime profile is pinned to this graph version.": ["当前版本未指定运行配置。", "當前版本未指定執行設定。", "현재 버전에 실행 설정이 없습니다.", "この版には実行設定がありません。"],
  "No immutable input artifacts are pinned to this graph version.": ["当前版本未指定输入文件。", "當前版本未指定輸入檔案。", "현재 버전에 입력 파일이 없습니다.", "この版には入力ファイルがありません。"],
  "Both workflow edge nodes must exist.": ["请重新选择连线两端的节点。", "請重新選擇連線兩端的節點。", "양쪽 노드를 다시 선택하세요.", "接続の両端を再選択してください。"],
  "Workflow edge already exists.": ["这条连线已存在。", "這條連線已存在。", "이미 연결되어 있습니다.", "すでに接続されています。"],
  "Workflow registry could not be loaded.": ["工作流加载失败，请重试。", "工作流載入失敗，請重試。", "워크플로를 불러오지 못했습니다. 다시 시도하세요.", "ワークフローを読み込めません。再試行してください。"],
  "Workflow promotion evidence could not be loaded.": ["检查结果加载失败，请重试。", "檢查結果載入失敗，請重試。", "점검 결과를 다시 불러오세요.", "確認結果を再読み込みしてください。"],
  "Workflow action failed.": ["操作未完成，请检查当前版本并重试。", "操作未完成，請檢查當前版本並重試。", "작업하지 못했습니다. 버전을 확인하고 다시 시도하세요.", "操作に失敗しました。版を確認して再試行してください。"],
  "Node config must be valid JSON.": ["请检查节点参数。使用 JSON 对象填写。", "請檢查節點參數。使用 JSON 對象填寫。", "노드 설정은 JSON 객체로 입력하세요.", "ノード設定には JSON オブジェクトを指定してください。"],
  "Missing checkpoint. Review the original run before starting a new one.":
    ["旧记录缺少检查点。请先核对原运行，再新建任务。", "舊記錄缺少檢查點。請先核對原執行，再新建任務。", "체크포인트가 없습니다. 이전 실행을 확인한 후 새로 시작하세요.", "チェックポイントがありません。元の実行を確認して新規作成してください。"],
  "Workflow revision changed. Review the original run before starting a new one.":
    ["工作流版本已改变。请先核对原运行，再新建任务。", "工作流版本已改變。請先核對原執行，再新建任務。", "버전이 바뀌었습니다. 이전 실행을 확인한 후 새로 시작하세요.", "版が変わりました。元の実行を確認して新規作成してください。"],
  "Input has changed. Start a separate run.": ["输入已更改，请新建任务。", "輸入已更改，請新建任務。", "입력이 변경되었습니다. 새 작업을 시작하세요.", "入力が変わりました。新規作成してください。"],
  "Write receipt missing. Check the original ticket before proceeding.":
    ["缺少写入回执。请先到原系统核对工单。", "缺少寫入回執。請先到原系統核對工單。", "쓰기 확인서가 없습니다. 원본 티켓을 확인하세요.", "書き込みの証跡がありません。元のチケットを確認してください。"],
  "Write outcome unknown. Check the original ticket. Replay is blocked.":
    ["写入结果未知，已停止回放。请到原系统核对工单。", "寫入結果未知，已停止回放。請到原系統核對工單。", "쓰기 결과가 불명확해 재생을 중지했습니다. 원본 티켓을 확인하세요.", "書き込み結果が不明なため再生を停止しました。元のチケットを確認してください。"],
  "Checkpoint mismatch. Review the original run.": ["检查点与原运行不符，请核对记录。", "檢查點與原執行不符，請核對記錄。", "체크포인트가 다릅니다. 기록을 확인하세요.", "チェックポイントが異なります。記録を確認してください。"],
  "This node requires manual review.": ["请先人工核对此节点。", "請先人工核對此節點。", "노드를 직접 확인하세요.", "ノードを手動で確認してください。"],
  "Select a failed run or a completed output to replay.": ["请选择失败记录或已完成的输出。", "請選擇失敗記錄或已完成的輸出。", "실패한 실행 또는 완료된 출력을 선택하세요.", "失敗した実行または完了した出力を選択してください。"],
  "A recovery run already exists. Open it to continue.": ["已有恢复记录，请打开后继续。", "已有復原記錄，請打開後繼續。", "기존 복구 기록을 열어 계속하세요.", "既存の復旧履歴を開いて続行してください。"],
  "Only the output node will run again.": ["仅重新生成输出，保留上游结果。", "僅重新生成輸出，保留上游結果。", "이전 결과를 유지하고 출력만 다시 생성합니다.", "前段の結果を残して出力のみを再生成します。"],
  "Continue from the failed node in a separate run.": ["恢复时将从失败节点新建运行，保留上游结果。", "復原時將從失敗節點新建執行，保留上游結果。", "이전 결과를 유지하고 실패한 노드에서 새로 실행합니다.", "前段の結果を残し、失敗したノードから新しく実行します。"],
  "Deployment target is unavailable.": ["目标版本不可用，请刷新后重新选择。", "目標版本不可用，請重新整理後重新選擇。", "대상 버전이 없습니다. 새로고침 후 다시 선택하세요.", "対象の版がありません。更新後に再選択してください。"],
  "Deployment revision changed. Refresh and review.": ["版本已更新，请刷新后重新核对。", "版本已更新，請重新整理後重新核對。", "버전이 바뀌었습니다. 새로고침하고 확인하세요.", "版が変わりました。更新して確認してください。"],
  "Connector permissions or approval paths changed. Switch blocked.":
    ["连接器权限或审批路径已变化，无法直接切换。", "連線器權限或審批路徑已變化，無法直接切換。", "권한이나 승인 경로가 변경되어 전환할 수 없습니다.", "権限や承認経路の変更により切り替えできません。"],
  "A valid key for the target version is required.": ["请检查目标版本的调用密钥是否有效。", "請檢查目標版本的呼叫密鑰是否有效。", "대상 버전의 키를 확인하세요.", "対象版のキーを確認してください。"],
  "Failed to fetch": ["连接失败，请检查本地服务后重试。", "連線失敗，請檢查本地服務後重試。", "연결하지 못했습니다. 로컬 서비스를 확인하고 다시 시도하세요.", "接続できません。ローカルサービスを確認して再試行してください。"],
  "Workflow debugger evidence could not be loaded.": ["调试记录加载失败，请重试。", "偵錯記錄載入失敗，請重試。", "디버그 기록을 불러오지 못했습니다. 다시 시도하세요.", "デバッグ履歴を読み込めません。再試行してください。"],
  "Debugger action failed.": ["操作未完成，请检查运行记录。", "操作未完成，請檢查執行記錄。", "실행 기록을 확인하세요.", "実行履歴を確認してください。"],
  "No persisted workflow execution and graph version are available for node-level debugging.":
    ["暂无可调试的运行记录。", "暫無可偵錯的執行記錄。", "디버그할 실행이 없습니다.", "デバッグできる実行はありません。"],
  "Failed replay-safe/idempotent node may resume under the existing operator boundary.":
    ["可从失败节点恢复运行。", "可從失敗節點復原執行。", "실패한 노드에서 재개할 수 있습니다.", "失敗したノードから再開できます。"],
  "Breakpoint is active; continue is operator-controlled.": ["已暂停，可从断点继续。", "已暫停，可從斷點繼續。", "일시 정지됨. 중단점에서 재개할 수 있습니다.", "一時停止中です。ブレークポイントから再開できます。"],
  "Manual-review node requires a new approval decision.": ["需要重新审批。", "需要重新審批。", "다시 승인해야 합니다.", "再承認が必要です。"],
  "Create a replay fork or select a failed execution to recover.": ["新建回放或选择失败的记录。", "新建回放或選擇失敗的記錄。", "새로 재생하거나 실패 기록을 선택하세요.", "新しく再生するか、失敗履歴を選択してください。"],
  "Execution graph id/version does not match the resolved graph.": ["工作流或版本与记录不符。", "工作流或版本與記錄不符。", "워크플로나 버전이 기록과 다릅니다.", "ワークフローまたは版が記録と異なります。"],
  "Resolved graph has no immutable digest.": ["当前版本缺少校验值。", "當前版本缺少驗證值。", "체크섬이 없습니다.", "チェックサムがありません。"],
  "Debugger receipts require a published immutable graph version.": ["请先发布工作流版本。", "請先發布工作流版本。", "먼저 워크플로를 게시하세요.", "先にワークフローを公開してください。"],
  "Current execution node cannot be located in this graph version.": ["当前版本中找不到该节点。", "當前版本中找不到該節點。", "이 버전에서 노드를 찾지 못했습니다.", "この版でノードが見つかりません。"],
  "No failed execution with a redacted error card is selected.": ["暂无可检查的失败记录。", "暫無可檢查的失敗記錄。", "확인할 실패 기록이 없습니다.", "確認できる失敗履歴はありません。"],
  "No matching replay receipt proves protected side effects were omitted.":
    ["尚未确认回放是否跳过了受保护操作。", "尚未確認回放是否跳過了受保護操作。", "보호된 작업을 건너뛰었는지 확인하지 못했습니다.", "保護された操作のスキップは未確認です。"],
  "No matching state-diff receipt proves the replay stopped at a breakpoint.": ["尚未确认回放是否在断点暂停。", "尚未確認回放是否在斷點暫停。", "재생이 중단점에서 멈췄는지 확인하지 못했습니다.", "再生時にブレークポイントで停止したかは未確認です。"],
  "Distributed checkpointer, production trace retention, browser workflow acceptance, and operator recovery review remain production HOLD gates.":
    ["分布式恢复、生产日志留存、浏览器操作及人工恢复仍需验证。", "分布式復原、生產記錄留存、瀏覽器操作及人工復原仍需驗證。", "분산 복구, 운영 로그 보관, 브라우저 조작과 수동 복구를 검증해야 합니다.", "分散復旧、本番ログの保存、ブラウザ操作、手動復旧の確認が必要です。"],
};

const validation: [RegExp, Label][] = [
  [/^Node (.+) requires a label\.$/, ["请为节点 $1 填写名称。", "請為節點 $1 填寫名稱。", "노드 $1의 이름을 입력하세요.", "ノード $1 の名前を入力してください。"]],
  [/^Node (.+) is a dead end\.$/, ["请为节点 $1 添加后续连线。", "請為節點 $1 添加後續連線。", "노드 $1에 다음 연결을 추가하세요.", "ノード $1 に出力先を接続してください。"]],
  [/^Node (.+) is unreachable from the input node\.$/, ["输入节点无法到达 $1，请补全连线。", "輸入節點無法到達 $1，請補全連線。", "입력 노드에서 $1까지 연결하세요.", "入力から $1 まで接続してください。"]],
  [/^Input node (.+) cannot have inbound edges\.$/, ["输入节点 $1 不能作为连线终点。", "輸入節點 $1 不能作為連線終點。", "입력 노드 $1을 끝점으로 사용할 수 없습니다.", "入力ノード $1 を終点にはできません。"]],
  [/^Output node (.+) cannot have outbound edges\.$/, ["输出节点 $1 不能作为连线起点。", "輸出節點 $1 不能作為連線起點。", "출력 노드 $1을 시작점으로 사용할 수 없습니다.", "出力ノード $1 を始点にはできません。"]],
  [
    /^Side-effect node (.+) cannot use replay-safe resume\.$/,
    ["节点 $1 涉及写入或外部操作，请选择去重或人工复核。", "節點 $1 涉及寫入或外部操作，請選擇去重或人工復核。", "노드 $1에는 중복 제거나 수동 검토가 필요합니다.", "書き込みまたは外部操作を行うノード $1 には重複排除か手動確認を指定してください。"],
  ],
  [/^Approval node (.+) must use manual-review resume\.$/, ["请将审批节点 $1 的恢复方式设为人工复核。", "請將審批節點 $1 的復原方式設為人工復核。", "승인 노드 $1에 수동 검토를 설정하세요.", "承認ノード $1 に手動確認を設定してください。"]],
  [
    /^Guard node (.+) should expose at least two conditional branches\.$/,
    ["建议为节点 $1 设置至少两个分支条件。", "建議為節點 $1 設定至少兩個分支條件。", "노드 $1에 분기 조건을 두 개 이상 추가하세요.", "ノード $1 に分岐条件を 2 つ以上設定してください。"],
  ],
  [/^Workflow draft revision conflict: .+$/, ["其他窗口已更新草稿。请先保留当前修改，再刷新页面。", "其他窗口已更新草稿。請先保留當前修改，再重新整理頁面。", "다른 창에서 초안이 변경되었습니다. 변경 내용을 보관하고 새로고침하세요.", "別のウィンドウで更新されました。変更を控えてから再読み込みしてください。"]],
];

export function workflowText(value: string, language: Language): string {
  if (language === true || language === "en") return value;
  if (Object.hasOwn(zh, value)) return localized(zh[value], language);
  const match = validation.find(([pattern]) => pattern.test(value));
  return match ? value.replace(match[0], localized(match[1], language)) : value;
}

// Only translate known UI terms. Never apply a status name to a user's own node or branch.
const englishTerms: Record<string, string> = {
  input: "Input",
  model: "Model",
  retrieval: "Retrieval",
  tool: "Tool",
  guard: "Condition",
  approval: "Approval",
  evaluator: "Evaluator",
  output: "Output",
  none: "None",
  read: "Read",
  write: "Write",
  external: "External action",
  "replay-safe": "Safe to replay",
  "idempotency-key": "Deduplicate by key",
  "manual-review": "Manual review",
  idle: "Not started",
  running: "Running",
  completed: "Completed",
  rejected: "Rejected",
  failed: "Failed",
  current: "Current",
  breakpoint: "Breakpoint",
  "paused-breakpoint": "Paused at breakpoint",
  "waiting-approval": "Awaiting approval",
  draft: "Draft",
  published: "Published",
  retired: "Retired",
  "node-succeeded": "Node completed",
  "approval-granted": "Approved",
  "approval-rejected": "Rejected",
  start: "Started",
  resume: "Resumed",
  continue: "Continued",
  state: "State change",
  pass: "Passed",
  hold: "On hold",
  blocked: "Blocked",
  "evidence-needed": "Unverified",
  pending: "Pending",
  "tool-policy": "Tool policy",
  "knowledge-base": "Knowledge base",
  prompt: "Prompt",
  profile: "Profile",
  dataset: "Dataset",
  off: "Off",
  auto: "Automatic",
  required: "Required",
  active: "Current model",
};

export function workflowTerm(value: string, language: Language): string {
  if (language !== true && language !== "en") return workflowText(value, language);
  return Object.hasOwn(englishTerms, value) ? englishTerms[value] : value;
}

export function workflowLabel(value: string, language: Language): string {
  return language !== true && language !== "en" && Object.hasOwn(builtInLabels, value) ? localized(builtInLabels[value], language) : value;
}

export function workflowCondition(value: string, language: Language): string {
  if (value === "protected_tool_requested") return language === true || language === "en" ? "Approval required" : localized(zh[value], language);
  if (value === "approved") return language === true || language === "en" ? "Approved" : localized(zh[value], language);
  return value;
}

export function workflowTitle(graph: { id: string; label: string }, language: Language): string {
  if ((language === true || language === "en") && graph.id === "agent-protected-tool-resume" && graph.label === "Agent protected tool and resume")
    return "Tool approval & resume";
  return workflowLabel(graph.label, language);
}
