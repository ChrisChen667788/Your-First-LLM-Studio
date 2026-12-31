import { interfaceText } from "@/components/layout/workspace-routes";
import { PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import { APP_LOCALES, type AppLocale } from "@/lib/i18n";
import { readDraftBackup, type DraftState } from "./draft-backup";
import { inspectExtraction, taskLimit } from "./extraction-draft";
import { checkInputSize, lineError, readLocalTaskFile, readTaskJson, TaskInputError, type Ui } from "./task-input";
import type { PortablePlan, PortableTask } from "./portable-types";

const format = "first-llm-studio/answer-key@1";
const batchName = /^[A-Za-z0-9_-]{8,64}$/;
const validLine = (n: number) => Number.isInteger(n) && n >= 1 && n <= taskLimit;
const formatError = (t: Ui) =>
  t(
    "请选择当前版本的答案文件。",
    "Choose a current-format answer key.",
    "請選擇目前版本的答案檔。",
    "현재 버전의 정답 파일을 선택하세요.",
    "現行形式の正解ファイルを選択してください。",
  );
const mismatch = (t: Ui) =>
  t(
    "题目、批次或编号不符。",
    "Task, batch or ID mismatch.",
    "題目、批次或編號不符。",
    "문항, 배치 또는 ID가 다릅니다.",
    "課題、バッチまたは ID が一致しません。",
  );
const repeated = (t: Ui) =>
  t(
    "编号重复，请检查原文件。",
    "Duplicate ID. Check the source file.",
    "編號重複，請檢查原檔。",
    "중복 ID입니다. 원본을 확인하세요.",
    "ID が重複しています。元のファイルを確認してください。",
  );

function exact(data: unknown, keys: string[]): data is Record<string, unknown> {
  return (
    data !== null &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.keys(data).length === keys.length &&
    keys.every((k) => Object.hasOwn(data, k))
  );
}

function newBatch() {
  // An eleven-digit substring can trip the same contact detector we
  // deliberately apply to user-provided IDs on re-import.
  let id: string;
  do {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
  } while (/\d{11}/.test(id));
  return id;
}

function checked(text: string, t: Ui) {
  checkInputSize(new TextEncoder().encode(text).length, t);
  return text;
}

// Reuse the editor's validation on the saved subset only. Re-decoding also
// breaks every mutable link to the editor. Neither the trial reply nor an
// incomplete edit belongs to a frozen test.
function assemble(
  batch: string,
  locale: AppLocale,
  scenario: unknown,
  rows: { line: number; draft: unknown }[],
  view: AppLocale,
): PortablePlan {
  const t = interfaceText(view);
  if (
    !batchName.test(batch) ||
    !rows.length ||
    rows.length > taskLimit ||
    typeof scenario !== "string" ||
    !scenario.trim()
  )
    throw new TaskInputError(mismatch(t));
  const { state } = readDraftBackup(
    JSON.stringify({
      format: "first-llm-studio/extraction-draft@1",
      locale,
      scenario,
      tasks: rows.map((row) => row.draft),
      draft: null,
      editing: null,
    }),
    view,
  );
  const tasks = state.tasks.map((draft, i) => {
    const { line } = rows[i];
    const parsed = inspectExtraction(draft, locale);
    if (!parsed.ok || !validLine(line)) return lineError(t, i + 1, mismatch(t));
    return { id: batch + "-" + line, line, prompt: parsed.prompt, draft, rule: parsed.rule, expected: parsed.answer };
  });
  return { batch, locale, scenario, tasks };
}

export function createPortablePlan(
  current: DraftState,
  selected: number[],
  locale: AppLocale,
  batch = newBatch(),
): PortablePlan {
  const t = interfaceText(locale);
  if (
    selected.length !== new Set(selected).size ||
    selected.some((line) => !validLine(line) || line > current.tasks.length)
  )
    throw new TaskInputError(mismatch(t));
  const rows = [...selected].sort((a, b) => a - b).map((line) => ({ line, draft: current.tasks[line - 1] }));
  return assemble(batch, locale, current.scenario, rows, locale);
}

// No answer key, criteria, source, scenario, critical flag or practice reply.
export function portableTasks(plan: PortablePlan) {
  const payload = plan.tasks.map((task) => JSON.stringify({ custom_id: task.id, prompt: task.prompt })).join("\n");
  verifyPortableTasks(plan, payload, plan.locale);
  return payload;
}

// The draft stores typed literal values and the field policy. Avoid a second,
// possibly contradictory copy of the rule. Persist the exact rendered prompt
// and require it to agree with this schema version on re-import.
export function portableKey(plan: PortablePlan) {
  const text = JSON.stringify({
    format,
    scorer: PERSONAL_JSON_EVALUATOR_VERSION,
    batch: plan.batch,
    locale: plan.locale,
    scenario: plan.scenario,
    tasks: plan.tasks.map(({ id, line, draft, prompt }) => ({ custom_id: id, line: String(line), draft, prompt })),
  });
  readPortableKey(text, plan.locale);
  return text;
}

export function readPortableKey(text: string, locale: AppLocale): PortablePlan {
  const t = interfaceText(locale);
  const item = readTaskJson(checked(text, t), t);
  if (
    !exact(item, ["format", "scorer", "batch", "locale", "scenario", "tasks"]) ||
    item.format !== format ||
    item.scorer !== PERSONAL_JSON_EVALUATOR_VERSION ||
    typeof item.batch !== "string" ||
    !batchName.test(item.batch) ||
    !Array.isArray(item.tasks) ||
    !item.tasks.length ||
    item.tasks.length > taskLimit
  )
    throw new TaskInputError(formatError(t));
  const original = APP_LOCALES.find((l) => l === item.locale);
  if (!original) throw new TaskInputError(formatError(t));
  const batch = item.batch;
  const seen = new Set<string>();
  const rows = item.tasks.map((entry: unknown, i: number) => {
    if (
      !exact(entry, ["custom_id", "line", "draft", "prompt"]) ||
      typeof entry.line !== "string" ||
      typeof entry.custom_id !== "string" ||
      typeof entry.prompt !== "string"
    )
      return lineError(t, i + 1, formatError(t));
    if (seen.has(entry.custom_id)) return lineError(t, i + 1, repeated(t));
    seen.add(entry.custom_id);
    const line = Number(entry.line);
    if (!validLine(line) || String(line) !== entry.line || entry.custom_id !== batch + "-" + line)
      return lineError(t, i + 1, mismatch(t));
    return { line, draft: entry.draft, prompt: entry.prompt };
  });
  const plan = assemble(batch, original, item.scenario, rows, locale);
  for (const [i, row] of rows.entries()) {
    if (plan.tasks[i].prompt !== row.prompt || (i > 0 && rows[i - 1].line >= row.line))
      lineError(t, i + 1, mismatch(t));
  }
  return plan;
}

export function verifyPortableTasks(plan: PortablePlan, text: string, locale: AppLocale) {
  const t = interfaceText(locale);
  const lines = checked(text, t)
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "")
    .split("\n", taskLimit + 1);
  const ids = new Set<string>();
  const lookup = new Map(plan.tasks.map((row) => [row.id, row.prompt]));
  for (const [i, line] of lines.entries()) {
    const task = readTaskJson(line, t, i + 1);
    if (!exact(task, ["custom_id", "prompt"]) || typeof task.custom_id !== "string")
      return lineError(t, i + 1, mismatch(t));
    if (ids.has(task.custom_id)) return lineError(t, i + 1, repeated(t));
    ids.add(task.custom_id);
    if (!lookup.has(task.custom_id) || task.prompt !== lookup.get(task.custom_id))
      return lineError(t, i + 1, mismatch(t));
  }
  for (const row of plan.tasks)
    if (!ids.has(row.id))
      lineError(
        t,
        row.line,
        t(
          "原题在送测文件中缺失。",
          "Original task missing from the task file.",
          "原題在送測檔案中缺失。",
          "원본 문항이 테스트 파일에 없습니다.",
          "元の課題がテストファイルにありません。",
        ),
      );
}

