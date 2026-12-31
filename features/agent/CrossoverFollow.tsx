import type { Check } from "./adoption-types";
import { WorkloadLauncher } from "./WorkloadLauncher";
import type { Exception } from "./workload-trial";
import { useEffect, useState } from "react";
import type { Week, Plan } from "./crossover-types";
import { plans, fmt, crossCopy } from "./crossover-copy";
import { drift } from "./crossover-decision";
import { snapshot, receiptKey, storage, recover, habits, type Receipt } from "./crossover-return";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";
type Props = {
  locale: string;
  week: Week;
  candidate: string;
  sample: boolean;
  scope?: string;
  exception?: Exception;
  onThird: (v: Plan, id: string, name: string, exception?: Exception, checks?: Check[]) => void;
};
export function CrossoverFollow({ locale, week: w, candidate, sample, scope, onThird, exception }: Props) {
  const c = crossCopy(locale),
    t = c.t;
  const [state, change] = useState<{ hash: string; receipt?: Receipt }>();
  const [failed, fail] = useState(false);
  const [pick, choose] = useState<Plan | "">("");
  const [confirm, mark] = useState(false);
  const [newName, rename] = useState("C");
  const [target, select] = useState(w.selected);
  const [values, set] = useState<Record<string, string>>({});
  const old = state?.receipt;
  const [checks, setChecks] = useState<Check[]>([]);
  const [carried, carry] = useState<Exception>();
  const [dependency, protect] = useState(false);
  useEffect(() => {
    let live = true;
    void receiptKey(w, candidate, scope)
      .then((hash) => {
        if (!live) return;
        const raw = sample ? null : localStorage.getItem(storage(hash));
        change({ hash, receipt: raw ? recover(raw, hash, w) : undefined });
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [sample, w, candidate, scope]);
  async function save(remove = false) {
    if (!state || (!remove && (!pick || !confirm))) return;
    try {
      const next = remove ? undefined : snapshot(w, pick as Plan, state.hash);
      if (!sample) {
        if (next) next.journalId = crypto.randomUUID();
        await navigator.locks.request(storage(state.hash), () => {
          const raw = localStorage.getItem(storage(state.hash));
          if ((raw ?? undefined) !== JSON.stringify(old)) throw Error("changed");
          if (remove && localStorage.getItem(storage(state.hash) + ":journal") !== null) {
            protect(true);
            throw Error("dependency");
          }
          if (next) localStorage.setItem(storage(state.hash), JSON.stringify(next));
          else localStorage.removeItem(storage(state.hash));
        });
      }
      protect(false);
      carry(undefined);
      setChecks([]);
      change({ hash: state.hash, receipt: next });
      fail(false);
      mark(false);
      choose("");
      set({});
    } catch {
      fail(true);
    }
  }
  const base = old?.categories;
  const adjusted = w.tasks.map((task, i) => ({
    ...task,
    frequency: task.frequency.map((v) => v) as [number, number],
    index: i,
  }));
  const changed = adjusted.map(({ index: i, frequency }) => {
    const x = values["use" + i];
    return { frequency: x && /^\d{1,7}$/.test(x) ? ([Number(x), Number(x)] as [number, number]) : frequency };
  });
  const previous = base && habits(w, base),
    now = habits(w, changed);
  function actual(key: string, label: string, forecast?: [number, number], integer = true) {
    const v = values[key] ?? "";
    const valid = integer ? /^\d{1,7}$/.test(v) : /^\d{1,7}(\.\d+)?$/.test(v);
    return (
      <label key={key}>
        {label} · {fmt(forecast, locale)}
        <input
          type="text"
          inputMode={integer ? "numeric" : "decimal"}
          data-actual={key}
          maxLength={13}
          value={v}
          aria-invalid={!!v && !valid}
          onChange={(e) => set({ ...values, [key]: e.target.value })}
        />
        {valid && (
          <small>
            {t("实际减预计", "Actual minus forecast", "實際減預計", "실제 − 예상", "実績 − 予測")} ·{" "}
            {fmt(drift(forecast, Number(v)), locale)}
          </small>
        )}
      </label>
    );
  }
  return (
    <section className={css.study} data-cross-review="">
      <h3>{c.steps[3]}</h3>
      <small>
        {sample
          ? c.sample +
            " · " +
            t("只在本次演练内保留", "Session only", "僅本次演練保留", "연습 중에만 유지", "今回の演習のみ")
          : t(
              "只在本机保存本人确认的分工与预计数量，不保存任务名称和原文。再次输入相同类别、要求和配置即可核对。",
              "Save confirmed assignments and estimates here, without names or text. Re-enter matching categories, requirements and setups to review.",
              "只在本機儲存本人確認的分工與預計數量，不存名稱或原文。以相同分類、要求與設定核對。",
              "확인한 분담과 예측만 기기에 저장합니다. 이름과 원문은 제외합니다. 같은 분류, 조건, 설정으로 대조하세요.",
              "確認した分担と予測だけを端末に保存。名称と本文は含めません。同じ分類、要件、構成で確認できます。",
            )}
      </small>
      <WorkloadLauncher
        key={old ? old.binding + old.plan : "demo"}
        locale={locale}
        week={w}
        candidate={candidate}
        receipt={old}
        sample={sample}
        exception={exception}
        onCarry={carry}
        checklist={checks}
        onChecklist={setChecks}
      />
      {dependency && (
        <p role="alert">
          {t(
            "先在实际使用记录的本机资料页清除关联记录，再删除分工。",
            "Clear linked entries under Local data before deleting this assignment.",
            "請先在本機資料清除關聯紀錄再刪除分工。",
            "먼저 로컬 자료에서 연관 기록을 지우세요.",
            "端末の記録から関連記録を先に削除してください。",
          )}
        </p>
      )}
      {failed && !dependency && (
        <p role="alert">
          {t(
            "无法核对本机记录，请重新打开检查。",
            "Reopen to verify local data.",
            "無法核對本機紀錄，請重新開啟。",
            "다시 열어 로컬 기록을 확인하세요.",
            "開き直して端末の記録を確認してください。",
          )}
        </p>
      )}
      {!old ? (
        <fieldset className={css.box}>
          <legend>
            {t(
              "实际采用的方案",
              "What you actually used",
              "實際採用的方案",
              "실제로 사용한 방안",
              "実際に採用した案",
            )}
          </legend>
          <select
            aria-label={c.steps[3]}
            data-adopt=""
            value={pick}
            onChange={(e) => {
              choose(e.target.value as Plan);
              mark(false);
            }}
          >
            <option value="">—</option>
            {plans
              .filter(
                (k) =>
                  !(w.partialOnly && k === "all") && !(k === "some" && !w.partialOnly && w.tasks.length === 1),
              )
              .map((k) => (
                <option key={k} value={k}>
                  {c.plan[k]}
                </option>
              ))}
          </select>
          <label>
            <input
              type="checkbox"
              data-adopt-check=""
              checked={confirm}
              onChange={(e) => mark(e.target.checked)}
            />
            {sample
              ? c.sample
              : t(
                  "我已按这一分工使用",
                  "I used this setup",
                  "我已按此分工使用",
                  "실제 사용 확인",
                  "この分担で使用しました",
                )}
          </label>
          <button
            className="cc-button"
            type="button"
            data-adopt-save=""
            disabled={!state || !pick || !confirm}
            onClick={() => void save()}
          >
            {t("确认分工", "Confirm assignment", "確認分工", "분담 확인", "分担を確認")}
          </button>
        </fieldset>
      ) : (
        <>
          <div className={ui.feature} data-saved-plan={old.plan}>
            <strong>{c.plan[old.plan]}</strong>
            <p>
              {t(
                "仅改变频次，其他输入保持不变",
                "Vary only the workload",
                "僅改變頻次，其他輸入不變",
                "빈도만 변경",
                "頻度のみ変更",
              )}{" "}
              · {previous && c.plan[previous.choice]} → {c.plan[now.choice]}
            </p>
            <button className="cc-link" type="button" data-adopt-remove="" onClick={() => void save(true)}>
              {t("删除这份记录", "Delete record", "刪除此紀錄", "기록 삭제", "記録を削除")}
            </button>
          </div>
          <details className={css.box} data-week-audit="">
            <summary>
              {t(
                "一周后核对实际使用",
                "Check after one week",
                "一週後核對實際使用",
                "일주일 후 확인",
                "1 週間後に確認",
              )}
            </summary>
            <p>
              {t(
                "填实际数，保留原预测。频次留空按当前清单试算。",
                "Enter actuals without overwriting forecasts. Empty counts use the current list.",
                "填入實際數，保留原預測。頻次留空則採用目前清單。",
                "예측을 유지합니다. 빈 횟수는 현재 목록을 사용합니다.",
                "予測は保持します。空欄の頻度は現在の一覧で試算します。",
              )}
            </p>
            {w.tasks.map((task, i) => (
              <div className={css.columns} key={task.id}>
                {actual("use" + i, task.name, old.categories[i].frequency)}
                {actual("fix" + i, task.name + " · " + c.reviews, old.categories[i].corrections)}
              </div>
            ))}
            {actual("late", c.late, old.late === undefined ? undefined : [old.late, old.late])}
            {actual("switch", c.count, old.switches === undefined ? undefined : [old.switches, old.switches])}
            {actual("over", c.extra + " (s)", old.extra, false)}
          </details>
          {!w.partialOnly && (
            <fieldset className={css.box}>
              <legend>
                {t(
                  "只替换一类，重新核对切换成本",
                  "Try a third model for one category. Recheck switching costs.",
                  "只替換一類，重新核對切換成本",
                  "한 유형만 바꾸고 전환 비용 재확인",
                  "一分類だけ変更し、切替コストを再確認",
                )}
              </legend>
              <label>
                {c.candidate}
                <input
                  data-third-name=""
                  value={newName}
                  maxLength={120}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                {c.scope}
                {carried?.task === target && (
                  <small>
                    {t(
                      "将沿用已选条件和限制，重新核对结果。",
                      "Reuse the selected conditions only. Check results again.",
                      "僅沿用已選條件，重新核對結果。",
                      "선택한 조건만 재사용하고 결과는 다시 확인합니다.",
                      "選択条件だけを引き継ぎ、結果を再確認します。",
                    )}
                  </small>
                )}
                <select data-third-task="" value={target} onChange={(e) => select(e.target.value)}>
                  {w.tasks.map((task) => (
                    <option key={task.id} value={task.id} disabled={task.fixed}>
                      {task.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="cc-primary"
                data-third=""
                disabled={
                  !newName.trim() ||
                  candidate === newName.trim() ||
                  w.tasks.some((x) => x.baseline === newName.trim()) ||
                  !w.tasks.some((x) => x.id === target && !x.fixed)
                }
                onClick={() =>
                  onThird(
                    old.plan,
                    target,
                    newName.trim(),
                    carried?.task === target ? carried : undefined,
                    sample ? [] : checks.filter((x) => x.task === target),
                  )
                }
              >
                {c.newVersion}
              </button>
            </fieldset>
          )}
        </>
      )}
    </section>
  );
}
