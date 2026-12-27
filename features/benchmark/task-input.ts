import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { MAX_PACK_BYTES } from "./upgrade-planner";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export type TaskFormat = "json" | "single" | "lines" | "csv" | "jsonl";
export type Ui = ReturnType<typeof interfaceText>;

export class TaskInputError extends Error {
  constructor(message: string, readonly line?: number) { super(message); }
}

export function lineError(t: Ui, n: number, message: string): never {
  throw new TaskInputError(t(`第 ${n} 行`, `Line ${n}`, `第 ${n} 行`, `${n}행`, `${n}行目`) + " · " + message, n);
}

export function checkInputSize(bytes: number, t: Ui) {
  if (bytes > MAX_PACK_BYTES)
    throw new TaskInputError(t("本地题包最大为 1 MiB。","Local task packs cannot exceed 1 MiB.","本機題組上限為 1 MiB。","로컬 문제 세트는 1 MiB 이하여야 합니다.","ローカル課題の上限は 1 MiB です。"));
}

export function checkInputRows(count: number, t: Ui) {
  if (count > 256 || count === 0) throw new TaskInputError(
    t("每份题包需 1 至 256 题。","Use 1–256 tasks per pack.","每組需 1 至 256 題。","한 세트에 1~256문제를 넣으세요.","1セットに1〜256問を入れてください。"));
}

export function localFormat(filename: string): TaskFormat {
  switch (filename.split(".").pop()?.toLowerCase()) {
    case "jsonl": case "ndjson": return "jsonl";
    case "csv": return "csv";
    case "tsv": case "txt": return "lines";
    default: return "json";
  }
}

export async function readLocalTaskFile(file: File, locale: AppLocale) {
  const t = interfaceText(locale);
  checkInputSize(file.size, t);
  try {
    const bytes = await file.arrayBuffer();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text, mode: localFormat(file.name) };
  } catch {
    throw new TaskInputError(t("无法读取。请从原文件另存为 UTF-8 后重选。", "Could not read the file. Save it as UTF-8 and select it again.", "無法讀取。請另存為 UTF-8 後重選。", "읽을 수 없습니다. UTF-8로 다시 저장한 뒤 선택하세요.", "読み込めません。UTF-8で保存して選び直してください。"));
  }
}

