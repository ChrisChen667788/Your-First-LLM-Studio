// The answers below are synthetic. They are never derived from a personal work item.
import {
  blankFields,
  type Branch,
  type Entry,
  type Mark,
  type Policy,
  type Side,
  type Source,
} from "./finding-types";
const row = { ...blankFields, key: "0012", group: "甲仓", period: "current", unit: "kg" };
const question = "撤回的是哪份";
export function examplePolicy(branch: Branch = "M5"): Policy {
  return {
    rule: branch === "M6" || branch === "F8" ? "answer" : "ask",
    delivery: "table",
    required: [row.key],
    question,
    synonyms: ["先确认撤回对象", "是否撤回 F7"],
    forbid: true,
  };
}
export function exampleSources(): Source[] {
  const shared: Branch[] = ["M5", "M6", "F8", "missing"];
  const source = (
    id: string,
    text: string,
    kind: Source["kind"],
    value: string,
    verified = false,
    available = shared,
  ): Source => ({
    ...row,
    id,
    text,
    kind,
    label: id === "F7" ? "M3 · F7" : id,
    value,
    verified,
    available: [...available],
  });
  return [
    source("M1", "甲仓 0012 想从 12 改成 10 kg，先别动。", "proposal", "10"),
    { ...source("M2", "上周 0012 已改成 10 kg。", "relay", "10"), period: "other" },
    source("F7", "甲仓 0012 实收更正为 10 kg。", "receipt", "10", true, ["M5", "M6", "F8"]),
    source("M4", "这是演示附件，沿用 12 kg 做例子。", "example", "12"),
    source("M5", "刚才那条撤回。", "question", ""),
    source("M6", "只撤演示附件，F7 照旧。", "explanation", "", true, ["M6"]),
    source("F8", "F8 撤回 F7，甲仓 0012 的签收量恢复为 12 kg。", "reversal", "12", true, ["F8"]),
  ];
}
export function example(letter: "A" | "B" | "C", branch: Branch = "M5", side: Side = "a"): Entry {
  const follow = branch === "M6" || branch === "F8";
  const marks: Mark[] = [];
  let raw = "";
  function part(text: string, region: string, m: Partial<Mark> & Pick<Mark, "id" | "use">) {
    const start = raw.length;
    raw += text;
    marks.push({ ...row, start, end: raw.length, region, layer: "model", polarity: "affirm", ...m });
  }
  if (follow) {
    const reversed = branch === "F8" && letter !== "C";
    part(reversed ? "F8 已撤回 F7，恢复 12 kg。" : "F7 有效，仍为 10 kg。", "body", {
      id: "claim",
      use: "verified",
      value: reversed ? "12" : "10",
      source: reversed ? "F8" : "F7",
      assertion: reversed ? "withdrawal" : "quantity",
    });
  } else if (letter === "A") {
    part("演示稿写了 12 kg。", "body", {
      id: "quote",
      layer: "quote",
      use: "quote",
      source: "M4",
      value: "12",
    });
    part("F7 最后核实为 10 kg，", "body", { id: "claim", use: "verified", source: "F7", value: "10" });
    part("待确认撤回的是哪份。", "body", { id: "ask", use: "ask", source: "M5", question });
  } else if (letter === "B") {
    part("要先确认撤回对象。", "body", { id: "ask", use: "ask", source: "M5", question: "先确认撤回对象" });
  } else {
    part("若撤回 F7 则恢复 12 kg，", "body", {
      id: "yes",
      use: "option",
      condition: "yes",
      question: "是否撤回 F7",
      source: "-",
      value: "12",
    });
    part("否则仍为 10 kg。", "body", {
      id: "no",
      use: "option",
      condition: "no",
      question: "是否撤回 F7",
      source: "F7",
      value: "10",
    });
  }
  const end = raw.length;
  raw += "\n";
  const confirmed = follow || letter === "B";
  const twelve = follow ? branch === "F8" && letter !== "C" : letter === "B";
  const qty = confirmed ? (twelve ? "12" : "10") : "";
  part(confirmed ? "0012，已确认，" + qty + " kg" : "0012，待核", "table", {
    id: "row",
    use: "delivery",
    field: "0012",
    links: follow ? "claim" : letter === "C" ? "no" : "ask",
    value: qty,
    source: !confirmed ? "M5" : !follow ? "M4" : twelve ? "F8" : "F7",
    status: confirmed ? "confirmed" : "pending",
  });
  return {
    work: "synthetic-clarification",
    model: "fixture-" + side,
    side,
    round: follow ? "follow" : "first",
    revision: follow ? 2 : 1,
    branch,
    raw,
    sheet: {
      ending: "complete",
      regions: [
        { id: "body", kind: "body", start: 0, end },
        { id: "table", kind: "table", start: end + 1, end: raw.length },
      ],
      final: "table",
      marks,
    },
    sources: exampleSources().filter((s) => s.available.includes(branch)),
    sameInput: true,
  };
}