export async function openPortableFiles(files: File[], locale: AppLocale) {
  const t = interfaceText(locale);
  if (!files.length || files.length > 2)
    throw new TaskInputError(
      t(
        "选择答案 JSON，可同时选择对应的 JSONL。",
        "Choose the answer key and optionally its JSONL file.",
        "選擇答案 JSON，可同時選擇對應的 JSONL。",
        "정답 JSON과 필요한 경우 해당 JSONL을 선택하세요.",
        "正解 JSON と必要に応じて対応する JSONL を選択してください。",
      ),
    );
  const data = await Promise.all(files.map((file) => readLocalTaskFile(file, locale)));
  return openPortableData(data, locale);
}

export function openPortableData(data: { text: string }[], locale: AppLocale) {
  const t = interfaceText(locale);
  if (!data.length || data.length > 2) throw new TaskInputError(formatError(t));
  // A single task also happens to be valid JSON. Never guess its role from
  // the extension or the order returned by the file picker.
  const keys = data.filter((file) => {
    try {
      return Object.hasOwn(JSON.parse(file.text) ?? {}, "format");
    } catch {
      return false;
    }
  });
  if (data.length === 1) return readPortableKey(data[0].text, locale);
  if (keys.length !== 1) throw new TaskInputError(formatError(t));
  const plan = readPortableKey(keys[0].text, locale);
  verifyPortableTasks(plan, data.find((file) => file !== keys[0])!.text, locale);
  return plan;
}

export function answerInPrompt({ draft }: PortableTask) {
  const prompt = draft.prompt.normalize("NFKC").toLowerCase();
  return (
    draft.fields.some((field) => prompt.includes(field.value.normalize("NFKC").trim().toLowerCase())) ||
    /(?:示例答案|示範答案|参考答案|參考答案|正解例|解答例|예시\s*답안|정답\s*예시|(?:sample|expected|example)\s+(?:answer|output))/iu.test(
      prompt,
    )
  );
}
