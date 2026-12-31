import { useState } from "react";
import { detach } from "./adoption-review";
import type { Book } from "./workload-book";
import type { Category } from "./workload-types";
import { route } from "./workload-types";
import type { Copy } from "./adoption-copy";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";
type Props = {
  book: Book;
  persisted?: Book;
  categories: Category[];
  c: Copy;
  onDrop: (next: Book, disk?: Book) => void;
};
export function AdoptionQueue({ book, persisted, categories, c, onDrop }: Props) {
  const [plan, show] = useState<{ page: ReturnType<typeof detach>; disk?: ReturnType<typeof detach> }>();
  const [failed, fail] = useState(false);
  const t = c.t;
  const done = book.history.filter((x) => x.assisted).reverse();
  const batches = new Map<string, number[]>();
  done.forEach(({ row }, i) => {
    const key = row.proof!.session;
    const items = batches.get(key) ?? [];
    items.push(i);
    batches.set(key, items);
  });
  if (!done.length) return null;
  function check(id: string, batch: boolean) {
    try {
      show({
        page: detach(book, categories, id, batch),
        disk: persisted ? detach(persisted, categories, id, batch) : undefined,
      });
      fail(false);
    } catch {
      show(undefined);
      fail(true);
    }
  }
  return (
    <section className={css.box} data-ad-queue="">
      <strong>
        {c.parent} · {done.length}
      </strong>
      {done.map(({ row }, i) => {
        const p = row.proof!;
        const group = batches.get(p.session)!;
        return (
          <div key={p.event} className={ui.stack}>
            <span>
              #{done.length - i} · {categories.find((x) => x.id === row.task)?.name} · {c.dayLabel(row.day)} ·{" "}
              {c[p.kind]} · {c.route[route(row)]}
            </span>
            <small>
              {c.how[p.relation]} · {c.conflictText} {p.conflicts + Number(p.pathConflict)} · {c.steps[1]}{" "}
              {p.attempts}
              {!!p.order?.length && <span> · {p.order.map((side) => c.outcomes[side]).join(" → ")}</span>}
            </small>
            <div className={ui.bar}>
              <button className="cc-link" type="button" data-ad-detach={i} onClick={() => check(p.event, false)}>
                {c.drop}
              </button>
              {group.length > 1 && group[0] === i && (
                <button className="cc-link" type="button" data-ad-batch="" onClick={() => check(p.session, true)}>
                  {c.batch}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {failed && <p role="alert">{c.conflict}</p>}
      {plan && (
        <div className={ui.recap} data-ad-effects="">
          <strong>
            {t(
              "撤回后重新计算本周结果，清空本页材料和关联的待核标记，撤下关联复测建议。",
              "Recalculate the week. Clear page materials and any linked pending marker and checks.",
              "重新計算本週結果，清空本頁材料、關聯的待核標記與複測建議。",
              "주간 결과를 다시 계산하고 자료와 관련 대기 표시 및 점검을 지웁니다.",
              "週を再計算し、資料と関連する保留マーク、確認項目を消去します。",
            )}
          </strong>
          {plan.page.changes.map((x) => (
            <div key={x.id}>
              {categories.find((a) => a.id === x.before.task)?.name} · {c.dayLabel(x.before.day)} ·{" "}
              {c.route[route(x.before)]} → {x.after ? c.route[route(x.after)] : "—"}{" "}
              {plan.page.later.has(x.id) && <b>{c.correction}</b>}
            </div>
          ))}
          {!!plan.disk?.changes.length && (
            <strong>
              {c.pages[3]} · {plan.disk.changes.length}
            </strong>
          )}
          <div className={ui.bar}>
            <button
              type="button"
              className="cc-button"
              data-ad-purge=""
              onClick={() => {
                onDrop(plan.page.next, plan.disk?.next);
                show(undefined);
              }}
            >
              {c.drop}
            </button>
            <button type="button" className="cc-link" onClick={() => show(undefined)}>
              {c.cancel}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
