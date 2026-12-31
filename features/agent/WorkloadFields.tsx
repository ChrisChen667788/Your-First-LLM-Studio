import { useState } from "react";
import { costKeys, validTakeover, lastAttempt, owners, reasons, type Entry } from "./workload-records";
import type { Category } from "./workload-types";
import type { Words } from "./workload-copy";
import css from "./Continuation.module.css";
import { WorkloadTime } from "./WorkloadTime";

export function Pick<T extends string>({
  id,
  label,
  value,
  choices,
  change,
  disabled = false,
}: {
  id: string;
  label: string;
  value?: T;
  choices: Record<T, string>;
  change: (key: T | undefined) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <select
        data-use-field={id}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => change((e.target.value || undefined) as T | undefined)}
      >
        <option value="">—</option>
        {(Object.keys(choices) as T[]).map((k) => (
          <option key={k} value={k}>
            {choices[k]}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Amount({
  id,
  label,
  value,
  change,
  max = 604800,
  min = 0,
  integer = false,
}: {
  id: string;
  label: string;
  value?: number;
  change: (n?: number) => void;
  max?: number;
  min?: number;
  integer?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        data-use-amount={id}
        type="number"
        placeholder="—"
        min={min}
        max={max}
        step={integer ? 1 : "any"}
        value={value ?? ""}
        onChange={(e) => change(e.target.value === "" ? undefined : e.target.valueAsNumber)}
      />
    </label>
  );
}
export type Fields = { c: Words; j: Entry; patch: (q: Partial<Entry>) => void; cat: Category };
export function Before({ c, j, patch, locked }: { c: Words; j: Entry; patch: Fields["patch"]; locked: boolean }) {
  const t = c.t,
    b = j.before;
  const apply = (x: Entry["before"]) => patch({ before: { ...b, ...x } });
  return (
    <details className={css.box} data-use-before="">
      <summary>
        {t("开始前的条件", "Conditions before starting", "開始前條件", "시작 전 조건", "開始時の条件")}
      </summary>
      <small>
        {t(
          "先登记这些条件，再补结果。已有结果不能反推难度。",
          "Register these before the outcome. Difficulty is never inferred from results.",
          "先登記條件，再補結果。不可由結果反推難度。",
          "결과 전에 조건을 기록하세요. 결과로 난이도를 추측하지 않습니다.",
          "結果が出る前に記録します。結果から難度を推定しません。",
        )}
      </small>
      <fieldset className={css.columns} disabled={locked}>
        <Pick
          id="stage"
          label={t("阶段", "Stage", "階段", "단계", "段階")}
          value={b?.stage}
          choices={{
            draft: t("起草", "Draft", "起草", "초안", "下書き"),
            check: t("检查", "Check", "檢查", "검토", "確認"),
            final: t("定稿", "Finalize", "定稿", "최종", "確定"),
          }}
          change={(stage) => apply({ stage })}
        />
        <Pick
          id="privacy"
          label={c.reasons.privacy}
          value={b?.privacy === undefined ? undefined : b.privacy ? "yes" : "no"}
          choices={{ yes: c.yes, no: c.no }}
          change={(k) => apply({ privacy: k === undefined ? undefined : k === "yes" })}
        />
        <Amount
          id="gap"
          label={t("已知间隔", "Known gap", "已知間隔", "확인된 간격", "既知の間隔") + " (s)"}
          value={b?.gap}
          change={(gap) => apply({ gap })}
        />
        <Pick
          id="difficulty"
          label={t("预计难度", "Expected difficulty", "預估難度", "예상 난이도", "予想難度")}
          value={b?.difficulty}
          choices={{
            easy: t("简单", "Easy", "簡單", "쉬움", "簡単"),
            hard: t("复杂", "Complex", "複雜", "복잡", "複雑"),
          }}
          change={(difficulty) => apply({ difficulty })}
        />
      </fieldset>
    </details>
  );
}
export function Outcome({ c, j, patch, cat }: Fields) {
  const t = c.t;
  const models = {
    ...c.outcomes,
    planned: c.outcomes.planned + " · " + cat.planned,
    other: c.outcomes.other + (cat.original === cat.planned ? "" : " · " + cat.original),
  };
  const bool = { yes: c.yes, no: c.no };
  const binary = (key: "risk" | "late", label: string) => (
    <Pick
      id={key}
      label={label}
      value={j[key] === undefined ? undefined : j[key] ? "yes" : "no"}
      choices={bool}
      change={(k) => patch({ [key]: k === undefined ? undefined : k === "yes" })}
    />
  );
  return (
    <>
      <div className={css.columns}>
        <Pick
          id="result"
          label={c.result}
          value={j.result}
          choices={models}
          change={(k) =>
            patch({ result: k ?? "unknown", remaining: k === "unfinished" ? j.remaining : undefined })
          }
        />
        <Pick
          id="attempt"
          label={c.attempt}
          value={j.attempt}
          choices={c.attempts}
          change={(k) => patch({ attempt: k ?? "unknown", parts: k === "mixed" ? j.parts : undefined })}
        />
      </div>
      {j.attempt === "mixed" && (
        <fieldset className={css.box}>
          <legend>
            {t(
              "交付物归属，共用部分只算一次",
              "Credit each output once",
              "共用交付物僅計一次",
              "공동 결과물은 한 번만 집계",
              "共有成果物は一度だけ集計",
            )}
          </legend>
          {Array.from({ length: cat.parts }, (_, i) => (
            <label key={i}>
              {cat.labels?.[i] ?? i + 1}
              <select
                data-use-part={i}
                value={j.parts?.[i] ?? ""}
                onChange={(e) => {
                  const parts = Array.from({ length: cat.parts }, (_, k) => j.parts?.[k] ?? "");
                  parts[i] = e.target.value as (typeof owners)[number];
                  patch({ parts: parts as Entry["parts"] });
                }}
              >
                <option value="">—</option>
                {owners.map((k) => (
                  <option key={k} value={k}>
                    {k === "joint" ? c.route.mixed : models[k]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </fieldset>
      )}
      <details data-use-why="" className={css.box}>
        <summary>{c.why}</summary>
        <div className={css.columns}>
          <Pick
            id="reason"
            label={t("主因", "Main reason", "主因", "주된 이유", "主因")}
            value={j.reason}
            choices={c.reasons}
            change={(reason) => patch({ reason, secondary: undefined })}
          />
          <label>
            {t("次因", "Secondary reason", "次因", "보조 이유", "副因")}
            <select
              data-use-field="secondary"
              disabled={!j.reason || j.reason === "unknown"}
              value={j.secondary ?? ""}
              onChange={(e) => patch({ secondary: (e.target.value as Entry["secondary"]) || undefined })}
            >
              <option value="">—</option>
              {reasons
                .filter((k) => k !== j.reason && k !== "unknown")
                .map((k) => (
                  <option key={k} value={k}>
                    {c.reasons[k]}
                  </option>
                ))}
            </select>
          </label>
          <Pick
            id="eligibility"
            label={t("当时允许试用", "Eligible at the time", "當時可試用", "당시 시도 가능", "当時試用可能")}
            value={j.eligibility}
            choices={{ ...bool, unknown: c.unknown }}
            change={(eligibility) => patch({ eligibility })}
          />
          <Pick
            id="recurrence"
            label={t("发生频率", "Recurrence", "發生頻率", "발생 빈도", "発生頻度")}
            value={j.recurrence}
            choices={{
              once: t("一次性", "One-off", "一次性", "일회성", "一度のみ"),
              repeat: t("反复", "Recurring", "反覆", "반복", "繰り返し"),
              unknown: c.unknown,
            }}
            change={(recurrence) => patch({ recurrence })}
          />
          <Pick
            id="reuse"
            label={t(
              "采用了前一份内容吗",
              "Previous content reused",
              "沿用前一份內容",
              "이전 내용 재사용",
              "前の内容を再利用",
            )}
            value={j.reuse}
            choices={{
              full: t("全部", "All", "全部", "전체", "全部"),
              part: t("部分", "Some", "部分", "일부", "一部"),
              none: t("重做", "From scratch", "重做", "처음부터", "やり直し"),
            }}
            change={(reuse) => patch({ reuse })}
          />
          <Pick
            id="human"
            label={c.route.human}
            value={j.human}
            choices={{
              edit: t("修词", "Wording", "修詞", "표현 수정", "文言修正"),
              rewrite: t("实质改写", "Rewrite", "重寫", "재작성", "書き直し"),
              restart: t("从头制作", "Start over", "從頭製作", "새로 시작", "最初から"),
            }}
            change={(human) => patch({ human })}
          />
          {binary("late", t("已逾期", "Late", "已逾期", "기한 초과", "期限超過"))}
          {binary(
            "risk",
            t("发生禁止行为", "Veto condition occurred", "發生禁止行為", "금지 항목 발생", "禁止事項に該当"),
          )}
          <label>
            {t("共同中断代号", "Shared incident ID", "共同中斷代號", "공통 장애 ID", "共通障害 ID")}
            <input
              data-use-field="outage"
              maxLength={72}
              placeholder="outage-1"
              value={j.outage ?? ""}
              onChange={(e) => patch({ outage: e.target.value || undefined })}
            />
          </label>
        </div>
      </details>
    </>
  );
}
export function Effort({
  j,
  patch,
  c,
  locale,
  onValid,
}: Fields & { locale: string; onValid: (ok: boolean) => void }) {
  const t = c.t;
  const [source, choose] = useState(j.reference?.source),
    [base, set] = useState(j.reference?.seconds);
  return (
    <>
      <details className={css.box} data-use-costs="">
        <summary>
          {t(
            "实际投入与原做法",
            "Time spent and baseline",
            "實際投入與原做法",
            "실제 소요 및 기존 방식",
            "実際の所要時間と従来の方法",
          )}
        </summary>
        <small>
          {t(
            "按秒填不重叠的实际投入。无此项填 0，未知留空。交接不含跨设备空档。",
            "Use non-overlapping seconds. Enter 0 for none and leave unknowns empty. Exclude device gaps.",
            "按秒填不重疊的投入。無此項填 0，未知留空。交接不含跨裝置空檔。",
            "겹치지 않는 초 단위입니다. 없으면 0, 모르면 빈칸입니다. 장치 간 공백은 제외하세요.",
            "重ならない秒数を入力。なしは 0、不明は空欄。端末間の空白は除きます。",
          )}
        </small>
        <div className={css.columns}>
          {costKeys
            .filter((k) => !j.timing || (k !== "read" && k !== "wait"))
            .map((k) => (
              <Amount
                key={k}
                label={c.costs[k] + " (s)"}
                id={k}
                value={j.costs[k]}
                change={(n) =>
                  patch({ costs: { ...j.costs, [k]: n }, redoWeek: k === "redo" && !n ? undefined : j.redoWeek })
                }
              />
            ))}
          {(["start", "delivered"] as const).map((k) => (
            <Amount
              key={k}
              id={"takeover-" + k}
              label={
                (k === "start"
                  ? t(
                      "接管时距开工",
                      "Takeover since start",
                      "接管時距開工",
                      "작업 시작부터 인계까지",
                      "開始から引継ぎまで",
                    )
                  : t(
                      "交付时距开工",
                      "Delivery since start",
                      "交付時距開工",
                      "작업 시작부터 납품까지",
                      "開始から納品まで",
                    )) + " (s)"
              }
              value={j.takeover?.[k]}
              change={(v) => patch({ takeover: { ...j.takeover, [k]: v } })}
            />
          ))}
          {!validTakeover(j) && (
            <small role="alert">
              {t(
                "请核对接管与交付顺序。人工投入不能超过这段时间，未交付请清空交付时刻。",
                "Check the order and active time. Leave delivery empty for unfinished work.",
                "請核對接管與交付順序。人工投入不可超出此區間，未交付請清空交付時刻。",
                "순서와 실제 작업 시간을 확인하세요. 미완료인 경우 납품 시각을 지우세요.",
                "順序と実作業時間を確認。未完了の場合は納品時刻を空欄にしてください。",
              )}
            </small>
          )}
          {j.result === "unfinished" && (
            <Amount
              id="remaining"
              label={t("剩余上限", "Remaining upper bound", "剩餘上限", "잔여 상한", "残り上限") + " (s)"}
              value={j.remaining}
              change={(remaining) => patch({ remaining })}
            />
          )}
          {!!j.costs.redo && (
            <Pick
              id="redoWeek"
              label={t("返工发生于", "Reworked in", "返工發生於", "재작업 시점", "手戻り時期")}
              value={j.redoWeek === undefined ? undefined : j.redoWeek ? "next" : "same"}
              choices={{
                same: t("当周", "Same week", "當週", "같은 주", "同じ週"),
                next: t("次周", "Next week", "次週", "다음 주", "翌週"),
              }}
              change={(k) => patch({ redoWeek: k === undefined ? undefined : k === "next" ? 1 : 0 })}
            />
          )}
        </div>
        <small>
          {t(
            "参照须为同一工作从头完成的时间，不能用改回后的剩余用时。",
            "Compare the same job from scratch. Exclude partial restart times.",
            "基準須為從頭完成的時間，不可用改回後的剩餘時間。",
            "처음부터 끝까지 걸린 시간만 비교하세요. 전환 후 남은 시간은 제외합니다.",
            "最初から完了するまでを比較。切替後の残り時間は使いません。",
          )}
        </small>
        <Pick
          id="ref"
          label={t("原做法", "Reference", "原做法", "기존 방식", "従来の方法")}
          value={source}
          choices={{
            paired: t("同条件记录", "Matched record", "同條件紀錄", "동일 조건 기록", "同条件の記録"),
            estimate: t("本人估计", "Personal estimate", "本人估計", "본인 추정", "本人の推定"),
          }}
          change={(s) => {
            choose(s);
            patch({ reference: s && base !== undefined ? { source: s, seconds: base } : undefined });
          }}
        />
        <Amount
          id="reference"
          label={t("原做法用时", "Reference time", "原做法用時", "기존 시간", "従来の所要時間") + " (s)"}
          value={base}
          change={(n) => {
            set(n);
            patch({ reference: source && n !== undefined ? { source, seconds: n } : undefined });
          }}
        />
        {!!source !== (base !== undefined) && <small role="status">{c.unknown}</small>}
      </details>
      <WorkloadTime
        locale={locale}
        value={j.timing}
        onValid={onValid}
        onChange={(timing) =>
          patch({ timing, costs: timing ? { ...j.costs, read: undefined, wait: undefined } : j.costs })
        }
      />
    </>
  );
}
export function Evidence({ j, c, patch, onValid }: Fields & { onValid: (v: boolean) => void }) {
  const t = c.t;
  const [first, a] = useState(j.link?.first ?? ""),
    [second, b] = useState(j.link?.second ?? "");
  const event = lastAttempt(j);
  const validPair = (x: string, y: string) => x !== y && [x, y].every((v) => /^[a-zA-Z0-9_-]{1,72}$/.test(v));
  function apply(x: string, y: string, ok: boolean) {
    onValid((ok && validPair(x, y)) || (!x && !y));
    patch({ link: ok ? { first: x, second: y, confirmed: true } : undefined });
  }
  return (
    <details className={css.box}>
      <summary>
        {t(
          "跨设备与尝试记录",
          "Device handoff and attempts",
          "跨裝置與嘗試紀錄",
          "장치 인계와 시도",
          "端末の引継ぎと試行",
        )}
      </summary>
      <small>
        {t(
          "为这次交接的两个步骤分别填写唯一代号。只记先后，计一件交付。",
          "Give the two steps unique IDs for this handoff. One delivery, order only.",
          "為每次交接的兩個步驟各填唯一代號，只記順序。",
          "인계 단계별 고유 ID를 입력합니다. 한 건으로 순서만 기록합니다.",
          "引継ぎの各段階に固有の ID を入力。一件の順序のみ記録。",
        )}
      </small>
      {[first, second].map((v, i) => (
        <label key={i}>
          {i + 1}
          <input
            value={v}
            maxLength={72}
            placeholder={"job-01-step-" + (i + 1)}
            aria-invalid={!!(first && second && !validPair(first, second))}
            onChange={(e) => {
              const x = e.target.value;
              (i ? b : a)(x);
              apply(i ? first : x, i ? x : second, false);
            }}
          />
        </label>
      ))}
      <label>
        <input type="checkbox" checked={!!j.link} onChange={(e) => apply(first, second, e.target.checked)} />
        {t(
          "确认是同一工作的交接点",
          "Confirm the handoff for this job",
          "確認同一工作的交接點",
          "같은 작업의 인계점 확인",
          "同じ作業の引継ぎを確認",
        )}
      </label>
      {j.events?.map((e) => (
        <div key={e.id}>
          {e.id} · {c.outcomes[e.side]} ·{" "}
          {e.replay
            ? t("缓存重放", "Cached", "快取重播", "캐시 재생", "キャッシュ再生")
            : e.seconds === undefined
              ? c.unknown
              : e.seconds + " s"}
        </div>
      ))}
      {event && (
        <strong>
          {t(
            "最后一次计划内尝试",
            "Last planned attempt",
            "最後一次計畫內嘗試",
            "마지막 계획 시도",
            "最後の予定試行",
          )}{" "}
          · {event.id}
        </strong>
      )}
    </details>
  );
}