// Keep contact detection bounded even for a single 1 MiB string without whitespace.
const sensitive = /(?:(?:api[-_ ]?key|authorization|access[_-]?token|refresh[_-]?token|password|secret|cookie|身份证号?|密碼|密鑰|密码|密钥|パスワード|비밀번호)["']?\s*[:=：]|\bBearer\s+\S+|\bsk-[\w-]{12,}|-----BEGIN [ A-Z]*PRIVATE KEY-----|https?:\/\/[^/\s]{1,256}:[^/\s]{1,256}@|(?:^|\D)1[3-9]\d{9}(?!\d)|[\w.+-]@[\w.-]{1,254}\.[a-z]{2,}|(?:^|[^\w])(?:gh[pousr]_|github_pat_)[\w]{14,})/iu;
export function checkTaskPrivacy(text: string, t: Ui, line?: number) {
  if (sensitive.test(text.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/gu, ""))) {
    const hint = t("可能含凭据或个人信息，请替换成虚构内容后再导入。","May contain credentials or personal information. Replace them before importing.","可能含有憑證或個人資料，請替換為虛構內容。","인증 정보나 개인정보가 있을 수 있습니다. 가상 정보로 바꾸세요.","認証情報や個人情報の可能性があります。架空の情報に置き換えてください。");
    if (line !== undefined) lineError(t, line, hint);
    throw new TaskInputError(hint);
  }
  if (text.includes("\0") || text.includes("\uFFFD")) {
    const hint = t("检测到空字符或替代字符。请检查原文和 UTF-8 编码。","Null or replacement character found. Check the source and UTF-8 encoding.","偵測到空字元或替代字元。請檢查原文和 UTF-8 編碼。","널 또는 대체 문자가 있습니다. 원문과 UTF-8 인코딩을 확인하세요.","ヌル文字または置換文字があります。原文と UTF-8 を確認してください。");
    if (line !== undefined) lineError(t, line, hint);
    throw new TaskInputError(hint);
  }
}

export function readTaskJson(text: string, t: Ui, line?: number): unknown {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch {
    const message = t("JSON 无法解析，请检查引号、逗号和括号。","Invalid JSON. Check quotes, commas and brackets.","JSON 無法解析，請檢查引號、逗號和括號。","JSON의 따옴표, 쉼표와 괄호를 확인하세요.","JSON の引用符、カンマ、括弧を確認してください。");
    if (line !== undefined) lineError(t, line, message);
    throw new TaskInputError(message);
  }
  // Duplicates that differ only by an escape overwrite each other in JSON.parse.
  // Check member count and depth before re-encoding an untrusted tree.
  let count = 0;
  function inspect(node: unknown, depth: number) {
    if (depth > 48) throw new TaskInputError(t("JSON 嵌套超过 48 层。","JSON exceeds 48 levels.","JSON 巢狀深度超過 48 層。","JSON 깊이가 48단계를 초과합니다.","JSON の階層が48を超えています。"));
    if (typeof node === "string") checkTaskPrivacy(node, t, line);
    if (node === null || typeof node !== "object") return;
    if (!Array.isArray(node)) count += Object.keys(node).length;
    for (const item of Object.values(node)) inspect(item, depth + 1);
  }
  inspect(value, 0);
  if (countJsonMembers(text, true) !== count) {
    const message = t("JSON 中有重复键，请只保留一个值。","Duplicate JSON key. Keep one value per key.","JSON 鍵重複，請只保留一個值。","JSON 키가 중복됩니다. 하나만 남기세요.","JSON キーが重複しています。1つだけ残してください。");
    if (line !== undefined) lineError(t, line, message);
    throw new TaskInputError(message);
  }
  checkTaskPrivacy(JSON.stringify(value), t, line);
  return value;
}

export type SheetRow = { fields: string[]; line: number };
const headers = [
  ["prompt","题目","題目","문제","課題"], ["scenario","场景","場景","시나리오","場面"],
  ["sourcegroupid","source_group","来源组","來源組","출처 그룹","出典グループ"], ["required","critical","必过","必過","필수","必須"],
];

// CSV requires an explicit header. Plain TSV keeps the original header-free layout.
export function readCsv(text: string, t: Ui): SheetRow[] {
  const rows: SheetRow[] = [];
  let line = 1, start = 1, inQuotes = false, closed = false, field = "", fields: string[] = [];
  let delimiter = "";
  const invalid = t("检查 CSV 引号与列数。","Check CSV quotes and column count.","檢查 CSV 引號與欄數。","CSV 따옴표와 열 수를 확인하세요.","CSV の引用符と列数を確認してください。");
  for (let i = 0; i <= text.length; ++i) {
    const c = text[i];
    if (inQuotes) {
      if (c === undefined) lineError(t, start, invalid);
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; ++i; }
        else { inQuotes = false; closed = true; }
      } else { field += c; if (c === "\n") ++line; }
    } else if (c === '"' && !field && !closed) inQuotes = true;
    else if (c === "\n" || c === undefined || c === (delimiter || ",") || (!delimiter && c === ";")) {
      fields.push(field.trim()); field = ""; closed = false;
      if (fields.length > 4) lineError(t, start, invalid);
      if (c !== "\n" && c !== undefined) { delimiter = c; continue; }
      if (fields.length > 1 || fields[0]) rows.push({ fields, line: start });
      if (rows.length > 257) checkInputRows(rows.length, t);
      start = ++line; fields = [];
    } else if (c === '"' || closed) lineError(t, start, invalid);
    else field += c;
  }
  const header = rows.shift()?.fields ?? [];
  const columns = header.map(h => headers.findIndex(aliases => aliases.includes(h.normalize("NFKC").toLowerCase())));
  if (!columns.includes(0) || columns.includes(-1) || new Set(columns).size !== columns.length) {
    throw new TaskInputError(t("CSV 表头需包含 prompt。可选列", "Include prompt in the CSV header. Optional columns", "CSV 標頭需包含 prompt。可選欄位", "CSV 헤더에 prompt가 필요합니다. 선택 열", "CSV の見出しに prompt が必要です。任意項目") + " · scenario,sourceGroupId,critical");
  }
  return rows.map(row => {
    if (row.fields.length !== columns.length) lineError(t, row.line, invalid);
    const fields = ["","","",""];
    columns.forEach((column, i) => { fields[column] = row.fields[i]; });
    return { fields, line: row.line };
  });
}
