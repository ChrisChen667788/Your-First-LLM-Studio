import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { parseUpgradePack } from "./upgrade-planner";
import { isStarterPrompt } from "./starter-packs";
import {
  type TaskFormat, type Ui, TaskInputError, checkInputRows, checkInputSize, checkTaskPrivacy,
  lineError, readCsv, readTaskJson,
} from "./task-input";

const requiredFlags = new Map<string, boolean>([
  ["是", true], ["必过", true], ["必過", true], ["否", false],
  ["yes", true], ["no", false], ["true", true], ["false", false],
  ["はい", true], ["いいえ", false], ["예", true], ["아니요", false],
]);

function spreadsheetTask(fields: string[], line: number, t: Ui) {
  const [prompt, scenario, group, required, ...extra] = fields.map(f => f.trim());
  const critical = required ? requiredFlags.get(required.normalize("NFKC").toLowerCase()) : false;
  if (!prompt || extra.length || critical === undefined) lineError(t, line,
    t("请填写题目，可附加场景、来源组和必过标记（是/否）。","Provide a prompt. Optional columns are scenario, source group and required (yes/no).","請填寫題目，可附加場景、來源組和必過標記（是/否）。","문제를 넣고 필요하면 시나리오, 출처 그룹, 필수 여부(예/아니요)를 추가하세요.","課題を記入してください。場面、出典グループ、必須（はい/いいえ）は任意です。"));
  return {
    caseId: "local-" + line, prompt, scenario: scenario || "我的日常任务", source: "本机粘贴",
    sourceGroupId: group || UNASSIGNED_LEGACY_SOURCE_GROUP, critical,
  };
}

function jsonLines(lines: string[], t: Ui) {
  const cases: unknown[] = [];
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    checkInputRows(cases.length + 1, t);
    const value = readTaskJson(line, t, i + 1);
    if (!value || typeof value !== "object" || Array.isArray(value) || !("prompt" in value) ||
        typeof value.prompt !== "string" || !value.prompt.trim() || "cases" in value || "personalCases" in value) {
      lineError(t, i + 1, t("每行写一题，必须有 prompt。","Use one task object with a prompt per line.","每行寫一題，必須有 prompt。","한 행에 prompt가 있는 문제 하나를 넣으세요.","1行に prompt のある課題を1つ記入してください。"));
    }
    const known = ["prompt","caseId","sourceGroupId","scenario","source","critical","stratum","language","jsonRule","choiceRule","contextProbe","localOnly","concern","previousRun"];
    if (Object.keys(value).some(k => !known.includes(k))) lineError(t, i + 1,
      t("有无法识别的字段，请按题包格式核对。","Unknown field. Check the task schema.","有無法識別的欄位，請核對題組格式。","알 수 없는 필드입니다. 문제 형식을 확인하세요.","不明な項目があります。課題の形式を確認してください。"));
    cases.push({ caseId:"local-" + (i + 1), scenario:"我的日常任务", source:"本机粘贴", sourceGroupId:UNASSIGNED_LEGACY_SOURCE_GROUP, ...value });
  });
  return cases;
}

// Errors intentionally omit filenames, failed JSON fragments and original user content.
export function readPersonalImport(raw: string, mode: TaskFormat, language: boolean | AppLocale = false, singleSource?: string) {
  const t = interfaceText(typeof language === "boolean" ? language ? "en" : "zh-CN" : language);
  checkInputSize(new TextEncoder().encode(raw).length, t);
  if (mode === "single" && singleSource) checkTaskPrivacy(singleSource, t);
  const text = raw.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  const lines = text.split("\n");
  lines.forEach((line, i) => { if (line) checkTaskPrivacy(line, t, i + 1); });
  let value: unknown;
  if (mode === "json") {
    value = readTaskJson(text, t);
    if (value && typeof value === "object" && "personalCases" in value && "cases" in value)
      throw new TaskInputError(t("请只保留一组任务。","Keep a single task array.","請只保留一組任務。","한 문제 목록만 남겨 주세요.","課題配列を1つだけ残してください。") + " · cases / personalCases");
  } else {
    const cases: unknown[] = [];
    if (mode === "csv") {
      for (const row of readCsv(text, t)) cases.push(spreadsheetTask(row.fields, row.line, t));
    } else if (mode === "jsonl") cases.push(...jsonLines(lines, t));
    else if (mode === "single") cases.push(spreadsheetTask([text,"",singleSource ?? ""], 1, t));
    else lines.forEach((line, i) => {
      if (!line.trim()) return;
      checkInputRows(cases.length + 1, t);
      cases.push(spreadsheetTask(line.split("\t", 5), i + 1, t));
    });
    checkInputRows(cases.length, t);
    value = { label: "我的任务", cases };
  }
  let pack;
  try { pack = parseUpgradePack(value); }
  catch {
    throw new TaskInputError(t("题包格式有误。核对名称、1–256 题、编号、来源和判分规则。","Check the pack name, 1–256 tasks, unique IDs, sources and scoring rules.","題組格式有誤。核對名稱、1–256 題、編號、來源和判分規則。","이름, 문제 수(1~256), 고유 번호, 출처 및 채점 기준을 확인하세요.","名前、1〜256問の課題、固有ID、出典、採点ルールを確認してください。"));
  }
  const used = new Map<string, number>();
  pack.cases.forEach((row, i) => {
    const key = JSON.stringify([row.prompt.trim().normalize("NFC"), row.scenario.normalize("NFC"), row.jsonRule ?? row.choiceRule]);
    const other = used.get(key);
    if (other !== undefined) throw new TaskInputError(t(
      `第 ${i + 1} 题与第 ${other} 题重复，请合并后再导入。`, `Task ${i + 1} duplicates task ${other}.`,
      `第 ${i + 1} 題與第 ${other} 題重複，請合併後再匯入。`, `${i + 1}번 문제가 ${other}번과 같습니다.`, `${i + 1}問目は${other}問目と重複しています。`));
    used.set(key, i + 1);
    if (!row.previousRun && isStarterPrompt(row.prompt)) row.previousRun = { holdout: false };
  });
  return pack;
}
// Bind retries to the manifest for the lifetime of this form. Tab storage
// is optional and only extends recovery across a refresh.
export function pendingFreezeKey(
  digest: string,
  storage?: Pick<Storage, "getItem" | "setItem">,
  pending?: Map<string, string>,
) {
  const previous = pending?.get(digest);
  if (previous) return previous;
  const key = "upgrade.pending." + digest;
  let existing: string | null = null;
  let tab: typeof storage;
  try {
    tab = storage ?? window.sessionStorage;
    existing = tab.getItem(key);
  } catch {
    // If the read was denied, do not overwrite a potentially pending key.
    tab = undefined;
  }
  const recovered = existing && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(existing) ? existing : null;
  const id = recovered ?? crypto.randomUUID();
  pending?.set(digest, id);
  if (!recovered && tab) {
    try { tab.setItem(key, id); }
    catch { /* Quota or privacy mode. Keep the in-memory ID for a manual retry. */ }
  }
  return id;
}
