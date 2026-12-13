"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentBenchmarkPromptSet, BenchmarkPersonalCase } from "@/lib/agent/types";
import { getPersonalCases, UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { compileRuleInput, inputForRule, PersonalJsonRuleEditor } from "./PersonalJsonRuleEditor";
import { clearPackDraft, lastPackDraft, readPackDraft, writePackDraft, type EditorSnapshot, type PackDraft, type RuleInput } from "./personal-editor-draft";
import { BENCHMARK_PROMPT_SETS_API_PATH } from "./contracts";

const inputClass = "mt-1 w-full rounded-lg border border-white/15 bg-slate-950/80 px-2.5 py-2 text-sm text-white focus:border-amber-300/60";
const labelClass = "block text-xs font-medium text-slate-300";
const actionClass = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-40";

function newId() {
  // getRandomValues also works on self-hosted HTTP origins.
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) => word.toString(16).padStart(8, "0")).join("");
}

function emptyQuestion(isEnglish: boolean): BenchmarkPersonalCase {
  return { caseId: newId(), sourceGroupId: newId(), prompt: "", scenario: "", source: isEnglish ? "My own question" : "自拟题" };
}

function emptyDraft(isEnglish: boolean): PackDraft {
  return { label: "", questions: [emptyQuestion(isEnglish)] };
}

function exampleDraft(isEnglish: boolean): PackDraft {
  const tasks = isEnglish ? [
    ["Everyday conversation", "I have a free afternoon and want to try taking street photos. Ask me one short question to help me pick a place to start."],
    ["Writing to a friend", "A friend invited me on a long hike. I want an easier route this time. Write a warm, casual reply in two sentences."],
    ["Expense claims", "A receipt lists three items at 12 yuan each. What is the total in yuan?"],
    ["Expense claims", "A form lists an amount but no currency. Return the currency as null if it is unknown."],
    ["Expense claims", "The original quote was 1,200 yuan. The signed revision is 980 yuan. Return the current amount and currency."],
  ] : [
    ["日常对话", "下午有空，想第一次上街拍照，但还没定去哪儿。先问我一个简短的问题，帮我选起点。"],
    ["给朋友写消息", "朋友约我周末徒步，但我这次想走轻松一点的路线。帮我回两句话，语气亲切自然。"],
    ["费用核对", "收据上列了三件商品，每件 12 元。合计多少元？"],
    ["费用核对", "报销单只填了金额，没有注明币种。请用 JSON 返回币种，无法确定时填 null。"],
    ["费用核对", "原报价为 1,200 元，签字确认的修订价是 980 元。请返回现行金额和币种。"],
  ];
  return {
    label: isEnglish ? "Everyday questions and expenses · Example" : "日常问答与费用核对 · 示例",
    questions: tasks.map(([scenario, prompt], index) => ({
      ...emptyQuestion(isEnglish), scenario, prompt, source: isEnglish ? "Synthetic example" : "合成示例",
      ...(index === 4 && { concern: {
        kind: "anticipated" as const,
        note: isEnglish ? "The old quote may be mistaken for the current amount." : "可能把旧报价当成现行金额。",
      } }),
    })),
  };
}

function editDraft(set: AgentBenchmarkPromptSet): PackDraft {
  return { id: set.id, label: set.label, questions: getPersonalCases(set)! };
}

