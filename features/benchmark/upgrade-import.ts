import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { MAX_PACK_BYTES, parseUpgradePack } from "./upgrade-planner";

const privateData =
  /(?:(?:api[-_ ]?key|authorization|access[_-]?token|password|secret|cookie|身份证号?|密码|密钥)["']?\s*[:=：]|\bBearer\s+\S+|\bsk-[\w-]{12,}|-----BEGIN [ A-Z]*PRIVATE KEY-----|https?:\/\/[^/\s]+:[^/\s]+@|(?:^|\D)1[3-9]\d{9}(?!\d)|[\w.+-]+@[\w.-]+\.[a-z]{2,})/iu;
function checkText(text: string, location: string, english: boolean) {
  if (privateData.test(text)) throw new Error(location + (english
    ? " may contain credentials or personal information. Replace them before importing."
    : "可能含凭据或个人信息，请替换成虚构内容后再导入。"));
}

const requiredFlags = new Map([["是", true], ["必过", true], ["否", false], ["yes", true], ["no", false]]);

// No excerpts from failed JSON parsing or sensitive lines are returned to the UI.
export function readPersonalImport(raw: string, mode: "json" | "lines" | "single", english = false, singleSource?: string) {
  if (new TextEncoder().encode(raw).length > MAX_PACK_BYTES) throw new Error(english ? "Local task packs cannot exceed 1 MiB." : "本地题包最大为 1 MiB。");
  if (mode === "single" && singleSource) checkText(singleSource, english ? "Source group" : "来源组", english);
  const text = raw.replace(/^\uFEFF/u, "");
  const lines = text.split(/\r?\n/u);
  lines.forEach((line, i) => checkText(line, english ? "Line " + (i + 1) : "第 " + (i + 1) + " 行", english));
  let value: unknown;
  if (mode === "json") {
    try {
      value = JSON.parse(text);
    } catch {
      throw new Error(english ? "Invalid JSON. Check the quotes, commas and brackets." : "JSON 无法解析，请检查引号、逗号和括号，或改用逐行粘贴。");
    }
    checkText(JSON.stringify(value), english ? "The file" : "文件", english);
  } else {
    const cases = (mode === "single" ? [text] : lines).flatMap((line, i) => {
      if (!line.trim()) return [];
      const [prompt, scene, group, required, ...extra] = (mode === "single" ? [line] : line.split("\t")).map(
        (t) => t.trim(),
      );
      const critical = required ? requiredFlags.get(required.toLowerCase()) : false;
      if (!prompt || extra.length || critical === undefined)
        throw new Error(english ? "Line " + (i + 1) + " needs a prompt. Optional columns are scenario, source group and required (yes/no)." : "第 " + (i + 1) + " 行需要题目，可依次附加场景、来源组和必过标记（是/否或 yes/no）。");
      return [
        {
          caseId: "local-" + (i + 1),
          prompt,
          scenario: scene || "我的日常任务",
          source: "本机粘贴",
          sourceGroupId: group || (mode === "single" && singleSource?.trim()) || UNASSIGNED_LEGACY_SOURCE_GROUP,
          critical,
        },
      ];
    });
    value = { label: "我的任务", cases };
  }
  const pack = parseUpgradePack(value);
  const used = new Map<string, number>();
  pack.cases.forEach((row, i) => {
    const key = JSON.stringify([row.prompt.trim().normalize("NFC"), row.scenario, row.jsonRule ?? row.choiceRule]);
    if (used.has(key))
      throw new Error(english ? "Task " + (i + 1) + " duplicates task " + used.get(key) + "." : "第 " + (i + 1) + " 题与第 " + used.get(key) + " 题重复，请合并后再导入。");
    used.set(key, i + 1);
  });
  return pack;
}

export function pendingFreezeKey(digest: string, storage: Pick<Storage, "getItem" | "setItem">) {
  const key = "upgrade.pending." + digest;
  const existing = storage.getItem(key);
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  storage.setItem(key, id);
  return id;
}
