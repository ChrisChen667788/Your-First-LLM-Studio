import { trainingText } from "./localized-copy";

type Message = Parameters<ReturnType<typeof trainingText>>;

// Messages are keyed by the service's original result, never by a user's file content.
const messages: Record<string, Message> = {
  "复测记录含重复的 JSON 字段。": ["复测记录含重复的 JSON 字段。", "The file contains duplicate JSON keys.", "複測記錄含重復的 JSON 字段。", "JSON에 중복된 키가 있습니다.", "JSON に重複するキーがあります。"],
  "复测文件不完整或版本不匹配，请选择本机导出的 LoRA JSON。": ["复测文件不完整或版本不匹配，请选择本机导出的 LoRA JSON。", "Choose a complete LoRA replay JSON file exported by Studio.", "複測檔案不完整或版本不匹配，請選擇本機匯出的 LoRA JSON。", "Studio에서 내보낸 완전한 LoRA 재테스트 JSON을 선택하세요.", "Studio から出力した完全な LoRA 再テスト JSON を選んでください。"],
  "题号、材料和种子需要分别去重。": ["题号、材料和种子需要分别去重。", "Task IDs, materials and seeds must be distinct.", "題號、材料和種子需要分別去重。", "문항 ID, 자료, 시드는 각각 중복될 수 없습니다.", "問題 ID、資料、シードはそれぞれ重複できません。"],
  "材料重合清单与题号不匹配。": ["材料重合清单与题号不匹配。", "The overlap list contains duplicate or unknown task IDs.", "材料重合清單與題號不匹配。", "중복 목록의 문항 ID가 중복되거나 존재하지 않습니다.", "重複一覧に不明または重複した問題 ID があります。"],
  "译本来源组不一致。": ["译本来源组不一致。", "A translation points to conflicting sources.", "譯本來源組不一致。", "번역 원본이 일치하지 않습니다.", "翻訳の原典が一致しません。"],
  "旧档不支持卸载后复测字段。": ["旧档不支持卸载后复测字段。", "A v1 file cannot contain v2 replay data.", "舊檔不支援卸載後複測字段。", "이전 형식은 해제 후 재테스트를 지원하지 않습니다.", "旧形式は解除後の再テストに対応していません。"],
  "存在计划外或重复的题目与种子组合。": ["存在计划外或重复的题目与种子组合。", "A task and seed pair is duplicated or was never planned.", "存在計劃外或重復的題目與種子組合。", "중복되거나 계획에 없는 문항과 시드 쌍이 있습니다.", "問題とシードの組が重複しているか、予定外です。"],
  "量化或实际挂载未核实": ["量化或实际挂载未核实", "Quantization or mounted weights unverified", "量化或實際掛載未核實", "양자화 또는 실제 적용 미확인", "量子化または実際の適用が未確認"],
  "实际输入或解码参数不一致": ["实际输入或解码参数不一致", "Input or decoding records differ", "實際輸入或解碼參數不一致", "입력 또는 생성 설정 불일치", "入力または生成設定が不一致"],
  "卸载未通过检查": ["卸载未通过检查", "Unload checks incomplete or failed", "卸載未通過檢查", "해제 확인 미완료 또는 실패", "解除の確認が未完了または失敗"],
  "实际输入摘要缺失或重复": ["实际输入摘要缺失或重复", "Input fingerprints missing or duplicated", "實際輸入摘要缺失或重復", "입력 요약값 누락 또는 중복", "入力の要約値が不足または重複"],
  "挂载前后基座权重未能核对": ["挂载前后基座权重未能核对", "Base weights unverifiable", "掛載前後基座權重未能核對", "적용 전후 기본 가중치를 확인할 수 없음", "適用前後のベースの重みを検証できません"],
  "缺少同种子卸载复测": ["缺少同种子卸载复测", "Same-seed rollback check missing", "缺少同種子卸載複測", "동일 시드 해제 후 테스트 누락", "同一シードでの解除後テストなし"],
  "卸载复测的判分发生变化": ["卸载复测的判分发生变化", "A grade changed after unloading", "卸載複測的判分發生變化", "해제 후 채점 변경", "解除後に採点が変化"],
  "卸载复测同分但内容不一致": ["卸载复测同分但内容不一致", "Same score after unload, different content", "卸載複測同分但內容不一致", "해제 후 점수는 같지만 내용이 다릅니다", "解除後は同点でも内容が異なります"],
  "训练来源未知或材料重叠": ["训练来源未知或材料重叠", "Training source unknown or materials overlap", "訓練來源未知或材料重疊", "학습 출처 불명 또는 데이터 중복", "学習元が不明またはデータが重複"],
  "自选材料尚需人工确认未参与训练与挑选检查点": ["自选材料尚需人工确认未参与训练与挑选检查点", "Confirm that custom tasks were withheld from training and checkpoint selection", "自選材料尚需人工確認未參與訓練與挑選檢查點", "사용자 문항을 학습 또는 체크포인트 선택에 사용하지 않았는지 확인하세요", "独自の問題を学習やチェックポイントの選択に使っていないことを確認してください"],
  "有缺答、截断或无法判分的记录": ["有缺答、截断或无法判分的记录", "Missing, truncated or ungradable answers", "有缺答、截斷或無法判分的記錄", "누락, 잘림 또는 채점 불가 답변 있음", "未回答、途中終了、または採点不能の回答あり"],
  "两侧生效种子未核实": ["两侧生效种子未核实", "Both effective seeds must match the plan", "兩側生效種子未核實", "양쪽 실제 시드를 확인하세요", "両方の実効シードを確認してください"],
  "可核对的独立来源不足": ["可核对的独立来源不足", "Too few independent sources", "可核對的獨立來源不足", "독립 출처 부족", "独立した出典が不足"],
  "已请求停止，未取得完整的卸载记录。": ["已请求停止，未取得完整的卸载记录。", "Stop requested. No complete unload record.", "已請求停止，未取得完整的卸載記錄。", "중지를 요청했습니다. 해제 기록이 불완전합니다.", "停止を要求しました。解除の記録が不完全です。"],
  "单个文件不能超过 4 MiB。": ["单个文件不能超过 4 MiB。", "Choose a file up to 4 MiB.", "單個檔案不能超過 4 MiB。", "4 MiB 이하의 파일을 선택하세요.", "4 MiB 以下のファイルを選んでください。"],
  "请检查题目 JSON 与本机服务。": ["请检查题目 JSON 与本机服务。", "Check the task JSON and the local service.", "請檢查題目 JSON 與本機服務。", "문항 JSON과 로컬 서비스를 확인하세요.", "問題 JSON とローカルサービスを確認してください。"],
  "无法读取复测 JSON。": ["无法读取复测 JSON。", "Unable to read the replay file.", "無法讀取複測 JSON。", "재테스트 JSON을 읽을 수 없습니다.", "再テスト JSON を読み込めません。"],
  "请选择已完成的训练和有效的复测题，单次最多 20 题。": ["请选择已完成的训练和有效的复测题，单次最多 20 题。", "Choose a completed job and up to 20 valid cases.", "請選擇已完成的訓練和有效的複測題，單次最多 20 題。", "완료한 작업과 유효한 문항을 최대 20개 선택하세요.", "完了したジョブと有効な問題を 20 件以内で選んでください。"],
  "已有一轮 LoRA 复测在运行，请稍后重试。": ["已有一轮 LoRA 复测在运行，请稍后重试。", "A LoRA replay is already running. Try again later.", "已有一輪 LoRA 複測在執行，請稍後重試。", "LoRA 재테스트가 진행 중입니다. 잠시 후 다시 시도하세요.", "LoRA 再テストが進行中です。しばらくして再試行してください。"],
  "未找到已完成的作业或所选检查点。": ["未找到已完成的作业或所选检查点。", "Completed job or selected checkpoint not found.", "未找到已完成的作業或所選檢查點。", "완료한 작업 또는 체크포인트를 찾을 수 없습니다.", "完了したジョブまたはチェックポイントが見つかりません。"],
  "请等本机训练结束后再复测，避免资源竞争。": ["请等本机训练结束后再复测，避免资源竞争。", "Wait for local training to finish before testing.", "請等本機訓練結束後再複測，避免資源競爭。", "로컬 학습이 끝나면 다시 테스트하세요.", "ローカル学習が終わってから再テストしてください。"],
  "所选检查点的原始目录缺失或不可读，请确认已连接存放权重的硬盘。": ["所选检查点的原始目录缺失或不可读，请确认已连接存放权重的硬盘。", "Checkpoint unavailable. Check the drive containing its original weights.", "所選檢查點的原始目錄缺失或不可讀，請確認已連接存放權重的硬盤。", "체크포인트를 읽을 수 없습니다. 가중치가 있는 드라이브를 확인하세요.", "チェックポイントが見つかりません。重みを保存したドライブを確認してください。"],
  "请使用原始作业目录和检查点。": ["请使用原始作业目录和检查点。", "Use the original job directory and checkpoint.", "請使用原始作業目錄和檢查點。", "원래 작업 폴더와 체크포인트를 사용하세요.", "元のジョブフォルダーとチェックポイントを使ってください。"],
  "复测未完成，请核对本机 MLX 环境、原始基座、训练材料和检查点。运行超过 10 分钟可减少题量。": ["复测未完成，请核对本机 MLX 环境、原始基座、训练材料和检查点。运行超过 10 分钟可减少题量。", "Check MLX, the original base, training data and checkpoint. Reduce the case count if testing takes longer than 10 minutes.", "複測未完成，請核對本機 MLX 環境、原始基座、訓練材料和檢查點。執行超過 10 分鐘可減少題量。", "MLX, 원래 기본 모델, 데이터와 체크포인트를 확인하세요. 10분이 지나면 문항 수를 줄여 보세요.", "MLX、元のベース、データとチェックポイントを確認してください。10 分を超える場合は問題を減らしてください。"],
};

