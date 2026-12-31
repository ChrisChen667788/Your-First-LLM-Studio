"use client";
import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { sourceText } from "./portable-sources-text";
import type { PairRow } from "./portable-intake";
import type { readMapping } from "./portable-intake-map";
import css from "./PortableReview.module.css";

export type Transfer = ReturnType<typeof readMapping>;
export function PortableTransfer({
  map,
  items,
  apply,
  cancel,
}: {
  map: Transfer;
  items: PairRow[];
  apply: (keys: string[]) => void;
  cancel: () => void;
}) {
  const c = sourceText(useInterfaceText());
  const [picked, set] = useState<string[]>([]);
  return (
    <div className={css.card} data-transfer="">
      <strong>{c.review}</strong>
      <p>{c.transfer}</p>
      <div className={css.matches}>
        {items.map((item, i) => {
          const n = map.choices[item.key];
          const text = (
            <>
              <bdi>{item.id ?? item.source.join(" · ")}</bdi> ·{" "}
              {n ? c.same + " #" + n : map.ambiguous.includes(item.key) ? c.uncertain : c.fresh}
            </>
          );
          return n ? (
            <label key={item.key} className={css.confirm}>
              <input
                data-transfer-select={i}
                type="checkbox"
                checked={picked.includes(item.key)}
                onChange={(e) => set(e.target.checked ? [...picked, item.key] : picked.filter((k) => k !== item.key))}
              />
              <span>{text}</span>
            </label>
          ) : (
            <p key={item.key} data-transfer-other="">
              {text}
            </p>
          );
        })}
      </div>
      <div className={css.actions}>
        <button
          className="analysis-action"
          type="button"
          data-transfer-apply=""
          disabled={!picked.length}
          onClick={() => apply(picked)}
        >
          {c.apply} · {picked.length}
        </button>
        <button className="analysis-action" type="button" data-transfer-cancel="" onClick={cancel}>
          {c.cancel}
        </button>
      </div>
    </div>
  );
}