export function PersonalPromptSetEditor({ isEnglish, sets, selectedId, onSaved }: {
  isEnglish: boolean;
  sets: AgentBenchmarkPromptSet[];
  selectedId: string;
  onSaved: (set: AgentBenchmarkPromptSet) => void;
}) {
  const personalSets = useMemo(() => sets.filter((set) => set.personalCases?.length || set.fiveQuestionNotes?.length === 5 && set.prompts.length === 5), [sets]);
  const [restored] = useState(() => lastPackDraft(selectedId, personalSets.map(set => set.id)));
  const [draft, setDraft] = useState(() => {
    const current = personalSets.find((item) => item.id === selectedId);
    return restored?.draft ?? (current ? editDraft(current) : emptyDraft(isEnglish));
  });
  const [rules, setRules] = useState<Record<string, RuleInput>>(restored?.rules ?? {});
  const [dirty, setDirty] = useState(Boolean(restored));
  const [storageIssue, setStorageIssue] = useState(false);
  const [removed, setRemoved] = useState<{ question: BenchmarkPersonalCase; index: number; rule?: RuleInput } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState<string | null>(restored ? restored.openId : draft.questions[0].caseId);
  const pending = useRef<{ snapshot: EditorSnapshot; selectedId: string } | null>(null);
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const mounted = useRef(false);
  const newQuestionToFocus = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (openId && openId === newQuestionToFocus.current) {
      newQuestionToFocus.current = null;
      fieldset.current?.querySelector<HTMLInputElement>('[data-pack-field="scenario"]')?.focus();
    }
  }, [openId]);
  function ruleFor(caseId: string) {
    return Object.hasOwn(rules, caseId) ? rules[caseId] : undefined;
  }

  useEffect(() => {
    if (!dirty) return;
    const snapshot = { draft, rules, openId };
    pending.current = { snapshot, selectedId };
    // Batch writes while typing. Navigation and pagehide flush the last edit immediately.
    const timer = window.setTimeout(() => setStorageIssue(!writePackDraft(snapshot, selectedId)), 350);
    return () => window.clearTimeout(timer);
  }, [dirty, draft, rules, openId, selectedId]);

  useEffect(() => {
    mounted.current = true;
    const flush = () => {
      if (pending.current) writePackDraft(pending.current.snapshot, pending.current.selectedId);
    };
    window.addEventListener("pagehide", flush);
    return () => { mounted.current = false; window.removeEventListener("pagehide", flush); flush(); };
  }, []);

  const groupLabels = new Map<string, string>();
  for (const [index, row] of draft.questions.entries()) {
    if (!groupLabels.has(row.sourceGroupId)) {
      const label = row.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP
        ? (isEnglish ? "Source group not recorded in this version" : "旧版未记录来源组")
        : (isEnglish ? `Material for question ${index + 1} · ${row.source}` : `第 ${index + 1} 题的材料 · ${row.source}`);
      groupLabels.set(row.sourceGroupId, label);
    }
  }

  function openDraft(next: PackDraft, restore = true) {
    if (pending.current && !writePackDraft(pending.current.snapshot, pending.current.selectedId)) {
      setStorageIssue(true);
      return;
    }
    pending.current = null;
    const previous = restore ? readPackDraft(next.id) : undefined;
    setDraft(previous?.draft ?? next);
    setRules(previous?.rules ?? {});
    setDirty(Boolean(previous) || !restore);
    setOpenId(previous ? previous.openId : next.questions[0].caseId);
    setRemoved(null);
    setError("");
    setStorageIssue(false);
  }

  function discardDraft() {
    if (!window.confirm(isEnglish ? "Discard your unsaved changes to this pack?" : "放弃这个题包尚未保存的编辑？")) return;
    pending.current = null;
    clearPackDraft(draft.id);
    const saved = personalSets.find(s => s.id === draft.id);
    openDraft(saved ? editDraft(saved) : emptyDraft(isEnglish));
  }

  function invalid(field: string, message: string, caseId?: string): never {
    if (caseId) setOpenId(caseId);
    requestAnimationFrame(() => fieldset.current?.querySelector<HTMLElement>(`[data-pack-field="${field}"]`)?.focus());
    throw new Error(message);
  }

  function updateCase(caseId: string, fields: Partial<BenchmarkPersonalCase>) {
    setDirty(true);
    setDraft((current) => ({
      ...current, questions: current.questions.map((row) => row.caseId === caseId ? { ...row, ...fields } : row),
    }));
  }

  function addQuestion() {
    setDirty(true);
    const next = emptyQuestion(isEnglish);
    newQuestionToFocus.current = next.caseId;
    setDraft((current) => ({ ...current, questions: [...current.questions, next] }));
    setOpenId(next.caseId);
  }

  function moveQuestion(index: number, offset: number) {
    setDirty(true);
    const questions = [...draft.questions];
    const [moved] = questions.splice(index, 1);
    questions.splice(index + offset, 0, moved);
    setDraft({ ...draft, questions });
  }

  function removeQuestion(index: number) {
    setDirty(true);
    const question = draft.questions[index];
    setRemoved({ question, index, rule: ruleFor(question.caseId) });
    const nextRules = { ...rules };
    delete nextRules[question.caseId];
    setRules(nextRules);
    const questions = draft.questions.filter((_, i) => i !== index);
    setDraft({ ...draft, questions });
    setOpenId(questions[Math.min(index, questions.length - 1)].caseId);
  }

  async function save() {
    if (saving) return;
    setError("");
    try {
      if (!draft.label.trim()) invalid("label", isEnglish ? "Name this question set." : "请填写题集名称。");
      const personalCases = draft.questions.map((q, index) => {
        const prefix = isEnglish ? `Question ${index + 1} · ` : `第 ${index + 1} 题 · `;
        if (!q.scenario.trim()) invalid("scenario", prefix + (isEnglish ? "Enter the scenario." : "请填写使用场景。"), q.caseId);
        if (!q.prompt.trim()) invalid("prompt", prefix + (isEnglish ? "Enter the question." : "请填写发送给模型的题目。"), q.caseId);
        if (!q.source.trim()) invalid("source", prefix + (isEnglish ? "Enter the source." : "请填写题目来源。"), q.caseId);
        if (q.concern && !q.concern.note.trim()) invalid("note", prefix + (isEnglish ? "Describe the mistake." : "请填写需要复核的错误。"), q.caseId);
        const input = ruleFor(q.caseId);
        if (!input) return q;
        try { return { ...q, jsonRule: compileRuleInput(input, isEnglish) }; }
        catch (err) {
          invalid("rule", prefix + (err instanceof SyntaxError ? (isEnglish ? "Invalid JSON." : "JSON 无法解析。") :
            err instanceof Error ? err.message : String(err)), q.caseId);
        }
      });
      setSaving(true);
      const res = await fetch(BENCHMARK_PROMPT_SETS_API_PATH, {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id, label: draft.label.trim(),
          description: personalSets.find((item) => item.id === draft.id)?.description,
          prompts: draft.questions.map((question) => question.prompt),
          personalCases,
        }),
      });
      const payload = await res.json() as { promptSet?: AgentBenchmarkPromptSet; error?: string };
      if (!res.ok || !payload.promptSet) {
        throw new Error(payload.error || (isEnglish ? "Could not save this question set." : "题集保存失败。"));
      }
      if (!mounted.current) return;
      pending.current = null;
      clearPackDraft(draft.id);
      setDirty(false);
      onSaved(payload.promptSet);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : (isEnglish ? "Could not save." : "保存失败。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <fieldset ref={fieldset} disabled={saving} className="min-w-0 space-y-3 rounded-2xl border border-amber-300/20 p-3">
      <legend className="px-1 text-sm font-semibold text-amber-100">{isEnglish ? "My task packs" : "我的任务包"}</legend>
      {dirty && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
        <span>{storageIssue
          ? (isEnglish ? "Draft storage is unavailable. Save this pack before leaving." : "浏览器暂存不可用，请先保存题包再离开。")
          : (isEnglish ? "Draft in this tab" : "当前标签页草稿")}</span>
        <button type="button" className={actionClass} onClick={discardDraft}>{isEnglish ? "Discard draft" : "放弃草稿"}</button>
      </div>}
      {personalSets.length > 0 && (
        <label className={labelClass}>{isEnglish ? "Question set to edit" : "选择要编辑的题集"}
          <select className={inputClass} value={draft.id || ""} onChange={(event) => {
            const item = personalSets.find((set) => set.id === event.target.value);
            openDraft(item ? editDraft(item) : emptyDraft(isEnglish));
          }}>
            <option value="">{isEnglish ? "New question set" : "新建题集"}</option>
            {personalSets.map((set) => <option key={set.id} value={set.id}>{set.label} · {set.prompts.length}{isEnglish ? " questions" : " 题"} · {set.id.slice(-8)}{set.id === selectedId && (isEnglish ? " · Selected for run" : " · 当前选用")}</option>)}
          </select>
        </label>
      )}
      {!draft.id && draft.questions.length === 1 && !draft.questions[0].prompt && !draft.questions[0].scenario &&
        !draft.questions[0].concern && !ruleFor(draft.questions[0].caseId)?.text && draft.questions[0].source === (isEnglish ? "My own question" : "自拟题") && (
        <button type="button" className="text-xs font-medium text-amber-200 underline underline-offset-4" onClick={() => {
          const example = exampleDraft(isEnglish);
          openDraft({ ...example, label: draft.label.trim() || example.label }, false);
        }}>
          {isEnglish ? "Fill with five synthetic examples" : "填入五道合成示例"}
        </button>
      )}
      <label className={labelClass}>{isEnglish ? "Set name" : "题集名称"}
        <input data-pack-field="label" className={inputClass} value={draft.label} onChange={(e) => { setDirty(true); setDraft({ ...draft, label: e.target.value }); }} />
      </label>
      <div className="space-y-1.5">
        {draft.questions.map((row, index) => (
          <div key={row.caseId} className="rounded-lg border border-white/10">
            <button type="button" aria-expanded={openId === row.caseId}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs text-slate-200"
              onClick={() => setOpenId(openId === row.caseId ? null : row.caseId)}>
              <span className="min-w-0">
                <span className="block truncate">{isEnglish ? `Question ${index + 1}` : `第 ${index + 1} 题`}{row.scenario && ` · ${row.scenario}`}</span>
                {openId !== row.caseId && row.prompt && <span className="block truncate text-slate-400">{row.prompt}</span>}
              </span>
              <span aria-hidden="true">{openId === row.caseId ? "−" : "+"}</span>
            </button>
            {openId === row.caseId && (
              <div className="space-y-2 px-2.5 pb-2.5">
                <label className={labelClass}>{isEnglish ? "Scenario" : "使用场景"}
                  <input data-pack-field="scenario" className={inputClass} value={row.scenario} onChange={(e) => updateCase(row.caseId, { scenario: e.target.value })} />
                </label>
                <label className={labelClass}>{isEnglish ? "Question sent to the model" : "发送给模型的题目"}
                  <textarea data-pack-field="prompt" className={inputClass} rows={3} value={row.prompt} onChange={(e) => updateCase(row.caseId, { prompt: e.target.value })} />
                </label>
                <label className={labelClass}>{isEnglish ? "Source" : "题目来源"}
                  <input data-pack-field="source" className={inputClass} value={row.source} onChange={(e) => updateCase(row.caseId, { source: e.target.value })} />
                </label>
                <label className={labelClass}>{isEnglish ? "Source group" : "来源分组"}
                  <select className={inputClass} value={row.sourceGroupId} onChange={(e) => updateCase(row.caseId, { sourceGroupId: e.target.value || newId() })}>
                    {Array.from(groupLabels, ([id, label]) => <option key={id} value={id}>{label}</option>)}
                    {(row.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP || draft.questions.some((q) => q.caseId !== row.caseId && q.sourceGroupId === row.sourceGroupId)) && (
                      <option value="">{isEnglish ? "Use a separate source" : "作为独立的一份材料"}</option>
                    )}
                  </select>
                </label>
                <label className={labelClass}>{isEnglish ? "Reason for watching" : "观察原因"}
                  <select className={inputClass} value={row.concern?.kind || ""} onChange={(e) => {
                    const kind = e.target.value;
                    updateCase(row.caseId, { concern: kind === "observed" || kind === "anticipated" ? { kind, note: row.concern?.note || "" } : undefined });
                  }}>
                    <option value="">{isEnglish ? "None" : "暂不标记"}</option>
                    <option value="anticipated">{isEnglish ? "I suspect it may fail" : "担心会答错（尚未证实）"}</option>
                    <option value="observed">{isEnglish ? "A model previously answered incorrectly" : "模型曾经答错"}</option>
                  </select>
                </label>
                {row.concern && (
                  <label className={labelClass}>{isEnglish ? "Mistake to check" : "需要复核的错误"}
                    <textarea data-pack-field="note" rows={2} className={inputClass} value={row.concern.note} onChange={(e) => updateCase(row.caseId, { concern: { kind: row.concern!.kind, note: e.target.value } })} />
                  </label>
                )}
                <PersonalJsonRuleEditor isEnglish={isEnglish} input={ruleFor(row.caseId) ?? inputForRule(row.jsonRule)}
                  onChange={input => { setDirty(true); setRules({ ...rules, [row.caseId]: input }); }}
                  expanded={Boolean(row.jsonRule || ruleFor(row.caseId)?.text)}
                  inputClass={inputClass} labelClass={labelClass} actionClass={actionClass} />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={actionClass} disabled={index === 0} onClick={() => moveQuestion(index, -1)}>{isEnglish ? "Move up" : "上移"}</button>
                  <button type="button" className={actionClass} disabled={index === draft.questions.length - 1} onClick={() => moveQuestion(index, 1)}>{isEnglish ? "Move down" : "下移"}</button>
                  <button type="button" className={actionClass} disabled={draft.questions.length === 1} onClick={() => removeQuestion(index)}>{isEnglish ? "Remove question" : "移除本题"}</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <button type="button" className={actionClass} onClick={addQuestion}>{isEnglish ? "Add question" : "添加一道题"}</button>
      {removed && <div className="flex items-center gap-2 text-xs text-slate-300">
        <span>{isEnglish ? "Question removed" : "已移除题目"} · {removed.question.scenario || removed.index + 1}</span>
        <button type="button" className={actionClass} onClick={() => {
          const questions = [...draft.questions];
          questions.splice(removed.index, 0, removed.question);
          setDraft({ ...draft, questions });
          if (removed.rule) setRules({ ...rules, [removed.question.caseId]: removed.rule });
          setOpenId(removed.question.caseId);
          setRemoved(null);
        }}>{isEnglish ? "Undo removal" : "撤销移除"}</button>
      </div>}
      {error && <p role="alert" className="text-xs text-rose-200">{error}</p>}
      <button type="button" onClick={save} disabled={saving} className="block rounded-full border border-amber-300/40 bg-amber-300/15 px-3 py-2 text-xs font-semibold text-amber-100">
        {saving ? (isEnglish ? "Saving…" : "正在保存…") : (isEnglish ? "Save and select question set" : "保存并选用题集")}
      </button>
    </fieldset>
  );
}
