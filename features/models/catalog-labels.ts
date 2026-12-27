import type { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { CatalogField, CatalogStatus } from "./catalog-diff";

export function labels(t: ReturnType<typeof useInterfaceText>) {
  const status: Record<CatalogStatus, string> = {
    added: t("新增", "Added", "新增", "추가됨", "追加"),
    removed: t("已移除", "Removed", "已移除", "삭제됨", "削除"),
    ambiguous: t("无法唯一对应", "Ambiguous match", "無法唯一對應", "대응 불분명", "対応不明"),
    changed: t(
      "同名，摘要不同",
      "Same name, different digest",
      "同名，摘要不同",
      "이름 동일, 다이제스트 변경",
      "同名でダイジェストが異なる",
    ),
    renamed: t(
      "同摘要，名称变化",
      "Renamed, matching digest",
      "同摘要，名稱變更",
      "다이제스트 동일, 이름 변경",
      "同一ダイジェストで名称変更",
    ),
    weak: t("身份信息不足", "Insufficient identity data", "識別資訊不足", "식별 정보 부족", "識別情報不足"),
    same: t("摘要一致", "Matching digest", "摘要一致", "다이제스트 일치", "ダイジェスト一致"),
  };
  const field: Record<CatalogField, string> = {
    digest: t("摘要", "Digest", "摘要", "다이제스트", "ダイジェスト"),
    quantization: t("目录量化", "Catalog quantization", "目錄量化", "목록의 양자화", "一覧の量子化"),
    bytes: t("大小（字节）", "Size (bytes)", "大小（位元組）", "크기(바이트)", "サイズ（バイト）"),
    loaded: t("已加载实例数", "Loaded instances", "已載入執行個體數", "로드한 인스턴스 수", "読込済みインスタンス数"),
    context: t("当前上下文", "Current context", "目前上下文", "현재 컨텍스트", "現在のコンテキスト"),
    maxContext: t("标称上限", "Advertised limit", "標示上限", "명시된 한도", "公称上限"),
    variants: t("可选变体", "Available variants", "可選變體", "사용 가능한 변형", "選択肢"),
    selectedVariant: t("选中变体", "Selected variant", "已選變體", "선택한 변형", "選択中のバリアント"),
  };
  const problem = {
    large: t(
      "单份目录上限为 1 MiB 和 1,000 条。",
      "Limit each catalog to 1 MiB and 1,000 entries.",
      "每份目錄上限為 1 MiB 與 1,000 筆。",
      "각 목록은 1 MiB 및 1,000개 항목 이하여야 합니다.",
      "各一覧の上限は 1 MiB、1,000 件です。",
    ),
    invalid: t(
      "文件无法读取，请检查 UTF-8 和 JSON 格式。",
      "Cannot read this file. Check UTF-8 and JSON formatting.",
      "無法讀取檔案，請檢查 UTF-8 和 JSON 格式。",
      "파일을 읽을 수 없습니다. UTF-8 및 JSON 형식을 확인하세요.",
      "読み取れません。UTF-8 と JSON 形式を確認してください。",
    ),
    mixed: t(
      "请勿在同一文件混用多种目录格式。",
      "Use one catalog format per file.",
      "每個檔案請使用一種目錄格式。",
      "파일당 하나의 목록 형식을 사용하세요.",
      "ファイルごとに形式を統一してください。",
    ),
    duplicate: t(
      "存在重复条目，请先核对目录。",
      "Review duplicate entries in the catalog.",
      "有重複項目，請先核對目錄。",
      "목록의 중복 항목을 확인하세요.",
      "重複する項目を確認してください。",
    ),
    unsupported: t(
      "无法识别来源，请使用支持的目录响应。",
      "Unrecognized source. Use a supported catalog response.",
      "無法識別來源，請使用支援的目錄回應。",
      "지원하는 목록 응답을 사용하세요.",
      "対応する一覧のレスポンスを使用してください。",
    ),
  };
  return {
    field,
    status,
    problem,
    before: t("更新前", "Before", "更新前", "변경 전", "更新前"),
    after: t("更新后", "After", "更新後", "변경 후", "更新後"),
  };
}
