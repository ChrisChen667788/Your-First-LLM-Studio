"use client";
import { useState } from "react";
import { compileRuleInput, inputForRule, PersonalJsonRuleEditor } from "./PersonalJsonRuleEditor";
import { reviseWorksheet } from "./worksheet-revision";
import type { UpgradePack, UpgradePoolCase } from "./upgrade-planner";
import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";

const button = "rounded-lg border border-white/20 px-3 py-1.5 text-cyan-100 disabled:opacity-40";
const input = "mt-1 block w-full rounded-md border border-white/15 bg-slate-950 px-3 py-2";

export function WorksheetRevision({ english, pack, original, onChange, setEditing }: {
  english: boolean; pack: UpgradePack; original: UpgradePack;
  onChange: (pack: UpgradePack) => void; setEditing: (value: boolean) => void;
}) {
  const t = (zh: string, en: string) => english ? en : zh;
  const [draft, setDraft] = useState<UpgradePoolCase | null>(null);
  const [rule, setRule] = useState(() => inputForRule());
  const [fresh, setFresh] = useState(false);
  const [issue, setIssue] = useState("");
  const [open, setOpen] = useState(false);
  const editing = pack.cases.some(c => c.caseId === draft?.caseId);
  const groups = [...new Set(pack.cases.map(r => r.sourceGroupId))].filter(g => g !== UNASSIGNED_LEGACY_SOURCE_GROUP);
  const locked = pack.cases.some(c => c.choiceRule);
  function edit(item: UpgradePoolCase | null) {
    setIssue("");
    setRule(inputForRule(item?.jsonRule));
    setDraft(item);
    setFresh(false);
    setEditing(!!item);
  }
  function save() {
    if (!draft) return;
    try {
      const item = { ...draft, jsonRule: compileRuleInput(rule, english) };
      onChange(reviseWorksheet(pack, item, fresh, english));
      edit(null);
      setOpen(true);
    } catch (e) {
      setIssue(e instanceof SyntaxError ? t("请检查 JSON 规则。", "Check your JSON rule.") :
        e instanceof Error ? e.message : String(e));
    }
  }
  function rearrange(index: number, remove = false) {
    const cases = pack.cases.slice();
    const [row] = cases.splice(index, 1);
    if (!remove) cases.splice(index - 1, 0, row);
    onChange({ label: pack.label, scope: pack.scope, cases });
  }
  return <section className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center gap-3">
      <strong className="break-all"><bdi>{pack.label}</bdi> · {pack.cases.length} {t("题", "tasks")}</strong>
      {!locked && !draft && <button type="button" className={button} onClick={() => edit({
        caseId: crypto.randomUUID(), prompt: "", scenario: pack.cases[0].scenario, sourceGroupId: "",
        source: t("本机新增", "Added locally"), stratum: pack.cases[0].stratum, critical: false,
      })}>{t("添加一题", "Add a task")}</button>}
      {pack !== original && !draft && <button type="button" className="underline" onClick={() => onChange(original)}>
        {t("还原原题包", "Restore original tasks")}
      </button>}
    </div>
    {locked && <p>{t("公开选择题按原包复测，避免拆散配对译本。", "Public selections stay intact to keep translations together.")}</p>}
    {draft && <div className="space-y-3 rounded-lg border border-cyan-300/25 p-3">
      <label className="block">{t("题目内容", "Task prompt")}
        <textarea dir="auto" className={input} rows={4} value={draft.prompt} onChange={e => setDraft({ ...draft, prompt: e.target.value })} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{t("场景", "Scenario")}<input className={input} value={draft.scenario} onChange={e => setDraft({ ...draft, scenario: e.target.value })} /></label>
        <label>{t("来源组", "Source group")}<input className={input} value={draft.sourceGroupId} list="existing-groups"
          onChange={e => setDraft({ ...draft, sourceGroupId: e.target.value })} /></label>
        <datalist id="existing-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>
      </div>
      <p className="text-xs text-slate-300">{t("先移除隐私信息。同一份材料的改写或翻译请沿用同一来源组。改动旧题不会增加新留出。", "Remove private details. Keep translations and rewrites in the same source group. Edits stay out of new holdouts.")}</p>
      {!editing && <label className="block"><input type="checkbox" checked={fresh} onChange={e => setFresh(e.target.checked)} /> {t("这是此前未测试过的新材料", "This material has not been tested before")}</label>}
      <label className="block"><input type="checkbox" checked={draft.critical} onChange={e => setDraft({ ...draft, critical: e.target.checked })} /> {t("设为必过题", "Required task")}</label>
      <PersonalJsonRuleEditor isEnglish={english} input={rule} onChange={setRule} expanded={!!draft.jsonRule}
        inputClass={input} labelClass="mt-2 block" actionClass={button} />
      {issue && <p role="alert" className="text-amber-100">{issue}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={button} disabled={!draft.prompt.trim() || !draft.scenario.trim() || !draft.sourceGroupId.trim()} onClick={save}>
          {editing ? t("应用修改", "Apply edit") : t("加入本次题包", "Add to this comparison")}
        </button>
        <button type="button" className="underline" onClick={() => edit(null)}>{t("取消编辑", "Cancel edit")}</button>
      </div>
    </div>}
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-cyan-200">{t("查看和调整本次题单", "Review and edit this worksheet")}</summary>
      {open && <div className="mt-2 max-h-80 overflow-auto">
        <p className="mb-2 text-xs text-slate-300">{t("修改只保存在新评测中。移除题目不会停用错例库里的自动复测。", "Edits apply only to this comparison. Removing a task does not disable automatic retests.")}</p>
        {pack.cases.map((r, i) => <div key={r.caseId} className="flex flex-wrap items-center gap-2 border-t border-white/10 py-2">
          <div className="min-w-0 flex-1 basis-56 break-words">
            <p className="text-xs text-slate-400">{i + 1} · <bdi>{r.scenario}</bdi> · <bdi>{r.sourceGroupId}</bdi></p>
            <bdi>{r.prompt.slice(0, 160)}{r.prompt.length > 160 && "…"}</bdi>
          </div>
          {!locked && !draft && <>
            {i > 0 && <button type="button" className={button} onClick={() => rearrange(i)}>{t("上移", "Move up")}</button>}
            {!r.contextProbe && !r.previousRun?.regressionId && <button type="button" className={button} onClick={() => edit(r)}>{t("修改", "Edit")}</button>}
            <button type="button" disabled={pack.cases.length < 2} className={button} onClick={() => rearrange(i, true)}>{t("移除", "Remove")}</button>
          </>}
        </div>)}
      </div>}
    </details>
  </section>;
}
