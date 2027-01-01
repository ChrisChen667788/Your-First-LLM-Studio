import { BasisDesk } from "./BasisDesk";
import { forBranch } from "./basis-record";
import { useState } from "react";
import type { ReviewDeskProps } from "./RevisionDesk";
import type { RevisionWords } from "./revision-copy";
import type { Delta } from "./revision-diff";
import { inputs, type Sheet } from "./revision-ledger";
import { evolution, replay, fieldsFor, type Originals } from "./revision-review";
import { visibleRows, type Entry } from "./workload-records";
import { jobCost } from "./workload-accounts";
import type { Check } from "./adoption-types";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";

export function RevisionReport({
  book,
  sheet,
  job,
  items,
  c,
  prior,
  originals,
  checklist,
  onChecklist,
  ...rest
}: ReviewDeskProps & {
  sheet: Sheet;
  job: Entry;
  items: Delta[];
  c: RevisionWords;
  prior: boolean;
  originals: Originals;
}) {
  const { t } = c;
  const summary = evolution(sheet, originals);
  const { changed, requests } = fieldsFor(
    items,
    prior && !summary.unresolved && !summary.gap,
    sheet.drafts.find((x) => x.id === sheet.head)?.marks ?? [],
  );
  const [selected, pick] = useState(""),
    [input, supply] = useState<Check["material"]>(),
    [ok, verify] = useState(false);
  const [condition, set] = useState<Check["condition"]>("value");
  const [same, match] = useState(false);
  const index = (id?: string) => sheet.drafts.findIndex((d) => d.id === id) + 1;
  const chosen = summary.result.find((x) => x.issue === selected);
  const observations = forBranch(sheet);
  const holds = observations.some((n) => !rest.verified.get(n.id)?.comparable);
  const valid =
    !observations.some((n) => n.issue === chosen?.issue && !rest.verified.get(n.id)?.comparable) &&
    chosen &&
    chosen.from &&
    chosen.owner &&
    chosen.owner !== "unknown" &&
    !summary.gap &&
    !summary.pending &&
    ok &&
    input;
  const listed = checklist.some(
    (x) =>
      x.task === job.task && x.stage === chosen?.stage && x.condition === condition && x.material === input,
  );
  const week = replay(book.trial, visibleRows(book.history));
  const impact = jobCost(job);
  const changes = {
    help: t("有收益", "Benefit", "有收益", "이익", "改善"),
    hurt: t("增加用时", "More time", "增加用時", "시간 증가", "時間増"),
    unknown: c.unknown,
    even: t("持平", "Even", "持平", "동일", "同等"),
    veto: t("触发禁止项", "Blocked by rule", "觸發禁止項", "금지 조건", "禁止条件に該当"),
  };
  const noReplay = !holds && changed.length === 0 && same;
  const itemNumbers = new Map(items.map((v, i) => [v.id, i + 1]));
  const issues = [
    ...new Map(
      summary.result
        .slice()
        .reverse()
        .map((r) => [r.issue, r]),
    ).values(),
  ].reverse();
  const range = {
    inside: t("限制内", "In scope", "限制內", "범위 내", "範囲内"),
    outside: t("限制外", "Outside scope", "限制外", "범위 밖", "範囲外"),
    unverified: t("条件待核", "Scope unverified", "條件待核", "조건 확인 필요", "条件未確認"),
  };
  return (
    <section className={css.box} data-rv-report="">
      <h3>{c.outcomesByDraft[summary.outcome as keyof typeof c.outcomesByDraft]}</h3>
      <div className={ui.line}>
        <span>
          {t(
            "原稿错误 / 发出前修正 / 发出后更正",
            "Original errors / fixed by delivery / fixed later",
            "原稿錯誤 / 發出前修正 / 發出後更正",
            "원본 오류 / 전달 전 수정 / 전달 후 수정",
            "原稿の誤り / 送付前訂正 / 送付後訂正",
          )}
        </span>
        <b data-rv-counts="">
          {summary.original} / {summary.first < 0 || summary.gap ? "—" : summary.before} /{" "}
          {summary.after ?? "—"}
        </b>
      </div>
      <div className={ui.line}>
        <span>
          {t(
            "不同问题 / 复发 / 新要求",
            "Distinct issues / recurrences / new requirements",
            "不同問題 / 復發 / 新要求",
            "문제 / 재발 / 새 요건",
            "問題 / 再発 / 新要件",
          )}
        </span>
        <b data-rv-totals="">
          {summary.issues} / {summary.returned} / {summary.requests}
        </b>
      </div>
      {summary.first < 0 && (
        <small>
          {t(
            "未指定交付稿，暂不区分交付前后。",
            "Mark a delivered version to separate later corrections.",
            "未指定交付稿，暫不區分交付前後。",
            "전달본이 없어 전달 전후를 구분하지 않습니다.",
            "送付した版を指定すると送付前後を区別できます。",
          )}
        </small>
      )}
      {summary.gap && (
        <small>
          {t(
            "稿件有缺口，仅能定位已观察到的区间。",
            "Missing sequence. Only observed ranges are known.",
            "稿件有缺口，僅顯示觀察區間。",
            "순서 누락. 관찰된 범위만 표시합니다.",
            "順序に不明点があり、観察範囲のみ表示します。",
          )}
        </small>
      )}
      {summary.result.map((x) => (
        <div key={x.at + x.index} className={ui.line}>
          <span>
            {x.from === x.at ? "" : (x.from ? "#" + index(x.from) : "?") + " → "}#{index(x.at)} ·{" "}
            {t("第", "Item ", "第", "항목 ", "項目 ")}
            {x.index + 1}
            {t(" 项", "", " 項", "", "")} · {c.statusLabels[x.status]}
          </span>
          <b>
            {x.owner === "planned" || x.owner === "other" || x.owner === "human"
              ? c.outcomes[x.owner]
              : c.unknown}
          </b>
        </div>
      ))}
      <small>
        {t("工作净差（秒）", "Job net (s)", "工作淨差（秒）", "작업 순차이(초)", "作業の差（秒）")} ·{" "}
        {impact.net ?? "—"} · {c.why} {summary.pending} ·{" "}
        {t(
          "保留原手记，核对不会改写分工。",
          "Manual records and assignment stay unchanged.",
          "保留手記，核對不改寫分工。",
          "기존 기록과 분담은 유지됩니다.",
          "記録と分担は変更しません。",
        )}
      </small>
      <BasisDesk
        key={job.id + sheet.head}
        {...rest}
        book={book}
        sheet={sheet}
        originals={originals}
        job={job}
        checklist={checklist}
        onChecklist={onChecklist}
      />
      <details data-rv-retest="">
        <summary>
          {t(
            "复测范围与旧错",
            "Retest scope and past errors",
            "複測範圍與舊錯",
            "재검사 범위와 과거 오류",
            "再テスト範囲と過去の誤り",
          )}
        </summary>
        <div className={css.study}>
          <small>
            {t(
              "同题同条件的已有原答可直接核对。需重跑时两侧各请求一次。本页不会调用模型。",
              "Reuse prior answers only for identical conditions. A rerun needs one request per side. This page never runs a model.",
              "同題同條件可核對原答。重跑兩側各一次。本頁不呼叫模型。",
              "동일 조건의 답변만 재사용하세요. 재실행 시 양쪽 한 번씩입니다. 이 화면에서 호출하지 않습니다.",
              "同じ条件の回答のみ再利用。再実行は各側1回。この画面では実行しません。",
            )}
          </small>
          <label>
            <input
              data-rv-same=""
              type="checkbox"
              disabled={holds}
              checked={same && !holds}
              onChange={(e) => match(e.target.checked)}
            />
            {t(
              "已核实输入、配置、要求和原答一致",
              "Same inputs, setup, requirements and evidence verified",
              "已核實輸入、設定、要求和原答一致",
              "입력·설정·요건·기존 답변 동일 확인",
              "入力・設定・要件・原回答が同一と確認",
            )}
          </label>
          <b data-rv-requests="">
            {job.slot ? "#" + job.slot : c.extra} ·{" "}
            {t(
              "待查字段 / 预计请求",
              "Fields / expected requests",
              "待查欄位 / 預計請求",
              "필드 / 예상 요청",
              "確認項目 / 予想リクエスト",
            )}{" "}
            · {same && !holds ? changed.length : items.length} / {noReplay ? 0 : requests || 2}
          </b>
          {(same && !holds ? changed : items).map((x) => (
            <span key={x.id}>
              #{itemNumbers.get(x.id)} {x.name ?? x.oldName} {x.object}
            </span>
          ))}
          {!!summary.result.length && (
            <>
              <label>
                {c.issue}
                <select
                  data-rv-priority=""
                  value={selected}
                  onChange={(e) => {
                    pick(e.target.value);
                    verify(false);
                  }}
                >
                  <option value="">—</option>
                  {issues.map((x) => (
                    <option key={x.issue} value={x.issue}>
                      #{index(x.at)} · {x.index + 1} · {c.statusLabels[x.status]}
                    </option>
                  ))}
                </select>
              </label>
              <div className={css.columns}>
                <label>
                  {c.issue}
                  <select
                    value={condition}
                    onChange={(e) => {
                      set(e.target.value as Check["condition"]);
                      verify(false);
                    }}
                  >
                    {Object.entries(c.condition).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {c.ask}
                  <select
                    data-rv-material=""
                    value={input ?? ""}
                    onChange={(e) => {
                      supply(e.target.value as Check["material"]);
                      verify(false);
                    }}
                  >
                    <option value="">—</option>
                    {inputs.map((k) => (
                      <option key={k} value={k}>
                        {c.supply[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                <input
                  type="checkbox"
                  data-rv-applicable=""
                  checked={ok}
                  onChange={(e) => verify(e.target.checked)}
                />
                {t(
                  "已查明归属，原要求和禁止项仍适用",
                  "Attribution confirmed. Requirements and restrictions still apply.",
                  "已查明歸屬，原要求和禁止項仍適用",
                  "귀속과 기존 요구·금지 조건을 확인했습니다.",
                  "帰属と元の要件・禁止事項の適用を確認しました。",
                )}
              </label>
              <small>
                {t(
                  "须核实来源和所有改动。仅传任务类别、阶段、检查项与所需资料类型。",
                  "Verify source and edits. Only task category, stage, check and input type follow.",
                  "須核實來源和改動。僅傳類別、階段、檢查項與資料類型。",
                  "출처와 수정을 확인하세요. 유형·단계·항목·자료 유형만 전달합니다.",
                  "出典と変更を確認。種類、段階、確認項目、資料種別のみ引き継ぎます。",
                )}
              </small>
              <button
                type="button"
                className="cc-primary"
                data-rv-pin=""
                disabled={!valid || listed}
                onClick={() => {
                  if (chosen && valid)
                    onChecklist([
                      ...checklist.filter((x) => x.task !== job.task || !x.material),
                      { task: job.task, stage: chosen.stage, condition, material: input },
                    ]);
                }}
              >
                {listed ? c.duplicate : c.addCheck}
              </button>
            </>
          )}
        </div>
      </details>
      {!!week.length && (
        <section className={ui.recap}>
          <strong>{c.period}</strong>
          {week.map(({ j, net, effect, flagged, group }, i) => (
            <div key={j.id}>
              #{i + 1} · {c.dayLabel(j.day)} · {range[group]} · {changes[effect]} · {net ?? "—"}{" "}
              {net !== undefined && t("秒", "s", "秒", "초", "秒")}
              {flagged && group !== "inside" && (
                <small>
                  {" "}
                  ·{" "}
                  {t(
                    "风险另记",
                    "Risk recorded separately",
                    "風險另記",
                    "위험 별도 기록",
                    "リスクは別途記録",
                  )}
                </small>
              )}
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
