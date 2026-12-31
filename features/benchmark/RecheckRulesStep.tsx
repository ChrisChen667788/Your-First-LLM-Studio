"use client";
import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ruleText } from "./recheck-rules-text";
import { readRules, type DraftIssue } from "./recheck-rules-parse";
import { readObject } from "./portable-service-parser";
import css from "./PortableReview.module.css";

const initial = { name: "", mode: "required", count: "1", args: "", group: "" };
export function RecheckRulesStep({ raw, append }: { raw: string; append: (next: string) => void }) {
  const t = useInterfaceText(),
    c = ruleText(t);
  const [step, set] = useState(initial);
  const [issue, warn] = useState<DraftIssue>();
  const field = useRef<HTMLInputElement>(null);
  const role = {
    required: t("必需", "Required", "必要", "필수", "必須"),
    optional: t("可选", "Optional", "選填", "선택", "任意"),
    forbid: t("禁用", "Forbidden", "禁用", "금지", "禁止"),
  };
  const update = (patch: Partial<typeof initial>) => {
    set({ ...step, ...patch });
    warn(undefined);
  };
  function add() {
    const source = raw.trim() || '{"steps":[]}';
    const previous = readRules(source);
    if (previous.issue) {
      warn(previous.issue);
      return;
    }
    // Preserve all existing links, final rules and flags.
    const doc = JSON.parse(source);
    const name = step.name.trim();
    if (step.mode === "forbid") doc.forbid = [...(doc.forbid ?? []), name];
    else {
      let args;
      if (step.args.trim()) {
        try {
          args = readObject(step.args);
        } catch {
          warn("format");
          return;
        }
      }
      doc.steps.push({
        name,
        count: Number(step.count),
        ...(args ? { arguments: args } : { exact: false }),
        ...(step.group.trim() ? { group: step.group.trim() } : {}),
        ...(step.mode === "optional" ? { optional: true } : {}),
      });
    }
    const next = JSON.stringify(doc, null, 2),
      result = readRules(next);
    if (result.issue) {
      warn(result.issue);
      return;
    }
    set(initial);
    warn(undefined);
    append(next);
    field.current?.focus();
  }
  const added = raw.trim() ? readRules(raw).value : undefined;
  return (
    <details data-rule-step="" className={css.card}>
      <summary>
        {t("逐步添加工具", "Add tools step by step", "逐步加入工具", "단계별 도구 추가", "手順ごとにツールを追加")}
      </summary>
      <label className={css.paste}>
        {t("工具名称", "Tool name", "工具名稱", "도구 이름", "ツール名")}
        <input
          ref={field}
          data-rule-name=""
          dir="ltr"
          placeholder="lookup"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={128}
          style={{ minWidth: 0, width: "100%", minHeight: 40 }}
          value={step.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className={css.sourceGrid}>
        <label>
          {t("调用要求", "Requirement", "呼叫要求", "호출 조건", "呼び出し条件")}
          <select data-rule-mode="" value={step.mode} onChange={(e) => update({ mode: e.target.value })}>
            {Object.entries(role).map(([key, value]) => (
              <option value={key} key={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {step.mode !== "forbid" && (
          <label>
            {t("次数", "Count", "次數", "횟수", "回数")}
            <select data-rule-count="" value={step.count} onChange={(e) => update({ count: e.target.value })}>
              {Array.from({ length: 32 }, (_, i) => (
                <option value={i + 1} key={i}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {step.mode !== "forbid" && (
        <>
          <label className={css.paste}>
            {t(
              "并行组名，可留空",
              "Parallel group, optional",
              "並行群組，可留空",
              "병렬 그룹 이름 (선택)",
              "並列グループ名（任意）",
            )}
            <input
              data-rule-group=""
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={128}
              style={{ minWidth: 0, width: "100%", minHeight: 40 }}
              value={step.group}
              onChange={(e) => update({ group: e.target.value })}
            />
          </label>
          <label className={css.paste}>
            {t(
              "期望参数，留空跳过参数检查",
              "Expected arguments, leave blank to skip",
              "預期參數，留空略過檢查",
              "기대 인수 (비우면 검사 생략)",
              "期待する引数（空欄なら検証を省略）",
            )}
            <textarea
              data-rule-args=""
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              dir="ltr"
              spellCheck={false}
              rows={2}
              placeholder={'{"sku":"0032"}'}
              value={step.args}
              onChange={(e) => update({ args: e.target.value })}
            />
          </label>
        </>
      )}
      {issue && <p role="alert">{c.issue[issue]}</p>}
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-rule-add=""
          disabled={!step.name.trim()}
          onClick={add}
        >
          {t("加入规则草稿", "Add to draft", "加入草稿", "초안에 추가", "下書きに追加")}
        </button>
        <span role="status">
          {t("步骤", "Steps", "步驟", "단계", "手順")} {added?.steps.length ?? 0} · {role.forbid}{" "}
          {added?.forbid.length ?? 0}
        </span>
      </div>
    </details>
  );
}
