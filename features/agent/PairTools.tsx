"use client";
import { useMemo, useRef, useState, useLayoutEffect } from "react";
import { deferredPanel } from "./continuation-panel";
import { digest, createBook } from "./fact-pair";
import { delivery } from "./excerpt-scope";
import { excerptWords } from "./excerpt-words";
import type { FactRules, FactDigest } from "./resolve-contract";
import type { Selection } from "./fair-bridge";
import css from "./LocateDesk.module.css";

const { Panel: Fact } = deferredPanel(() => import("./FactPairDesk"));
const { Panel: Repeat } = deferredPanel(() => import("./RepeatPairDesk"));

type Props = {
  locale: string;
  sample: boolean;
  selection: Selection;
  replace: () => void;
  result?: FactDigest;
  report: (value: FactDigest | undefined, rules?: FactRules) => void;
};
// Keep local drafts on collapse. Replacing either answer invalidates its checks, not the pinned original.
export default function PairTools({ locale, sample, selection, replace, result, report }: Props) {
  const w = excerptWords(locale),
    t = w.c.f.t;
  const [stage, select] = useState<"fact" | "repeat">(),
    [visited, keep] = useState({ fact: false, repeat: false });
  const [rules, save] = useState<FactRules>([]),
    [version, renew] = useState(0);
  const [previous, remember] = useState(selection.b.selection);
  if (previous !== selection.b.selection) {
    remember(selection.b.selection);
    save([]);
    renew((n) => n + 1);
    keep((x) => ({ ...x, fact: false }));
    if (stage === "fact") select(undefined);
  }
  const answers = useMemo(
    () => ({ a: delivery(selection.a.selection), b: delivery(selection.b.selection) }),
    [selection],
  );
  const labels = {
    fact: t("核对关键要求", "Check requirements", "核對關鍵要求", "핵심 요구 확인", "重要な条件を確認"),
    repeat: t("只换候选模型", "Replace candidate", "只換候選模型", "후보만 교체", "候補だけ変更"),
  };
  const area = useRef<HTMLDivElement>(null);
  const focus = useRef<"fact" | "repeat" | undefined>(undefined);
  function toggle(k: "fact" | "repeat", open: boolean) {
    focus.current = k;
    if (open) keep((x) => ({ ...x, [k]: true }));
    select(open ? k : undefined);
  }
  useLayoutEffect(() => {
    const key = focus.current;
    if (!key) return;
    const target = stage
      ? area.current?.querySelector<HTMLElement>("[data-pt-title]")
      : area.current?.querySelector<HTMLElement>("[data-pt-open=" + key + "]");
    target?.focus();
    focus.current = undefined;
  }, [stage, version]);
  return (
    <div className={css.stack} ref={area} data-pt-tools="">
      <div className={css.line}>
        {(["fact", "repeat"] as const).map((k) => (
          <button
            className="cc-button"
            type="button"
            key={k}
            aria-expanded={stage === k}
            data-pt-open={k}
            onClick={() => toggle(k, stage !== k)}
          >
            {labels[k]}
          </button>
        ))}
        {result && (
          <small role="status" data-pt-reviewed="">
            {w.c.accepted} {result.confirmed}/{result.total} · {w.c.pending} {result.unknown}
          </small>
        )}
      </div>
      {result && (result.risk.a || result.risk.b) && (
        <strong role="status" data-pt-stop="">
          {t(
            "已确认风险，暂停换模判断",
            "Confirmed risk. Pause the switch.",
            "已確認風險，暫停換模判斷",
            "위험이 확인되어 전환 판단 보류",
            "リスクを確認。切り替え判断を保留",
          )}
        </strong>
      )}
      {stage && (
        <h4 tabIndex={-1} data-pt-title="">
          {labels[stage]}
        </h4>
      )}
      {visited.fact && (
        <div hidden={stage !== "fact"}>
          <Fact
            key={version}
            locale={locale}
            sample={sample}
            rules={rules}
            onRules={save}
            answers={answers}
            onResult={report}
            close={() => toggle("fact", false)}
          />
        </div>
      )}
      {visited.repeat && (
        <div hidden={stage !== "repeat"}>
          <Repeat
            locale={locale}
            sample={sample}
            selection={selection}
            result={result}
            rules={rules}
            onReuse={(next) => {
              save(next);
              renew((n) => n + 1);
              report(digest(createBook(next)), next);
              toggle("fact", true);
            }}
            onReplace={replace}
            close={() => toggle("repeat", false)}
          />
        </div>
      )}
    </div>
  );
}
