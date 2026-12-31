import { impactWords } from "./adoption-impact-copy";
import { workCopy } from "./workload-copy";
import type { Check } from "./adoption-types";
import css from "./Continuation.module.css";

export function AdoptionChecklist({
  locale,
  checks,
  task,
  onClear,
}: {
  locale: string;
  checks: Check[];
  task?: string;
  onClear: () => void;
}) {
  const c = workCopy(locale),
    w = impactWords(locale);
  return (
    <aside className={css.box} data-ad-checklist="">
      <strong>
        {c.t("本次复测必查", "Retest checks", "本次複測必查", "재검사 항목", "再テストの確認項目")} · {task}
      </strong>
      {checks.map((x, i) => (
        <p key={i}>
          {w.stage[x.stage]} · {w.condition[x.condition]}
        </p>
      ))}
      <small>{w.resupply}</small>
      <button type="button" className="cc-link" onClick={onClear}>
        {c.undo}
      </button>
    </aside>
  );
}
