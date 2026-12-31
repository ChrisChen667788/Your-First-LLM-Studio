import type { Ui } from "./task-input";

export function timingText(t: Ui) {
  return {
    phases: {
      load: t("加载", "Load", "載入", "불러오기", "読込"),
      queue: t("排队", "Queue", "排隊", "대기열", "待機"),
      generate: t("生成", "Generate", "產生", "생성", "生成"),
      save: t("落盘", "Write", "寫入", "저장", "書込"),
    },
    full: t("全量运行", "Full run", "完整執行", "전체 실행", "全件実行"),
    selected: t("选中范围", "Selection", "選取範圍", "선택 범위", "選択範囲"),
    issue: {
      shape: t(
        "字段不符，请参照模板。",
        "Check the fields against the template.",
        "欄位不符，請參照範本。",
        "템플릿에 맞게 필드를 확인하세요.",
        "テンプレートに沿って項目を確認してください。",
      ),
      batch: t(
        "批次或规则不符，请重选原文件。",
        "Batch or rules differ. Select the original files.",
        "批次或規則不符，請重選原檔。",
        "배치 또는 기준이 다릅니다. 원본을 선택하세요.",
        "バッチかルールが異なります。元のファイルを選んでください。",
      ),
      bounds: t(
        "时间区间无效，请核对起止顺序和单位。",
        "Invalid interval. Check ordering and units.",
        "時間區間無效，請核對起訖順序及單位。",
        "구간이 잘못되었습니다. 순서와 단위를 확인하세요.",
        "区間が無効です。時刻の順序と単位を確認してください。",
      ),
      clock: t(
        "每批只能用一台主机的一套单调时钟。",
        "Use one host and one monotonic clock per run.",
        "每批限用一台主機的同一單調時鐘。",
        "한 실행에는 한 호스트의 동일한 단조 시계를 사용하세요.",
        "実行ごとに同じホストの同一単調時計を使用してください。",
      ),
      range: t(
        "题号或侧别超出当前范围，请核对选择。",
        "Check task numbers and sides against your selection.",
        "題號或側別超出目前範圍，請核對選擇。",
        "선택 범위와 문항 번호, A/B를 확인하세요.",
        "選択範囲と課題番号、A/B を確認してください。",
      ),
      duplicate: t(
        "材料或记录重复，保留一份后重选。",
        "Duplicate file or record. Keep one copy and retry.",
        "材料或紀錄重複，保留一份後重選。",
        "파일 또는 기록이 중복됩니다. 하나만 남기세요.",
        "重複したファイルか記録を一つに絞ってください。",
      ),
      read: t(
        "文件无法读取，需为 UTF-8 且不超过 1 MiB。",
        "Use a readable UTF-8 file up to 1 MiB.",
        "無法讀取，請選擇不超過 1 MiB 的 UTF-8 檔。",
        "1 MiB 이하의 UTF-8 파일을 선택하세요.",
        "1 MiB 以下の UTF-8 ファイルを選んでください。",
      ),
      unknown: t(
        "未识别此格式，请手动核对。",
        "Unknown format. Inspect manually.",
        "無法識別格式，請手動核對。",
        "인식할 수 없는 형식입니다. 직접 확인하세요.",
        "形式を判別できません。手動で確認してください。",
      ),
    },
    file: {
      key: t("冻结答案与规则", "Frozen key and rules", "凍結答案與規則", "고정된 정답과 기준", "固定した正解とルール"),
      scope: t("复测范围清单", "Retest scope", "複測範圍清單", "재검사 범위", "再テスト範囲"),
      environment: t("环境说明", "Environment", "環境說明", "환경 정보", "環境情報"),
      timing: t("计时记录", "Timings", "計時紀錄", "시간 기록", "計測記録"),
      prompts: t("送测题单", "Task file", "送測題組", "문항 파일", "課題ファイル"),
      other: t("其他文件", "Other file", "其他檔案", "기타 파일", "その他のファイル"),
    },
    risk: {
      identity: t("模型标识", "Model IDs", "模型識別碼", "모델 ID", "モデル ID"),
      prompts: t("题面或前文", "Prompts or history", "題面或前文", "프롬프트 또는 대화", "プロンプトや履歴"),
      path: t("本机路径", "Local paths", "本機路徑", "로컬 경로", "ローカルパス"),
      private: t(
        "疑似凭据或个人信息",
        "Possible secrets or personal data",
        "疑似憑證或個人資料",
        "인증 정보 또는 개인정보 가능성",
        "認証情報や個人情報の可能性",
      ),
      answers: t("答案或判据", "Answers or rules", "答案或判準", "정답 또는 기준", "回答やルール"),
      device: t("设备信息", "Device details", "裝置資訊", "기기 정보", "端末情報"),
      run: t("批次或运行标识", "Batch or run IDs", "批次或執行識別碼", "배치 또는 실행 ID", "バッチや実行 ID"),
    },
  };
}
