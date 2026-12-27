import type { ContractRowSide, ContractView } from "./answer-contract";
import type { Change } from "./contract-drift";
import type { WrapperPolicy } from "./contract-json";

type Copy = [string, string, string, string, string];

export const faults = {
  absent: ["没有记录", "No record", "沒有記錄", "기록 없음", "記録なし"],
  unsent: ["未发出", "Not sent", "未送出", "전송 안 됨", "未送信"],
  request: ["请求失败", "Request failed", "請求失敗", "요청 실패", "リクエスト失敗"],
  uncertain: ["发送状态未知", "Dispatch unknown", "傳送狀態未知", "전송 여부 미확인", "送信状況不明"],
  unverified: ["记录未核实", "Unverified record", "記錄未核實", "미확인 기록", "未確認の記録"],
  clipped: ["输入或输出截断", "Input or output cut short", "輸入或輸出截斷", "입출력 잘림", "入出力の切り詰め"],
  preview: ["只有预览", "Preview only", "僅有預覽", "미리보기만 있음", "プレビューのみ"],
  empty: ["无回答正文", "Empty response", "沒有回答內容", "본문 없음", "本文なし"],
  limit: ["超过检查上限", "Inspection limit exceeded", "超過檢查上限", "검사 한도 초과", "検査上限超過"],
  duplicate: ["重复字段", "Duplicate key", "欄位重複", "중복 키", "キー重複"],
  number: ["数值精度风险", "Unsafe number", "數值精度風險", "숫자 정밀도 위험", "数値精度に問題あり"],
  unicode: ["损坏的 Unicode 字符", "Broken Unicode", "損壞的 Unicode 字元", "잘못된 유니코드", "不正な Unicode"],
  reserved: ["对象合并保留键", "Reserved merge key", "合併物件的保留鍵", "개체 병합 예약 키", "結合時の予約キー"],
  syntax: ["JSON 语法错误", "Invalid JSON", "JSON 語法錯誤", "JSON 구문 오류", "JSON 構文エラー"],
  fence: ["代码围栏", "Code fence", "程式碼圍欄", "코드 블록", "コードフェンス"],
  encoded: ["对象被转成字符串", "Stringified object", "物件轉成字串", "문자열로 변환된 개체", "文字列化されたオブジェクト"],
  singleton: ["单元素数组", "Single-item array", "單元素陣列", "항목이 하나인 배열", "要素が1つの配列"],
  prefix: ["对象前有多余内容", "Leading text", "物件前有額外內容", "앞에 추가 텍스트", "先頭に余分な文字"],
  suffix: ["对象后有多余内容", "Trailing text", "物件後有額外內容", "뒤에 추가 텍스트", "末尾に余分な文字"],
  multiple: ["多个片段", "Multiple fragments", "多個片段", "여러 조각", "複数の断片"],
  root: ["顶层必须是对象", "Expected a root object", "頂層必須是物件", "최상위 개체 필요", "最上位にオブジェクトが必要"],
  keyword: ["不支持的约束", "Unsupported keyword", "不支援的限制", "지원하지 않는 제약 조건", "未対応の制約"],
  invalid: ["约束无效或冲突", "Invalid or conflicting constraints", "限制無效或衝突", "제약 조건 오류 또는 충돌", "制約が無効または競合"],
  missing: ["缺少必填字段", "Missing required key", "缺少必填欄位", "필수 키 누락", "必須キーなし"],
  extra: ["不允许额外字段", "Unexpected key", "不允許額外欄位", "허용되지 않은 키", "不要なキー"],
  type: ["字段类型不符", "Wrong field type", "欄位類型不符", "필드 형식 불일치", "フィールドの型が不一致"],
  range: ["数值超出范围", "Number out of range", "數值超出範圍", "숫자 범위 초과", "数値が範囲外"],
  enum: ["值不在选项内", "Value outside enum", "值不在選項內", "목록 외 값", "選択肢にない値"],
  length: ["文本长度不符", "Invalid text length", "文字長度不符", "텍스트 길이 오류", "文字列長が範囲外"],
  date: ["日期无效", "Invalid date", "日期無效", "잘못된 날짜", "無効な日付"],
  size: ["数组长度不符", "Array size out of range", "陣列長度不符", "배열 길이 오류", "配列長が範囲外"],
  unique: ["数组含重复项", "Duplicate array item", "陣列含重複項目", "중복 배열 항목", "配列に重複あり"],
} satisfies Record<NonNullable<ContractRowSide["reason"]>, Copy>;

export const changes = {
  added: ["新增字段", "New key", "新增欄位", "추가된 키", "追加キー"],
  removed: ["缺少字段", "Dropped key", "缺少欄位", "사라진 키", "削除キー"],
  numericText: ["数字与文本互换", "Number ↔ text", "數字與文字互換", "숫자 ↔ 텍스트", "数値 ↔ 文字列"],
  nullable: ["空值变化", "Null changed", "空值變化", "널 값 변화", "null の変化"],
  changed: ["类型变化", "Type changed", "類型變化", "형식 변화", "型の変更"],
  resized: ["数组长度变化", "Array resized", "陣列長度變化", "배열 길이 변화", "配列長の変更"],
} satisfies Record<Change["kind"], Copy>;

export const wrappers = {
  strict: ["只收原始对象", "Raw objects only", "僅收原始物件", "원본 개체만", "元のオブジェクトのみ"],
  fence: ["允许一层代码围栏", "Allow one code fence", "允許一層程式碼圍欄", "코드 블록 한 겹 허용", "コードフェンスを1回除去"],
  encoded: ["允许一次字符串解码", "Allow one string decode", "允許一次字串解碼", "문자열 디코딩 한 번 허용", "文字列を1回デコード"],
  singleton: ["允许单元素数组", "Allow single-item arrays", "允許單元素陣列", "단일 항목 배열 허용", "要素が1つの配列を許可"],
} satisfies Record<WrapperPolicy, Copy>;

export const outcomes = {
  all: ["全部题次", "All task rounds", "所有題次", "모든 문제 회차", "全回答回"],
  gain: ["仅候选可接收", "Candidate only", "僅候選可接收", "후보만 수용", "候補のみ受理"],
  loss: ["仅当前可接收", "Baseline only", "僅目前可接收", "현재만 수용", "現行のみ受理"],
  critical: ["必过题退步", "Critical losses", "必過題退步", "필수 문제 퇴보", "必須課題で後退"],
  both: ["两边均可接收", "Both accepted", "兩邊皆可接收", "양쪽 수용", "両方受理"],
  neither: ["两边均被拒收", "Both rejected", "兩邊皆被拒收", "양쪽 거부", "両方拒否"],
  unknown: ["无法配对", "Not comparable", "無法配對", "비교 불가", "比較不可"],
  recovered: ["拆包装后可接收", "Accepted after unwrapping", "移除包裝後可接收", "포장 제거 후 수용", "変換後に受理"],
  unchecked: ["可接收，原判待核实", "Accepted, grade unverified", "可接收，原判待核實", "수용, 채점 미확인", "受理、採点未確認"],
  wrong: ["可接收，原判失败", "Accepted, original grade failed", "可接收，原判失敗", "수용, 원래 채점 실패", "受理、元の採点は不合格"],
  drift: ["字段结构变化", "Shape changed", "欄位結構變化", "구조 변화", "構造の変化"],
  variable: ["跨轮波动", "Varies across rounds", "跨輪波動", "회차별 변동", "回ごとに変動"],
} satisfies Record<ContractView, Copy>;
