import type { ConversationProblem } from "./conversation-input";
import type { interfaceText } from "@/components/layout/workspace-routes";
import type { Query } from "./conversation-view";
type Copy = [string, string, string, string, string];
export const categories: Record<Query, Copy> = {
  all: ["全部问题", "All questions", "全部問題", "모든 질문", "すべての質問"],
  independent: ["独立提问", "Standalone", "獨立提問", "독립 질문", "単独の質問"],
  dependent: ["可能依赖上文", "May need context", "可能依賴上文", "문맥 필요 가능", "前後関係が必要な可能性"],
  risk: ["隐私提示", "Privacy flags", "隱私提示", "개인정보 주의", "プライバシー注意"],
  duplicate: ["重复问题", "Duplicates", "重複問題", "중복 질문", "重複する質問"],
  selected: ["已选", "Selected", "已選", "선택됨", "選択済み"],
};
const problems: Record<ConversationProblem, Copy> = {
  size: [
    "超出大小限制。请拆分文件或减少选题。",
    "Too large. Split the file or pick fewer questions.",
    "超出大小限制。請拆分檔案或減少選題。",
    "파일을 나누거나 질문 수를 줄이세요.",
    "サイズ超過です。ファイルを分けるか選択数を減らしてください。",
  ],
  encoding: [
    "读取失败，请用 UTF-8。",
    "Read failed. Use UTF-8.",
    "讀取失敗，請用 UTF-8。",
    "읽기 실패. UTF-8을 사용하세요.",
    "読み込めません。UTF-8 を使用してください。",
  ],
  syntax: [
    "检查 JSON 格式或 JSONL 扩展名。",
    "Check JSON syntax or the JSONL extension.",
    "檢查 JSON 格式或 JSONL 副檔名。",
    "JSON 형식이나 JSONL 확장자를 확인하세요.",
    "JSON の形式または JSONL の拡張子を確認してください。",
  ],
  depth: ["嵌套过深。", "Nesting too deep.", "巢狀結構過深。", "중첩이 너무 깊습니다.", "入れ子が深すぎます。"],
  limit: [
    "超出条数限制，请拆分文件。",
    "Too many entries. Split the file.",
    "超出筆數限制，請拆分檔案。",
    "항목 수를 줄이세요.",
    "件数が多すぎます。分割してください。",
  ],
  "duplicate-key": [
    "JSON 有重复键。",
    "Duplicate JSON key.",
    "JSON 有重複鍵。",
    "JSON 키가 중복됩니다.",
    "JSON キーの重複です。",
  ],
  ambiguous: [
    "对话结构有冲突。",
    "Conflicting chat structure.",
    "對話結構有衝突。",
    "대화 구조가 충돌합니다.",
    "会話構造が競合しています。",
  ],
  broken: [
    "对话分支不完整。",
    "Incomplete conversation branch.",
    "對話分支不完整。",
    "대화 분기가 불완전합니다.",
    "会話の分岐が不完全です。",
  ],
  cycle: [
    "对话分支循环。",
    "Circular conversation branch.",
    "對話分支循環。",
    "대화 분기가 순환합니다.",
    "会話の分岐が循環しています。",
  ],
  media: [
    "仅支持纯文字提问。",
    "Only text questions are supported.",
    "僅支援純文字提問。",
    "텍스트 질문만 지원합니다.",
    "テキストの質問のみ対応します。",
  ],
  empty: [
    "没有可用提问。",
    "No usable questions.",
    "沒有可用提問。",
    "사용할 수 있는 질문이 없습니다.",
    "使用できる質問がありません。",
  ],
  long: ["请缩短问题。", "Shorten the question.", "請縮短問題。", "질문을 줄이세요.", "質問を短くしてください。"],
  unsupported: [
    "格式不匹配，请检查导出结构。",
    "Check the chat export format.",
    "格式不符，請檢查匯出結構。",
    "대화 내보내기 형식을 확인하세요.",
    "会話の書き出し形式を確認してください。",
  ],
  privacy: [
    "请先移除敏感信息。",
    "Remove sensitive details first.",
    "請先移除敏感資訊。",
    "민감한 정보를 먼저 삭제하세요.",
    "機密情報を削除してください。",
  ],
  duplicate: [
    "问题重复，请只保留一次或编辑。",
    "Keep one copy or edit the duplicate.",
    "問題重複，請僅保留一次或編輯。",
    "중복 질문을 하나만 남기거나 수정하세요.",
    "重複する質問を編集するか一つだけ残してください。",
  ],
  selection: [
    "请核对选择数量和来源。",
    "Check your selection and sources.",
    "請核對選擇數量與來源。",
    "선택 수와 출처를 확인하세요.",
    "選択数と出典を確認してください。",
  ],
};
export function conversationProblem(problem: ConversationProblem, t: ReturnType<typeof interfaceText>) {
  return t(...problems[problem]);
}