export function retestMessage(text: string, locale: string) {
  const t = trainingText(locale);
  return Object.hasOwn(messages, text)
    ? t(...messages[text])
    : t("复测未完成，请检查文件、任务和本机服务。", "Replay incomplete. Check the file, job and local service.", "複測未完成，請檢查檔案、任務和本機服務。", "재테스트를 완료하지 못했습니다. 파일, 작업, 로컬 서비스를 확인하세요.", "再テストが完了しませんでした。ファイル、ジョブ、ローカルサービスを確認してください。");
}

// Parser/type diagnostics are named by the evaluator. Values, JSON keys and paths belong to the user.
function checkValue(t: ReturnType<typeof trainingText>, value: string | undefined, kind: string): string {
  if (value === undefined) return t("缺失", "missing", "缺少", "누락", "なし");
  if (kind !== "parse" && kind !== "type") return value;
  if (value.startsWith("top-level ")) {
    return t("顶层类型", "Top-level type", "最上層類型", "최상위 자료형", "最上位の型") + " · " +
      checkValue(t, value.slice("top-level ".length), "type");
  }
  switch (value) {
    case "JSON object": return t("JSON 对象", "JSON object", "JSON 物件", "JSON 객체", "JSON オブジェクト");
    case "invalid JSON": return t("JSON 格式无效", "invalid JSON", "JSON 格式無效", "잘못된 JSON", "無効な JSON");
    case "duplicate JSON key": return t("JSON 键重复", "duplicate JSON key", "JSON 鍵重複", "중복된 JSON 키", "JSON キーの重複");
    case "Markdown fence": return t("Markdown 代码块", "Markdown code block", "Markdown 程式碼區塊", "Markdown 코드 블록", "Markdown コードブロック");
    case "object": return t("对象", "object", "物件", "객체", "オブジェクト");
    case "string": return t("字符串", "string", "字串", "문자열", "文字列");
    case "array": return t("数组", "array", "陣列", "배열", "配列");
    case "number": return t("数字", "number", "數字", "숫자", "数値");
    case "boolean": return t("布尔值", "boolean", "布林值", "불리언", "真偽値");
    case "missing": return t("缺失", "missing", "缺少", "누락", "なし");
    default: return value;
  }
}

export function retestFailure(t: ReturnType<typeof trainingText>, failure: import("@/lib/agent/types").PersonalJsonCheck) {
  const path = failure.differencePath ?? failure.key ??
    (failure.kind === "parse" ? "JSON" : t("字段集合", "Field names", "欄位名稱", "필드 이름", "フィールド名"));
  if (failure.reason === "unsafe-integer") {
    return path + " · " + t("整数超出可精确表示的范围", "Integer exceeds the safe range", "整數超出可精確表示的範圍", "정수가 안전 범위를 초과합니다", "整数が安全な範囲を超えています");
  }
  return path + t(" · 预期 ", " · expected ", " · 預期 ", " · 예상값 ", " · 正解 ") +
    checkValue(t, failure.expected, failure.kind) + t("，实际 ", ", actual ", "，實際 ", ", 실제값 ", "、実際 ") +
    checkValue(t, failure.actual, failure.kind);
}
