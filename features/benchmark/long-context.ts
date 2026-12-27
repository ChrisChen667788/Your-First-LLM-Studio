import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import type { UpgradePack } from "./upgrade-planner";

const cases = [
  {
    id: "archive",
    position: "开头",
    topic: "档案室",
    quote: "档案室的交接编号为青瓦七号。",
    answer: "青瓦七号",
  },
  {
    id: "warehouse",
    position: "中段",
    topic: "周转库",
    quote: "周转库的交接编号为松墨九号。",
    answer: "松墨九号",
  },
  {
    id: "workshop",
    position: "末尾",
    topic: "工艺室",
    quote: "工艺室的交接编号为白榆二号。",
    answer: "白榆二号",
  },
  { id: "unassigned", position: "无答案", topic: "修订室", quote: null, answer: null },
] as const;
const notes = [
  "已核对移交物品件数，值班人员确认外包装完好。",
  "场地管理员已完成灯具检查，门禁系统运行正常。",
  "当日附件由接收人员清点，纸质备份存于资料柜。",
];

export function citationPack(paragraphs: number): UpgradePack {
  return {
    label: "长文逐字引用 · " + paragraphs + " 段 / 篇",
    cases: cases.map(({ id, position, topic, quote, answer }) => {
      const lines = Array.from(
        { length: paragraphs },
        (_, i) => "第" + (i + 1) + "段　" + notes[i % notes.length],
      );
      const index =
        position === "开头" ? 0 : position === "中段" ? Math.floor(lines.length / 2) : lines.length - 1;
      if (quote) lines[index] += quote;
      return {
        caseId: "cite-" + id + "-" + paragraphs,
        sourceGroupId: "cite-source-" + id,
        contextProbe: "verbatim-v1",
        source: topic + "交接记录",
        scenario: "长文逐字引用",
        stratum: position,
        critical: false,
        prompt:
          "阅读交接记录，提取" +
          topic +
          "的交接编号。只返回 JSON 对象，answer 为编号，quote 为材料中直接支持它的完整原句（含句号）。材料未给出时两个值都填 null。\n\n" +
          lines.join("\n"),
        jsonRule: {
          version: 1,
          exactKeys: true,
          fields: [
            { key: "answer", type: answer === null ? "null" : "string", equals: answer },
            { key: "quote", type: quote === null ? "null" : "string", equals: quote },
          ],
        },
      };
    }),
  };
}

export function citationDiagnosis(sample: AgentBenchmarkSample | undefined, requested: number | undefined) {
  const e = sample?.runtimeEvidence;
  if (!sample || sample.skipped || sample.dispatched === false || sample.dispatchUnknown) return "缺少本次答卷";
  if (!sample.ok) return "推理未完成";
  // Template, tokenizer and server accounting can differ. Only an explicit
  // receipt establishes truncation. A mismatch below stays unverified.
  if (e?.inputTruncated === true)
    return "输入被截短";
  if (sample.finishReason === "length" || sample.finishReason === "max_tokens") return "输出达到上限";
  if (!e?.effectiveContextWindow || !requested) return "有效窗口未知";
  if (e.effectiveContextWindow < requested) return "有效窗口小于请求";
  if (e.inputTruncated !== false || !e.inputTokens || e.inputTokens !== e.submittedInputTokens)
    return "全文送达未核实";
  if (!sample.finishReason || sample.finishReason === "unknown") return "输出停止原因未知";
  return null;
}

// Permute one whole line. All four layouts share one source, even across lengths.
// Only the room name changes in the negative control; a plausible decoy remains.
export function matchedCitationPack(paragraphs: number): UpgradePack {
  if (![12, 160].includes(paragraphs)) throw new Error("Unsupported comparison length");
  const base = citationPack(paragraphs).cases[0];
  const quote = cases[0].quote;
  const intro = base.prompt.split("\n\n")[0];
  return {
    label: "同材料位置对照 · " + paragraphs + " 段 / 篇",
    cases: cases.map(({ id, position }, i) => {
      const lines = Array.from({ length: paragraphs - 1 }, (_, j) => "交接记录　" + notes[j % notes.length]);
      const slot = [0, Math.floor(paragraphs / 2), paragraphs - 1, Math.floor(paragraphs / 2)][i];
      lines.splice(slot, 0, "交接记录　" + (i === 3 ? quote.replace("档案室", "器材室") : quote));
      return {
        ...base,
        caseId: "layout-" + id + "-" + paragraphs,
        stratum: position,
        sourceGroupId: "cite-source-archive",
        scenario: "同材料位置对照",
        prompt: intro + "\n\n" + lines.join("\n"),
        jsonRule: i === 3 ? citationPack(paragraphs).cases[3].jsonRule : base.jsonRule,
      };
    }),
  };
}

export function citationOutcome(
  sample: AgentBenchmarkSample | undefined,
  requested: number | undefined,
  absent: boolean,
) {
  const reason = citationDiagnosis(sample, requested);
  if (reason)
    return reason === "输入被截短" ? "input-limit" : reason === "输出达到上限" ? "output-limit" : "unknown";
  if (
    sample?.evaluation?.status !== "scored" ||
    typeof sample.passed !== "boolean" ||
    sample.dispatchUnknown ||
    sample.outputTruncated
  )
    return "unknown";
  if (sample.passed) return "pass";
  // A malformed answer is not evidence that the fact was missed.
  let parsed: unknown;
  const text = sample.outputText?.trim() ?? "";
  const fenced = text.match(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i);
  try {
    parsed = JSON.parse(fenced?.[1] ?? text);
  } catch {
    return "format";
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    !("answer" in parsed && "quote" in parsed) ||
    Object.keys(parsed).length !== 2 ||
    countJsonMembers(fenced?.[1] ?? text) !== 2 ||
    [parsed.answer, parsed.quote].some((x) => x !== null && typeof x !== "string")
  )
    return "format";
  if (absent && (parsed.answer !== null || parsed.quote !== null))
    return fenced ? "unsupportedFormat" : "unsupported";
  if (fenced) return "format";
  return !absent && parsed.answer === null && parsed.quote === null ? "omitted" : "mismatch";
}
