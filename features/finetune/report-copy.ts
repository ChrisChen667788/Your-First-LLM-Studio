import type { AgentFineTuneOperation } from "@/lib/agent/types";
import type { trainingText } from "./localized-copy";

type Translator = ReturnType<typeof trainingText>;
type Phrase = Parameters<Translator>;

const operationNames: Record<AgentFineTuneOperation["kind"], Phrase> = {
  evaluation: ["适配器评估", "Adapter evaluation", "轉接器評估", "어댑터 평가", "アダプター評価"],
  "chat-adapter": ["适配器对话", "Adapter chat", "轉接器對話", "어댑터 대화", "アダプターとの会話"],
  "export-adapter": ["导出适配器", "Adapter export", "匯出轉接器", "어댑터 내보내기", "アダプターの出力"],
  distillation: ["教师模型蒸馏", "Teacher distillation", "教師模型蒸餾", "교사 모델 증류", "教師モデルの蒸留"],
};

const titlePrefix: Record<AgentFineTuneOperation["kind"], string> = {
  evaluation: "Evaluation · ",
  "chat-adapter": "Adapter chat · ",
  "export-adapter": "Export · ",
  distillation: "Teacher distillation · ",
};

const artifacts: Record<string, Phrase> = {
  "Chat report": ["对话报告", "Chat report", "對話報告", "대화 보고서", "会話レポート"],
  "Transcript JSON": ["对话记录 JSON", "Transcript JSON", "對話記錄 JSON", "대화 기록 JSON", "会話履歴 JSON"],
  "Operation manifest": ["操作清单", "Operation manifest", "操作清單", "작업 명세", "操作一覧"],
  "Distilled dataset JSONL": ["蒸馏数据 JSONL", "Distilled dataset JSONL", "蒸餾資料 JSONL", "증류 데이터 JSONL", "蒸留データ JSONL"],
  "Distillation report": ["蒸馏报告", "Distillation report", "蒸餾報告", "증류 보고서", "蒸留レポート"],
  "Evaluation report": ["评估报告", "Evaluation report", "評估報告", "평가 보고서", "評価レポート"],
  "Predictions JSONL": ["预测结果 JSONL", "Predictions JSONL", "預測結果 JSONL", "예측 결과 JSONL", "予測結果 JSONL"],
  "Export report": ["导出报告", "Export report", "匯出報告", "내보내기 보고서", "出力レポート"],
  "Adapter export manifest": ["导出清单", "Export manifest", "匯出清單", "내보내기 명세", "出力一覧"],
  "Model card": ["模型卡", "Model card", "模型卡", "모델 카드", "モデルカード"],
  "Dataset card": ["数据集说明", "Dataset card", "資料集說明", "데이터셋 설명", "データセットの説明"],
  "Publish checklist": ["发布检查表", "Publish checklist", "發佈檢查表", "게시 점검표", "公開チェックリスト"],
  "Installable adapter package": ["适配器安装包", "Adapter package", "轉接器安裝套件", "어댑터 설치 패키지", "アダプターパッケージ"],
  "Adapter package manifest": ["安装包清单", "Package manifest", "安裝套件清單", "패키지 명세", "パッケージ一覧"],
  "Adapter package read-back receipt": ["安装包回读记录", "Package read-back receipt", "套件回讀記錄", "패키지 재확인 기록", "パッケージの再読込記録"],
};

const metrics: Record<string, Phrase> = {
  evaluationMetricSchemaVersion: ["指标版本", "Metric version", "指標版本", "지표 버전", "指標のバージョン"],
  sampleCount: ["成功样本", "Successful samples", "成功樣本", "성공한 샘플", "成功した件数"],
  requestedSampleCount: ["请求样本", "Requested samples", "請求樣本", "요청한 샘플", "要求した件数"],
  failedSampleCount: ["失败样本", "Failed samples", "失敗樣本", "실패한 샘플", "失敗した件数"],
  exactMatchRate: ["完全匹配率", "Exact match rate", "完全符合率", "정확히 일치한 비율", "完全一致率"],
  tokenOverlapF1: ["词元重叠 F1", "Token overlap F1", "詞元重疊 F1", "토큰 중첩 F1", "トークン重複 F1"],
  latencyMs: ["延迟（毫秒）", "Latency (ms)", "延遲（毫秒）", "지연 시간(ms)", "遅延（ミリ秒）"],
  mathEquivalence: ["数学等价", "Math equivalence", "數學等價", "수학적 동치", "数学的同値"],
  jsonValidity: ["JSON 有效率", "JSON validity", "JSON 有效率", "유효한 JSON 비율", "JSON 有効率"],
  temperature: ["温度", "Temperature", "溫度", "온도", "温度"],
  maxNewTokens: ["生成词元上限", "Output token limit", "生成詞元上限", "최대 생성 토큰", "最大出力トークン数"],
  maxShardSizeGb: ["分片上限（GB）", "Shard limit (GB)", "分片上限（GB）", "조각 크기 한도(GB)", "分割上限（GB）"],
  promptChars: ["输入字符", "Input characters", "輸入字元", "입력 문자 수", "入力文字数"],
  responseChars: ["回答字符", "Response characters", "回答字元", "답변 문자 수", "応答文字数"],
  totalTokens: ["总词元数", "Total tokens", "總詞元數", "총 토큰 수", "合計トークン数"],
  validationOk: ["数据校验", "Validation", "資料驗證", "데이터 검증", "データの検証"],
  eval_loss: ["验证损失", "Validation loss", "驗證損失", "검증 손실", "検証損失"],
  train_loss: ["训练损失", "Training loss", "訓練損失", "학습 손실", "学習損失"],
};

