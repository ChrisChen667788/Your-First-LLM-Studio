import { useState, useRef } from "react";
import { review, type Review, type Decision, type Trail } from "./adoption-review";
import { documentParts } from "./adoption-match";
import { Pick, Amount } from "./WorkloadFields";
import { route, type Category } from "./workload-types";
import type { Book } from "./workload-book";
import type { Copy } from "./adoption-copy";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";

type Props = {
  book: Book;
  categories: Category[];
  c: Copy;
  item: Review;
  verified: boolean;
  onChange: (d: Decision, trail: Trail[]) => void;
  onDone: (next: Book) => void;
};
export function AdoptionConfirm({ book, categories, c, item: v, onChange, onDone, verified }: Props) {
  const t = c.t,
    d = v.decision;
  const [confirm, mark] = useState(false);
  const notice = useRef<HTMLDivElement>(null);
  const cat = categories.find((x) => x.id === v.target.task)!;
  function patch(q: Partial<Decision>, trail = v.trail) {
    mark(false);
    onChange({ ...d, ...q }, trail);
  }
  const picked = new Set(v.credits.filter((x) => !d.split || x.reason !== "new").flatMap((x) => x.sources));
  const many = new Set([...picked, ...v.trail.map((x) => x.id)]).size > 1;
  let preview: ReturnType<typeof review> | undefined,
    pending = 0;
  try {
    pending = documentParts(v.text).length - v.credits.length;
    preview = review(book, categories, v);
  } catch {
    preview = undefined;
  }
  const human = {
    edit: t("修词", "Wording", "修詞", "표현 수정", "語句修正"),
    rewrite: t("实质改写", "Rewrite", "實質改寫", "다시 쓰기", "書き直し"),
    restart: t("从头重做", "Restart", "從頭重做", "처음부터", "最初から"),
  };
  const titles = {
    fill: t("主动填写次数", "Entries made", "主動填寫次數", "입력 횟수", "入力回数"),
    fixes: t("纠正次数", "Corrections", "更正次數", "수정 횟수", "修正回数"),
    active: t("主动核对秒数", "Active review (s)", "主動核對秒數", "검토 시간(초)", "確認時間（秒）"),
    missing: t("缺失项数", "Missing fields", "缺失項數", "누락 항목", "不足項目数"),
  };
  const outcomes = {
    ...c.outcomes,
    planned: c.outcomes.planned + " · " + cat.planned,
    other: c.outcomes.other + (cat.planned === cat.original ? "" : " · " + cat.original),
  };
  return (
    <section className={css.study} data-ad-confirm="">
      <div className={ui.recap}>
        <strong>
          {t(
            "已核对片段 / 待定",
            "Reviewed / pending parts",
            "已核對片段 / 待定",
            "검토 / 대기",
            "確認済み / 保留",
          )}{" "}
          · {v.credits.length} / {pending}
        </strong>
        {v.credits.map((x) => (
          <div key={x.part}>
            #{x.part + 1} · {x.owner === "joint" ? c.route.mixed : outcomes[x.owner]}{" "}
            {x.conflict && " · " + c.conflictText}
            {d.split && x.reason === "new" && " · " + c.newJob}
          </div>
        ))}
        {!v.credits.length && !v.trail.length && <small>{c.statement}</small>}
      </div>
      {v.credits.some((x) => x.reason === "new") && d.relation !== "copy" && (
        <label>
          <input
            type="checkbox"
            data-ad-split=""
            checked={!!d.split}
            onChange={(e) => patch({ split: e.target.checked, connected: false }, [])}
          />
          {t(
            "将新需求留到下一件，本次只记原交付。",
            "Set new requirements aside for a separate job.",
            "將新需求留到下一件，僅記原交付。",
            "새 요구는 다음 작업으로 분리합니다.",
            "追加要件を次の作業に分けます。",
          )}
        </label>
      )}
      {v.target.id && (
        <Pick
          id="relation"
          label={c.relation}
          choices={c.how}
          value={d.relation}
          change={(k) => patch({ relation: k ?? "delivery", redo: undefined, next: undefined, split: false })}
        />
      )}
      {d.relation === "revision" && (
        <div className={css.columns}>
          <Amount
            id="redo"
            value={d.redo}
            label={t(
              "累计返工（秒）",
              "Total rework (s)",
              "累計返工（秒）",
              "누적 재작업(초)",
              "累積手戻り（秒）",
            )}
            change={(redo) => patch({ redo })}
          />
          <label>
            <input type="checkbox" checked={!!d.next} onChange={(e) => patch({ next: e.target.checked })} />
            {c.redoText}
          </label>
        </div>
      )}
      <div className={css.columns}>
        <Pick
          id="result"
          label={c.result}
          choices={outcomes}
          value={d.result}
          change={(result) => patch({ result, override: false })}
        />
        <Pick
          id="attempt"
          label={c.attempt}
          choices={c.attempts}
          value={d.attempt}
          change={(attempt) => patch({ attempt, override: false })}
        />
        <Pick
          id="human"
          label={c.costs.human}
          choices={human}
          value={d.human}
          change={(human) => patch({ human, override: false })}
        />
      </div>
      {!!v.sources.length && (
        <details className={css.box} data-ad-trail="">
          <summary>
            {t(
              "关联尝试，按实际先后选择",
              "Link attempts in order",
              "連結嘗試，按先後選擇",
              "시도 순서대로 연결",
              "試行順に関連付け",
            )}{" "}
            · {v.trail.length}
          </summary>
          <small>
            {t(
              "先试后换，请依次指定计划模型和交付模型。未用的回复不要关联。",
              "For switchbacks, pick the planned attempt then the final model. Omit unrelated replies.",
              "先試後換，依序指定計畫模型與交付模型。",
              "시도한 모델과 최종 모델을 순서대로 선택하세요.",
              "切替時は予定モデル、納品モデルの順で選択。",
            )}
          </small>
          {v.sources.map((x, i) => {
            const index = v.trail.findIndex((y) => y.id === x.id);
            return (
              <div key={x.id}>
                <small>
                  #{i + 1} · <bdi>{x.text.slice(0, 68)}</bdi>
                </small>
                <Pick
                  id={"attempt-" + i}
                  label={index < 0 ? "—" : "#" + (index + 1)}
                  choices={{ planned: outcomes.planned, other: outcomes.other }}
                  value={v.trail[index]?.side}
                  disabled={!x.complete}
                  change={(side) => {
                    const rest = v.trail.filter((r) => r.id !== x.id);
                    patch({ connected: false }, side ? [...rest, { id: x.id, side }] : rest);
                  }}
                />
              </div>
            );
          })}
        </details>
      )}
      {many && (
        <label>
          <input
            data-ad-connect=""
            type="checkbox"
            checked={!!d.connected}
            onChange={(e) => patch({ connected: e.target.checked })}
          />
          {t(
            "这些回复属于这一次交付，已核对关联和先后。",
            "I verified these replies and their order for this delivery.",
            "這些回覆屬於同次交付，已核對順序。",
            "같은 전달의 답변과 순서를 확인했습니다.",
            "同じ納品への関連と順序を確認しました。",
          )}
        </label>
      )}
      <details className={css.box}>
        <summary>
          {t("本次补记花了多少工夫", "Review effort", "本次補記的投入", "기록에 든 노력", "記録にかかった手間")}
        </summary>
        <div className={css.columns}>
          {(Object.keys(titles) as (keyof typeof titles)[]).map((k) => (
            <Amount
              key={k}
              id={k}
              max={k === "active" ? 604800 : 100000}
              integer={k !== "active"}
              label={titles[k]}
              value={d[k]}
              change={(x) => patch({ [k]: x })}
            />
          ))}
        </div>
      </details>
      {preview?.prior && (
        <div className={ui.recap} data-conflict={preview.proof.pathConflict} data-ad-diff="">
          <strong>{t("手记优先", "Keep notes first", "手記優先", "기존 기록 우선", "既存の記録を優先")}</strong>
          <span>
            {c.steps[2]} · {preview.prior.proof?.parts ?? 0} → {preview.proof.parts}
          </span>
          {(["result", "attempt", "human"] as const).map((k) => (
            <small key={k}>
              {k === "human" ? c.costs.human : c[k]} · {c[preview.diff[k]]}
            </small>
          ))}
          {(["wait", "read", "handoff", "human", "redo"] as const).map((k) =>
            preview.prior!.costs[k] !== preview.row.costs[k] ? (
              <small key={k}>
                {c.costs[k]} (s) · {preview.prior!.costs[k] ?? "—"} → {preview.row.costs[k] ?? "—"}
              </small>
            ) : null,
          )}
          <span>
            {c.route[route(preview.prior)]} → {c.route[route(preview.row)]}
          </span>
        </div>
      )}
      {v.target.id && d.relation !== "copy" && (
        <label>
          <input
            type="checkbox"
            data-ad-override=""
            checked={!!d.override}
            onChange={(e) => patch({ override: e.target.checked })}
          />
          {t(
            "按本次确认修订分歧项。路径变化时撤下原路径用时和事件，保留历史。",
            "Resolve conflicts with this review. Path changes clear prior times and attempts, keeping history.",
            "以本次確認修訂分歧。路徑變更會撤下舊用時與事件，保留歷史。",
            "이번 확인으로 수정합니다. 경로 변경 시 이전 시간과 시도는 이력에만 남습니다.",
            "今回の確認を優先。経路が変わると以前の時間と試行は履歴のみに残ります。",
          )}
        </label>
      )}
      <div ref={notice} role="status">
        {!verified || (!preview && d.result)
          ? c.rejected
          : preview
            ? c.route[route(preview.row)] + " · " + c[preview.proof.kind]
            : ""}
      </div>
      <label>
        <input
          type="checkbox"
          data-ad-approve=""
          checked={confirm}
          disabled={!verified || !preview}
          onChange={(e) => mark(e.target.checked)}
        />
        {t(
          "我确认工作、交付状态与所选来源。未选部分留待核对。",
          "I confirm this job, delivery status and selected sources. Other parts remain open.",
          "我確認工作、交付狀態與來源。未選部分保留待核。",
          "작업과 전달 상태, 선택한 출처를 확인했습니다. 나머지는 보류합니다.",
          "作業、納品状態、出典を確認。未選択部分は保留します。",
        )}
      </label>
      <button
        type="button"
        className="cc-primary"
        data-ad-save=""
        disabled={!confirm || !preview || !verified}
        onClick={() => {
          if (preview) onDone(preview.book);
        }}
      >
        {d.relation === "copy" ? c.how.copy : c.save}
      </button>
    </section>
  );
}
