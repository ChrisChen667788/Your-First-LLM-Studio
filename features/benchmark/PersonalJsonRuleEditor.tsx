"use client";

import { useMemo } from "react";
import { evaluatePersonalJson, normalizePersonalJsonRule } from "@/lib/agent/benchmark-personal-json";
import type { PersonalJsonRule } from "@/lib/agent/types";
import type { RuleInput } from "./personal-editor-draft";

export function inputForRule(rule?: PersonalJsonRule): RuleInput {
  if (!rule) return { mode: "answer", text: "" };
  if (rule.exactKeys && rule.fields.every(field => Object.hasOwn(field, "equals"))) {
    const expected = Object.fromEntries(rule.fields.map(field => [field.key, field.equals]));
    return { mode: "answer", text: JSON.stringify(expected, null, 2) };
  }
  return { mode: "rule", text: JSON.stringify(rule, null, 2) };
}

export function compileRuleInput(input: RuleInput, isEnglish: boolean): PersonalJsonRule | undefined {
  if (!input.text.trim()) return;
  const value = JSON.parse(input.text);
  if (input.mode === "rule") return normalizePersonalJsonRule(value);
  if (!evaluatePersonalJson(input.text, { version: 1, fields: [] }, "reference").passed) {
    throw new Error(isEnglish ? "Use one JSON object with unique field names." : "参考答案须为一个 JSON 对象，每个字段名只出现一次。");
  }
  return normalizePersonalJsonRule({
    version: 1, exactKeys: true,
    fields: Object.entries(value).map(([key, equals]) => ({
      key, type: equals === null ? "null" : Array.isArray(equals) ? "array" : typeof equals, equals,
    })),
  });
}

export function PersonalJsonRuleEditor({ isEnglish, input, onChange, expanded, inputClass, labelClass, actionClass }: {
  isEnglish: boolean; input: RuleInput; onChange: (input: RuleInput) => void; expanded: boolean;
  inputClass: string; labelClass: string; actionClass: string;
}) {
  const reference = input.mode === "answer";
  const { mode, text } = input;
  const { rule, issue } = useMemo(() => {
    try { return { rule: compileRuleInput({ mode, text }, isEnglish), issue: "" }; }
    catch (error) {
      return { rule: undefined, issue: error instanceof SyntaxError
        ? (isEnglish ? "Incomplete or invalid JSON." : "JSON 尚未写完整或格式有误。")
        : (error instanceof Error ? error.message : String(error)) };
    }
  }, [mode, text, isEnglish]);
  return (
    <details className="rounded-lg border border-white/10 p-2.5" open={expanded || undefined}>
      <summary className="cursor-pointer text-xs font-medium text-slate-200">{isEnglish ? "JSON scoring rule (optional)" : "JSON 判分规则（可选）"}</summary>
      <label className={labelClass}>
        {reference ? (isEnglish ? "Expected JSON answer" : "参考答案（JSON 对象）") : (isEnglish ? "Rule JSON · version 1" : "规则 JSON · 版本 1")}
        <textarea data-pack-field="rule" rows={4} spellCheck={false} aria-invalid={Boolean(issue)}
          placeholder={reference ? '{"amount_yuan":980,"currency":null}' : undefined}
          className={inputClass + " font-mono"} value={input.text} onChange={e => onChange({ ...input, text: e.target.value })} />
      </label>
      <p className="mt-1 text-xs text-slate-400">{reference
        ? (isEnglish ? "Provide the expected object to check the exact fields, types and values. Leave blank for manual review." : "填入期望模型返回的对象，即可核对完整字段、类型和值。留空可人工复核。")
        : (isEnglish ? "Use custom rules for amount tolerances or type-only checks." : "自定义规则可设置金额容差，也可只检查字段类型。")}</p>
      {issue && <p className="text-xs text-rose-200">{issue}</p>}
      {reference && rule && <p className="text-xs text-emerald-200">{isEnglish ? "Fields to check" : "将核对字段"} · {rule.fields.map(f => f.key).join("、") || "{}"}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {reference && <button type="button" className={actionClass} disabled={Boolean(issue)} onClick={() =>
          onChange({ mode: "rule", text: rule ? JSON.stringify(rule, null, 2) : "" })}>
          {isEnglish ? "Edit custom rule" : "编辑自定义规则"}
        </button>}
        {!reference && !input.text.trim() && <button type="button" className={actionClass} onClick={() => onChange({ mode: "answer", text: "" })}>
          {isEnglish ? "Use an expected answer" : "使用参考答案"}
        </button>}
        {!input.text.trim() && [["null", { key: "currency", type: "null" }], [isEnglish ? "Amount" : "金额", { key: "amount_yuan", type: "number", amount: { expected: 30000, tolerance: 0 } }]].map(([label, field]) =>
          <button key={String(label)} type="button" className={actionClass}
            onClick={() => onChange({ mode: "rule", text: JSON.stringify({ version: 1, fields: [field] }, null, 2) })}>
            {isEnglish ? "Example · " : "示例 · "}{String(label)}
          </button>)}
      </div>
    </details>
  );
}