export function metricLabel(t: Translator, key: string) {
  if (key === "bleu1") return "BLEU-1";
  if (key === "rougeL") return "ROUGE-L";
  if (key === "topP") return "Top-p";
  return Object.hasOwn(metrics, key) ? t(...metrics[key]) : key;
}

export function artifactLabel(t: Translator, label: string) {
  return Object.hasOwn(artifacts, label) ? t(...artifacts[label]) : label;
}

export function operationTitle(t: Translator, { kind, title }: Pick<AgentFineTuneOperation, "title" | "kind">) {
  if (!Object.hasOwn(operationNames, kind)) return { name: kind, subject: title };
  const prefix = titlePrefix[kind];
  return { name: t(...operationNames[kind]), subject: title.startsWith(prefix) ? title.slice(prefix.length) : title };
}

// Only localize complete service templates. User text and unfamiliar output stay intact.
export function operationSummary(t: Translator, { kind, summary }: Pick<AgentFineTuneOperation, "summary" | "kind">) {
  if (kind === "evaluation") {
    const match = /^(\d+\/\d+) real adapter predictions · overlap F1 ([\d.e+-]+|null)$/.exec(summary);
    if (match) {
      const [, count, f1] = match;
      const samples = t("已获得预测", "Predictions returned", "已取得預測", "수신한 예측", "取得した予測");
      return samples + " " + count + " · " + metricLabel(t, "tokenOverlapF1") + " " + (f1 === "null" ? "—" : f1);
    }
  } else if (kind === "chat-adapter") {
    const chat = /^Generated a real adapter response with (.+)\.$/.exec(summary);
    if (chat) return t("回答模型", "Response model", "回答模型", "응답 모델", "応答モデル") + " · " + chat[1];
  } else if (kind === "distillation") {
    const rows = /^Generated (\d+\/\d+) real teacher instruction rows for (.+)\.$/.exec(summary);
    if (rows) return t("生成指令样本", "Instruction samples generated", "產生指令樣本", "생성한 지시 샘플", "生成した指示データ") + " " + rows[1] + " · " + rows[2];
  } else if (kind === "export-adapter") {
    const exported = /^Exported and verified (\S+) bytes in (.+)\.$/.exec(summary);
    if (exported) return t("已导出并校验", "Exported and verified", "已匯出並驗證", "내보내기 및 확인 완료", "出力と検証が完了") + " " + exportFormat(t, exported[1]) + " · " + exported[2];
  }
  return summary;
}

export function exportFormat(t: Translator, format: string) {
  switch (format) {
    case "gguf": return "GGUF";
    case "adapter-bundle": return t("适配器包", "Adapter bundle", "轉接器套件", "어댑터 번들", "アダプターバンドル");
    case "merged-mlx": return t("已合并 MLX", "Merged MLX", "已合併 MLX", "병합된 MLX", "統合済み MLX");
    default: return format;
  }
}

export function proofSummary(t: Translator, summary: string) {
  switch (summary) {
    case "Rollback proof detached the adapter and restored the previous attachment.":
      return t("已卸载适配器并恢复原挂载。", "Unloaded the adapter, then restored its previous mount.", "已卸載轉接器並恢復原掛載。", "어댑터를 해제한 후 이전 상태로 복원했습니다.", "アダプターを解除し、元の適用状態に戻しました。");
    case "Rollback proof attached the adapter, then rolled back to a detached state.":
      return t("已挂载适配器并恢复至未挂载状态。", "Mounted the adapter, then returned to the unmounted state.", "已掛載轉接器並恢復至未掛載狀態。", "어댑터를 적용한 후 다시 해제했습니다.", "アダプターを適用し、元の未適用状態に戻しました。");
    case "Rollback proof failed for an unknown reason.":
      return t("恢复检查失败，原因未知。", "Rollback check failed for an unknown reason.", "還原檢查失敗，原因未知。", "알 수 없는 이유로 복원 확인에 실패했습니다.", "原因不明のエラーで復元を確認できませんでした。");
    default: return summary;
  }
}

