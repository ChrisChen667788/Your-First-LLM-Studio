import type { useInterfaceText } from "@/components/layout/LocaleProvider";

export type UI = ReturnType<typeof useInterfaceText>;
export function archiveCopy(ui: UI) {
  const names = {
    summary: ui("可分享摘要", "Summary", "可分享摘要", "공유용 요약", "共有用サマリー"),
    private: ui("私有复跑包", "Private archive", "私人評測封存檔", "비공개 보관 파일", "非公開アーカイブ"),
    receipt: ui("脱敏逐项记录", "Redacted results", "去識別化逐項記錄", "비식별 결과", "匿名化した結果"),
  };
  const verdicts = {
    retain: ui("保留当前", "Keep current", "保留目前設定", "현재 설정 유지", "現行を維持"),
    replace: ui("采用候选", "Switch to candidate", "採用候選", "후보로 교체", "候補に切替"),
    "both-fail": ui("双方均未满足", "Neither qualified", "雙方均不符合", "둘 다 미달", "両方とも未達"),
    insufficient: ui("证据不足", "Inconclusive", "證據不足", "근거 부족", "根拠不足"),
  };
  function savedLabel(text: string) {
    const privatePrefix = "私有复跑包 · ";
    if (text.startsWith(privatePrefix)) return names.private + " · " + text.slice(privatePrefix.length);
    const match = /^(脱敏逐项记录|可分享摘要) · (\d+) (?:条|个场景)$/.exec(text);
    return match ? (match[1] === "可分享摘要" ? names.summary : names.receipt) + " · " + match[2] : text;
  }
  return { names, verdicts, savedLabel };
}

export function archiveError(message: string, ui: UI) {
  if (message === "many")
    return ui(
      "请一次只放入一个归档。",
      "Drop one archive at a time.",
      "請一次只放入一個歸檔。",
      "한 번에 파일 하나만 놓으세요.",
      "一度に1件だけドロップしてください。",
    );
  if (message === "invalid-file")
    return ui(
      "无法读取归档。请选择换模评测导出的 JSON 文件。",
      "Cannot read the archive. Choose a JSON file exported from a comparison.",
      "無法讀取歸檔。請選擇換模評測匯出的 JSON 檔案。",
      "파일을 읽을 수 없습니다. 모델 교체 평가에서 내보낸 JSON을 선택하세요.",
      "アーカイブを読み込めません。モデル切替の評価で出力した JSON を選択してください。",
    );
  if (message === "文件校验值不匹配。")
    return ui(
      "校验值不匹配。请从原设备重新导出，避免编辑文件。",
      "Checksum mismatch. Export the original archive again without editing it.",
      "校驗值不符。請從原裝置重新匯出，避免編輯檔案。",
      "체크섬이 다릅니다. 원래 기기에서 다시 내보내고 파일을 수정하지 마세요.",
      "チェックサムが一致しません。元の端末から再度書き出し、編集せずに開いてください。",
    );
  if (message.includes("16 MiB"))
    return ui(
      "文件超过 16 MiB。请缩小题单后重试。",
      "The file exceeds 16 MiB. Try a smaller task set.",
      "檔案超過 16 MiB。請縮小題單後再試。",
      "파일이 16 MiB를 초과합니다. 더 작은 문제 세트로 시도하세요.",
      "16 MiB を超えています。問題数を減らしてください。",
    );
  if (message.includes("找不到该归档"))
    return ui(
      "当前设备找不到该归档。请重新导入原文件。",
      "Archive missing on this device. Import the original file again.",
      "目前裝置找不到此封存檔。請重新匯入原檔。",
      "기기에 보관 파일이 없습니다. 원본을 다시 가져오세요.",
      "この端末にアーカイブがありません。元のファイルを読み込み直してください。",
    );
  if (message === "offline")
    return ui(
      "无法连接工作台。请确认本地服务已启动后重试。",
      "Cannot reach the workspace. Start the local service and retry.",
      "無法連線到工作台。請確認本機服務已啟動後再試。",
      "작업 공간에 연결할 수 없습니다. 로컬 서비스를 시작하고 다시 시도하세요.",
      "ワークスペースに接続できません。ローカルサービスを起動して再試行してください。",
    );
  if (message === "auth")
    return ui(
      "没有访问权限，请检查当前工作台的登录状态。",
      "Access denied. Check your sign-in for this workspace.",
      "沒有存取權限。請檢查目前工作台的登入狀態。",
      "접근 권한이 없습니다. 작업 공간 로그인 상태를 확인하세요.",
      "アクセスできません。ログイン状態を確認してください。",
    );
  if (message.includes("原始答卷") || message.includes("旧判定"))
    return ui(
      "缺少匹配的原答。请在原设备上选择对应的判定版本。",
      "Matching answers missing. Select the corresponding decision on the original device.",
      "缺少對應的原答。請在原裝置上選擇相符的判定版本。",
      "원본 답변이 없습니다. 원래 기기에서 해당 판정 버전을 선택하세요.",
      "対応する回答がありません。元の端末で該当する判定を選んでください。",
    );
  return ui(
    "归档处理失败。请检查文件版本和数据目录权限。",
    "Archive could not be processed. Check its version and data folder permissions.",
    "無法處理封存檔。請檢查版本與資料夾權限。",
    "보관 파일 처리에 실패했습니다. 버전과 데이터 폴더 권한을 확인하세요.",
    "アーカイブを処理できません。バージョンとフォルダ権限を確認してください。",
  );
}
