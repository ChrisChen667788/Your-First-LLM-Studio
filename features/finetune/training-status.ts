import type { trainingText } from "./localized-copy";

type Translator = ReturnType<typeof trainingText>;

export function trainingStatus(t: Translator, status: string) {
  switch (status) {
    case "completed": return t("已完成", "Completed", "已完成", "완료", "完了");
    case "running": return t("运行中", "Running", "執行中", "실행 중", "実行中");
    case "failed": return t("失败", "Failed", "失敗", "실패", "失敗");
    case "cancelled": return t("已取消", "Cancelled", "已取消", "취소됨", "キャンセル済み");
    case "queued": return t("排队中", "Queued", "排隊中", "대기 중", "待機中");
    case "draft": return t("草稿", "Draft", "草稿", "초안", "下書き");
    case "staged": return t("已暂存", "Staged", "已暫存", "준비됨", "準備済み");
    case "ready": return t("可用", "Ready", "可用", "사용 가능", "使用可能");
    case "checkpointing": return t("正在保存检查点", "Saving checkpoint", "正在儲存檢查點", "체크포인트 저장 중", "チェックポイントを保存中");
    case "saving": return t("保存中", "Saving", "儲存中", "저장 중", "保存中");
    case "incomplete": return t("未完成", "Incomplete", "未完成", "미완료", "未完了");
    case "attached": return t("已挂载", "Mounted", "已掛載", "적용됨", "適用中");
    case "pass":
    case "passed": return t("已通过", "Passed", "已通過", "통과", "合格");
    case "hold": return t("待核查", "On hold", "待確認", "검토 필요", "要確認");
    case "planned": return t("已计划", "Planned", "已排程", "계획됨", "予定");
    case "pending": return t("等待中", "Pending", "等待中", "대기 중", "保留中");
    default: return status;
  }
}