// The worker also emits free-form stdout. Only translate messages generated by Studio.
export function workerMessage(t: Translator, value: string): string {
  switch (value) {
    case "Loading MLX LoRA trainer.":
      return t("正在载入 MLX LoRA 训练器。", "Loading the MLX LoRA trainer.", "正在載入 MLX LoRA 訓練器。", "MLX LoRA 학습 도구를 불러오는 중입니다.", "MLX LoRA トレーナーを読み込んでいます。");
    case "MLX trainer booted.":
    case "Local fine-tune worker started.":
      return t("本机训练进程已启动。", "Local training worker started.", "本機訓練程序已啟動。", "로컬 학습 프로세스가 시작되었습니다.", "ローカルの学習プロセスを開始しました。");
    case "Fine-tune worker cancelled.":
    case "Fine-tune job cancelled.":
      return t("训练已取消。", "Training cancelled.", "訓練已取消。", "학습이 취소되었습니다.", "学習をキャンセルしました。");
    case "Fine-tune worker refused an unpinned or changed launch.":
      return t("启动配置未锁定或已更改。请核对配置后创建新任务。", "Launch settings are unverified or changed. Check them and create a new job.", "啟動設定未鎖定或已變更。請確認設定後建立新任務。", "실행 설정이 확인되지 않았거나 변경되었습니다. 설정을 검토한 후 새 작업을 만드세요.", "起動設定を確認できないか、設定が変更されました。設定を確認して新しいジョブを作成してください。");
    case "Job bundle staged.":
    case "Job bundle staged. Start the local worker when ready.":
      return t("任务已暂存，可在本机启动训练。", "Job staged. You can start local training.", "任務已暫存，可在本機啟動訓練。", "작업 준비가 끝났습니다. 로컬 학습을 시작할 수 있습니다.", "ジョブの準備ができました。ローカルで学習を開始できます。");
    case "Queued local MLX fine-tune worker.":
      return t("本机 MLX 训练正在排队。", "Local MLX training is queued.", "本機 MLX 訓練正在排隊。", "로컬 MLX 학습이 대기 중입니다.", "ローカル MLX 学習は待機中です。");
  }
  const validation = /^(Job bundle staged\.|Queued local MLX fine-tune worker\.|Local fine-tune worker started\.) Validation split had (\d+) sample\(s\), below batch size (\d+); merged it back into training to avoid MLX eval startup failure\.$/.exec(value);
  if (validation) {
    const [, prefix, samples, batch] = validation;
    return workerMessage(t, prefix) + " " + t(
      `验证样本不足（${samples} < ${batch}），已并回训练集，本次不做验证。`,
      `Validation set smaller than one batch (${samples} < ${batch}). Samples returned to training. Validation skipped.`,
      `驗證樣本不足（${samples} < ${batch}），已併回訓練集，本次不做驗證。`,
      `검증 샘플이 배치 크기보다 적어(${samples} < ${batch}) 학습에 다시 포함하고 검증을 건너뜁니다.`,
      `検証データが 1 バッチ未満（${samples} < ${batch}）のため学習に戻し、検証を省略します。`,
    );
  }
  const exit = /^Fine-tune worker failed with exit code (-?\d+)\.$/.exec(value);
  if (exit) return t("训练进程意外退出，退出码 ", "Training worker exited with code ", "訓練程序意外結束，結束碼 ", "학습 프로세스 종료 코드 ", "学習プロセスの終了コード ") + exit[1];
  const step = t("步数", "Step", "步數", "스텝", "ステップ");
  const loss = /^Step (\d+\/\d+): train loss ([\d.]+)$/.exec(value);
  if (loss) return step + " " + loss[1] + " · " + metricLabel(t, "train_loss") + " " + loss[2];
  const valid = /^Validation after step (\d+): loss ([\d.]+)$/.exec(value);
  if (valid) return step + " " + valid[1] + " · " + metricLabel(t, "eval_loss") + " " + valid[2];
  const saved = /^Saved adapter checkpoint at step (\d+)\.$/.exec(value);
  if (saved) return step + " " + saved[1] + " · " + t("已保存检查点", "Checkpoint saved", "已儲存檢查點", "체크포인트 저장됨", "チェックポイントを保存しました");
  const selected = /^Fine-tune worker completed successfully\. Selected checkpoint step (\d+) by ([\w.-]+)\.$/.exec(value);
  if (selected) return t("训练完成，已选择检查点", "Training complete. Selected checkpoint", "訓練完成，已選擇檢查點", "학습 완료. 선택된 체크포인트", "学習完了。選択したチェックポイント") + " " + selected[1] + " · " + metricLabel(t, selected[2]);
  const best = /^Backfilled best checkpoint from validation loss at step (\d+)\.$/.exec(value);
  if (best) return step + " " + best[1] + " · " + t("已按验证损失补录最佳检查点", "Best checkpoint restored from validation loss", "已按驗證損失補登最佳檢查點", "검증 손실로 최적 체크포인트 복원", "検証損失から最良チェックポイントを復元しました");
  const last = /^Backfilled final checkpoint marker at step (\d+)\.$/.exec(value);
  if (last) return step + " " + last[1] + " · " + t("已补录最终检查点", "Final checkpoint marker restored", "已補登最終檢查點", "최종 체크포인트 표시 복원", "最終チェックポイントの記録を復元しました");
  return value;
}