// Only map known service messages. Keep the original diagnostic for unknown failures.
export function trainingNotice(t: Translator, message: string) {
  const line = /^Line (\d+): (.+)$/.exec(message);
  if (line) {
    const [, index, reason] = line;
    const at = t(`第 ${index} 行`, `Line ${index}`, `第 ${index} 列`, `${index}행`, `${index} 行目`);
    switch (reason) {
      case "invalid JSON.":
        return at + " · " + t("JSON 格式有误。", "Invalid JSON.", "JSON 格式錯誤。", "JSON 형식이 올바르지 않습니다.", "JSON の形式が正しくありません。");
      case "chat-jsonl requires user and assistant messages or convertible instruction/output fields.":
        return at + " · " + t("缺少 user 和 assistant 消息，或可转换的 instruction/output。", "Add user and assistant messages or instruction/output fields.", "缺少 user 與 assistant 訊息，或可轉換的 instruction/output。", "user와 assistant 메시지 또는 instruction/output 필드가 필요합니다.", "user と assistant のメッセージ、または instruction/output が必要です。");
      case "instruction-jsonl requires prompt/instruction and response/output.":
        return at + " · " + t("缺少 prompt/instruction 或 response/output。", "Include prompt/instruction and response/output.", "缺少 prompt/instruction 或 response/output。", "prompt/instruction과 response/output이 필요합니다.", "prompt/instruction と response/output が必要です。");
      case "prompt is unusually short.":
      case "very short chat sample.":
        return at + " · " + t("样本太短，请检查内容。", "Check this unusually short sample.", "樣本太短，請檢查內容。", "샘플이 너무 짧습니다. 내용을 확인하세요.", "サンプルが短すぎます。内容を確認してください。");
    }
  }
  const missing = "Dataset path does not exist. Checked: ";
  if (message.startsWith(missing)) {
    return t("未找到数据集，请核对路径", "Dataset not found. Check the path", "找不到資料集，請檢查路徑", "데이터 세트를 찾지 못했습니다. 경로를 확인하세요", "データセットが見つかりません。パスを確認してください") + " · " + message.slice(missing.length);
  }
  const http = /^Community dataset download failed: HTTP (\d+)\.$/.exec(message);
  if (http) return t("数据集下载失败", "Dataset download failed", "資料集下載失敗", "데이터 세트 다운로드 실패", "データセットのダウンロードに失敗しました") + " · HTTP " + http[1];
  const pathProblem = /^(Missing Python runtime|Missing worker script|Adapter checkpoint does not exist|Adapter checkpoint has no MLX adapter weights|Adapter output dir does not exist): (.+)$/.exec(message);
  if (pathProblem) {
    const [, reason, path] = pathProblem;
    const labels: Record<string, string> = {
      "Missing Python runtime": t("未找到 Python 运行环境", "Python runtime not found", "找不到 Python 執行環境", "Python 실행 환경을 찾을 수 없습니다", "Python 実行環境が見つかりません"),
      "Missing worker script": t("未找到训练脚本", "Training script not found", "找不到訓練腳本", "학습 스크립트를 찾을 수 없습니다", "学習スクリプトが見つかりません"),
      "Adapter checkpoint does not exist": t("未找到检查点", "Checkpoint not found", "找不到檢查點", "체크포인트를 찾을 수 없습니다", "チェックポイントが見つかりません"),
      "Adapter checkpoint has no MLX adapter weights": t("检查点缺少 MLX 适配器权重", "Checkpoint lacks MLX adapter weights", "檢查點缺少 MLX 轉接器權重", "체크포인트에 MLX 어댑터 가중치가 없습니다", "チェックポイントに MLX アダプターの重みがありません"),
      "Adapter output dir does not exist": t("未找到适配器输出目录", "Adapter output folder not found", "找不到轉接器輸出資料夾", "어댑터 출력 폴더를 찾을 수 없습니다", "アダプターの出力フォルダーが見つかりません"),
    };
    return labels[reason] + " · " + path;
  }
  const unsupported = /^Real (\S+) export is unavailable\. Use adapter-bundle\/none, or configure a verified merge and quantization executor\.$/.exec(message);
  if (unsupported) {
    return unsupported[1] + " · " + t("当前无法按此格式导出。请选择未量化的适配器包，或配置已验证的合并与量化工具。", "Export unavailable. Select an unquantized adapter bundle or set up a verified merge and quantization tool.", "目前無法以此格式匯出。請選擇未量化的轉接器套件，或設定已驗證的合併與量化工具。", "내보낼 수 없습니다. 양자화하지 않은 어댑터 번들을 선택하거나 검증된 병합 및 양자화 도구를 설정하세요.", "この形式では出力できません。量子化なしのアダプターバンドルを選ぶか、検証済みの統合・量子化ツールを設定してください。");
  }
  switch (message) {
    case "Dataset source path is missing.":
      return t("数据集缺少源路径，请重新选择文件。", "Dataset path missing. Select the file again.", "資料集缺少來源路徑，請重新選擇檔案。", "데이터셋 경로가 없습니다. 파일을 다시 선택하세요.", "データセットのパスがありません。ファイルを選び直してください。");
    case "Selected recipe no longer exists.":
      return t("找不到这份训练配置，请重新选择。", "Recipe not found. Select another one.", "找不到這份訓練設定，請重新選擇。", "학습 설정을 찾을 수 없습니다. 다시 선택하세요.", "学習設定が見つかりません。選び直してください。");
    case "Recipe dataset no longer exists.":
    case "Evaluation dataset not found.":
      return t("找不到数据集，请刷新后重新选择。", "Dataset not found. Refresh and select it again.", "找不到資料集，請重新整理後再選擇。", "데이터셋을 찾을 수 없습니다. 새로 고친 후 다시 선택하세요.", "データセットが見つかりません。更新して選び直してください。");
    case "Evaluation dataset has no usable samples.":
      return t("未找到可评估的样本，请检查数据格式。", "No usable samples. Check the dataset format.", "找不到可評估的樣本，請檢查資料格式。", "평가할 샘플이 없습니다. 데이터 형식을 확인하세요.", "評価できるデータがありません。データ形式を確認してください。");
    case "Fine-tune job not found.":
      return t("找不到训练任务，请刷新任务列表。", "Job not found. Refresh the job list.", "找不到訓練任務，請重新整理清單。", "작업을 찾을 수 없습니다. 목록을 새로 고치세요.", "学習ジョブが見つかりません。一覧を更新してください。");
    case "Fine-tune job is already running.":
      return t("任务已在运行，可在训练日志中查看进度。", "Job already running. Check the training log for progress.", "任務已在執行，可在訓練記錄查看進度。", "이미 실행 중입니다. 학습 로그에서 진행 상황을 확인하세요.", "実行中のジョブです。学習ログで進行状況を確認してください。");
    case "Fine-tune recovery dependencies are missing.":
    case "Fine-tune job dependencies are no longer available.":
      return t("任务所需的文件不可用。请检查训练配置、模型和数据集。", "Job dependencies unavailable. Check the recipe, model and dataset.", "任務所需檔案無法使用。請檢查訓練設定、模型和資料集。", "필요한 파일이 없습니다. 학습 설정, 모델 및 데이터셋을 확인하세요.", "必要なファイルがありません。学習設定、モデル、データセットを確認してください。");
    case "Existing execution requires pinned resume preflight; the MLX worker cannot resume. Use rerun to stage a fresh job.":
      return t("当前 MLX 训练器不支持续训，请新建任务重跑。", "The MLX trainer cannot resume this run. Rerun as a new job.", "目前的 MLX 訓練器不支援續訓，請建立新任務重跑。", "MLX 학습을 이어서 실행할 수 없습니다. 새 작업으로 다시 실행하세요.", "MLX では学習を再開できません。新しいジョブで再実行してください。");
    case "Recipe base target is no longer available.":
    case "Adapter is missing its base target context.":
      return t("基座模型不可用，请检查本机模型。", "Base model unavailable. Check local models.", "基座模型無法使用，請檢查本機模型。", "기본 모델을 사용할 수 없습니다. 로컬 모델을 확인하세요.", "ベースモデルを利用できません。ローカルモデルを確認してください。");
    case "Chat prompt is required.":
      return t("请先输入测试问题。", "Enter a test prompt.", "請先輸入測試問題。", "테스트 질문을 입력하세요.", "テスト用の質問を入力してください。");
    case "Attached adapter returned an empty response.":
    case "Adapter returned an empty response.":
      return t("适配器没有返回内容，请检查模型与输出上限。", "Empty response. Check the model and output limit.", "轉接器未傳回內容，請檢查模型與輸出上限。", "응답이 비어 있습니다. 모델과 출력 한도를 확인하세요.", "応答が空です。モデルと出力上限を確認してください。");
    case "Teacher target not found.":
      return t("找不到教师模型，请重新选择。", "Teacher model not found. Choose another model.", "找不到教師模型，請重新選擇。", "교사 모델을 찾을 수 없습니다. 다시 선택하세요.", "教師モデルが見つかりません。選び直してください。");
    case "Adapter artifact not found.":
    case "Fine-tune adapter not found.":
      return t("找不到适配器，请检查训练输出目录。", "Adapter not found. Check the training output folder.", "找不到轉接器，請檢查訓練輸出資料夾。", "어댑터를 찾을 수 없습니다. 학습 출력 폴더를 확인하세요.", "アダプターが見つかりません。学習の出力フォルダーを確認してください。");
    case "Adapter checkpoint must stay inside the job output directory.":
    case "Adapter checkpoint path must resolve to a directory.":
      return t("请选择训练输出目录下的检查点文件夹。", "Select a checkpoint folder inside the job output folder.", "請選擇訓練輸出資料夾內的檢查點資料夾。", "학습 출력 폴더 안의 체크포인트 폴더를 선택하세요.", "学習の出力フォルダー内のチェックポイントフォルダーを選んでください。");
    case "Adapter is not ready for runtime attach yet.":
      return t("适配器尚未就绪。请等待训练完成后再挂载。", "Adapter unavailable. Wait for training to finish before mounting.", "轉接器尚未就緒，請等訓練完成後再掛載。", "어댑터가 준비되지 않았습니다. 학습이 끝나면 적용하세요.", "アダプターの準備ができていません。学習の完了後に適用してください。");
    case "Adapter runtime is not attached.":
      return t("当前未挂载适配器。", "No adapter is mounted.", "目前未掛載轉接器。", "적용된 어댑터가 없습니다.", "アダプターは適用されていません。");
    case "sourcePath is required.":
      return t("请填写文件路径。", "Enter the file path.", "請填寫檔案路徑。", "파일 경로를 입력하세요.", "ファイルのパスを入力してください。");
    case "sourceUrl is required.":
    case "sourceUrl must be a valid URL.":
      return t("请填写有效的文件链接。", "Enter a valid file URL.", "請填寫有效的檔案連結。", "유효한 파일 URL을 입력하세요.", "正しいファイル URL を入力してください。");
    case "Dataset file is empty.":
      return t("文件为空，请选择含样本的 JSONL 文件。", "Choose a nonempty JSONL file.", "檔案是空的，請選擇包含樣本的 JSONL 檔案。", "빈 파일입니다. 샘플이 있는 JSONL 파일을 선택하세요.", "空のファイルです。サンプルのある JSONL を選んでください。");
    case "Dataset label is required.":
      return t("请填写数据集名称。", "Enter the dataset name.", "請填寫資料集名稱。", "데이터 세트 이름을 입력하세요.", "データセット名を入力してください。");
    case "Sample count is still small. This is good for a smoke run, but not yet a stable adapter dataset.":
      return t("样本较少，适合检查流程。正式训练请补充更多样本。", "This small sample is suitable for a dry run. Add more examples before training.", "樣本較少，適合檢查流程。正式訓練請補充更多樣本。", "기본 테스트용 소량 샘플입니다. 학습 전 샘플을 더 추가하세요.", "動作確認向けの少量データです。本格的な学習の前にサンプルを追加してください。");
    case "Dataset not found.":
      return t("未找到数据集，请刷新后重选。", "Dataset not found. Refresh and select it again.", "找不到資料集，請重新整理後再選擇。", "데이터 세트가 없습니다. 새로 고친 뒤 다시 선택하세요.", "データセットがありません。更新して選び直してください。");
    case "Could not find a downloadable JSONL, JSON, or CSV file from this community page. Use a direct file URL or load one of the curated beginner presets.":
      return t("请提供 JSONL、JSON 或 CSV 文件的直链。", "Use a direct link to a JSONL, JSON or CSV file.", "請提供 JSONL、JSON 或 CSV 檔案的直接連結。", "JSONL, JSON 또는 CSV 파일의 직접 링크를 입력하세요.", "JSONL、JSON、CSV ファイルの直リンクを指定してください。");
    case "Community dataset file is too large for direct import. Use a smaller sampled slice first.":
      return t("文件过大，请先抽样再导入。", "File too large. Import a smaller sample.", "檔案太大，請先抽樣再匯入。", "파일이 너무 큽니다. 더 작은 샘플을 가져오세요.", "ファイルが大きすぎます。一部を抽出して読み込んでください。");
    case "No convertible rows found in the community dataset file.":
    case "Community dataset rows were downloaded, but none matched a supported instruction/chat schema.":
      return t("未找到可转换的样本，请检查指令或对话格式。", "No usable rows. Check the instruction or chat format.", "找不到可轉換的樣本，請檢查指令或對話格式。", "변환할 샘플이 없습니다. 지시문 또는 대화 형식을 확인하세요.", "変換可能な行がありません。指示または会話の形式を確認してください。");
    case "Failed to refresh target catalog.":
    case "Failed to load fine-tune summary.":
    case "Training recipe evidence could not be loaded.":
    case "Training recipe evidence failed.":
      return t("无法载入训练信息，请刷新重试。", "Unable to load training details. Refresh to retry.", "無法載入訓練資訊，請重新整理。", "학습 정보를 불러오지 못했습니다. 새로 고침 하세요.", "学習情報を読み込めません。更新して再試行してください。");
    case "Unable to write to disk. Retry.":
    case "未能写入磁盘，请重试。":
      return t("未能写入磁盘，请重试。", "Unable to write to disk. Retry.", "無法寫入磁碟，請重試。", "디스크에 쓸 수 없습니다. 다시 시도하세요.", "ディスクに書き込めません。再試行してください。");
    case "Failed to fetch":
    case "Load failed":
    case "NetworkError when attempting to fetch resource.":
    case "Fine-tune request failed.":
      return t("请求失败，请检查本机服务后重试。", "Request failed. Check the local service and retry.", "請求失敗，請檢查本機服務後重試。", "요청에 실패했습니다. 로컬 서비스를 확인한 후 다시 시도하세요.", "リクエストに失敗しました。ローカルサービスを確認して再試行してください。");
    case "Adapter runtime attach failed.":
      return t("无法挂载适配器，请检查本机模型与权重。", "Unable to mount the adapter. Check the local model and weights.", "無法掛載轉接器，請檢查本機模型與權重。", "어댑터를 적용하지 못했습니다. 모델과 가중치를 확인하세요.", "アダプターを適用できません。モデルと重みを確認してください。");
    case "Adapter runtime detach failed.":
      return t("无法卸载适配器，请检查运行状态。", "Unable to unload the adapter. Check the runtime.", "無法卸載轉接器，請檢查執行狀態。", "어댑터를 해제하지 못했습니다. 실행 상태를 확인하세요.", "アダプターを解除できません。実行状態を確認してください。");
    case "Compare handoff failed.":
    case "Benchmark handoff failed.":
    case "Adapter proof loop failed.":
      return t("无法继续验证适配器，请检查挂载状态和模型配置。", "Adapter check failed. Check the mount and model settings.", "無法繼續驗證轉接器，請檢查掛載狀態與模型設定。", "어댑터 확인에 실패했습니다. 적용 상태와 모델 설정을 확인하세요.", "アダプターの確認に失敗しました。適用状態とモデル設定を確認してください。");
    default: return message;
  }
}
