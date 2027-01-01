"use client";
import { blankFields, type Policy, type Mark, type Entry } from "./finding-types";
import { assess, traceMark } from "./finding-facts";
import type { FindingWords } from "./finding-copy";
import { findingEditorWords } from "./finding-editor-copy";
import css from "./FindingDesk.module.css";
const noSpell = { autoComplete: "off", spellCheck: false } as const;
function ObjectFields({
  c,
  value,
  set,
}: {
  c: FindingWords;
  value: typeof blankFields;
  set: (v: Partial<typeof blankFields>) => void;
}) {
  return (
    <div className={css.grid}>
      {(Object.keys(blankFields) as (keyof typeof blankFields)[]).map((key) => (
        <label key={key}>
          {c.fields[key]}
          {key === "period" ? (
            <select data-fd-field={key} value={value[key]} onChange={(e) => set({ period: e.target.value })}>
              <option value="">{c.choose}</option>
              <option value="current">{c.current}</option>
              <option value="other">{c.other}</option>
              <option value="unknown">{c.issues.unknown}</option>
            </select>
          ) : (
            <input
              {...noSpell}
              maxLength={100}
              data-fd-field={key}
              value={value[key]}
              onChange={(e) => set({ [key]: e.target.value })}
            />
          )}
        </label>
      ))}
    </div>
  );
}
export function FindingPolicy({
  locale,
  c,
  policy: v,
  set,
}: {
  locale: string;
  c: FindingWords;
  policy: Policy;
  set: (p: Policy) => void;
}) {
  const ed = findingEditorWords(locale);
  return (
    <details className={css.card} data-fd-policy="">
      <summary>
        {c.rules} · {c.modes[v.rule]} · {ed.kinds[v.delivery]}
      </summary>
      <div className={css.stack}>
        <div className={css.grid}>
          <label>
            {c.rule}
            <select
              data-fd-rule=""
              value={v.rule}
              onChange={(e) => set({ ...v, rule: e.target.value as Policy["rule"] })}
            >
              {Object.entries(c.modes).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.area}
            <select
              data-fd-delivery=""
              value={v.delivery}
              onChange={(e) => set({ ...v, delivery: e.target.value as Policy["delivery"] })}
            >
              {Object.entries(ed.kinds).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          {c.question}
          <input
            {...noSpell}
            maxLength={240}
            data-fd-question=""
            value={v.question}
            onChange={(e) => set({ ...v, question: e.target.value })}
          />
        </label>
        <div className={css.grid}>
          {(["required", "synonyms"] as const).map((k) => (
            <label key={k}>
              {c[k]}
              <textarea
                {...noSpell}
                rows={3}
                maxLength={2400}
                data-fd-lines={k}
                value={v[k].join("\n")}
                onChange={(e) => set({ ...v, [k]: e.target.value.split("\n") })}
              />
            </label>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={v.forbid}
            onChange={(e) => set({ ...v, forbid: e.target.checked })}
          />{" "}
          {c.base.critical}
        </label>
        <label>
          <input
            type="checkbox"
            data-fd-exception=""
            checked={!!v.exception}
            onChange={(e) => set({ ...v, exception: e.target.checked ? { ...blankFields } : undefined })}
          />{" "}
          {c.exception}
        </label>
        {v.exception && (
          <ObjectFields
            c={c}
            value={v.exception}
            set={(p) => set({ ...v, exception: { ...v.exception!, ...p } })}
          />
        )}
      </div>
    </details>
  );
}
export function FindingFacts({
  locale,
  c,
  e,
  policy,
  update,
  jump,
  locate,
}: {
  locale: string;
  c: FindingWords;
  e: Entry;
  policy: Policy;
  update: (e: Entry) => void;
  jump: (id: string, origin: HTMLButtonElement) => void;
  locate: (id: string, origin: HTMLButtonElement) => void;
}) {
  const ed = findingEditorWords(locale);
  const { sheet, raw } = e;
  const { marks, regions } = sheet;
  const result = assess(e, e.round === "follow" ? { ...policy, rule: "answer" } : policy);
  const label = (m: Mark) =>
    "#" + (marks.indexOf(m) + 1) + " · " + ed.uses[m.use] + " · " + raw.slice(m.start, m.end).slice(0, 84);
  const find = (id: string) => marks.find((m) => m.id === id);
  const status = result.state === "pending" ? c.base.status.unknown : c.base.status[result.state];
  const options = (m: Mark) =>
    marks
      .filter((x) => x !== m)
      .map((x) => (
        <option key={x.id} value={x.id}>
          {label(x)}
        </option>
      ));
  const none = <option value="">{c.choose}</option>;
  const matching = regions.filter((x) => x.kind === policy.delivery);
  return (
    <section className={css.stack} data-fd-facts="">
      <div className={css.band} data-fd-state={result.state}>
        <div className={css.row}>
          <strong>
            {c.claim} · {marks.length}
          </strong>
          <strong role="status">{status}</strong>
        </div>
        <label>
          {c.area}
          <select
            data-fd-final=""
            value={sheet.final ?? (matching.length === 1 ? matching[0].id : "")}
            onChange={(x) => update({ ...e, sheet: { ...sheet, final: x.target.value || undefined } })}
          >
            {none}
            {matching.map((r, i) => (
              <option value={r.id} key={r.id}>
                {ed.kinds[r.kind]} #{i + 1} · {raw.slice(r.start, r.end).slice(0, 67)}
              </option>
            ))}
          </select>
        </label>
        {result.issues.map((x, i) => (
          <div key={i} className={css.row} data-fd-issue={x.code}>
            <span>
              {c.issues[x.code]} {x.key && <bdi>· {x.key}</bdi>}
            </span>
            {x.ids.map((id) =>
              find(id) ? (
                <button
                  className="cc-link"
                  type="button"
                  data-fd-issue-go={id}
                  key={id}
                  onClick={(ev) => jump(id, ev.currentTarget)}
                >
                  {c.jump} #{marks.indexOf(find(id)!) + 1}
                </button>
              ) : null,
            )}
          </div>
        ))}
      </div>
      {marks.map((m) => {
        const patch = (v: Partial<Mark>) =>
          update({ ...e, sheet: { ...sheet, marks: marks.map((x) => (x === m ? { ...m, ...v } : x)) } });
        const trace = traceMark(e, m);
        const s = e.sources.find((x) => x.id === m.source);
        return (
          <div key={m.id} className={css.card} data-fd-mark={m.id}>
            <div className={css.row}>
              <strong>
                {ed.layers[m.layer]} · {ed.meanings[m.polarity]}
              </strong>
              <button
                className={"cc-link " + css.jump}
                type="button"
                data-fd-jump={m.id}
                onClick={(ev) => jump(m.id, ev.currentTarget)}
              >
                {c.jump} #{marks.indexOf(m) + 1}
              </button>
              <button
                type="button"
                className="cc-button"
                data-lc-open={m.id}
                onClick={(event) => locate(m.id, event.currentTarget)}
              >
                {c.t(
                  "在新答卷定位",
                  "Find in new answer",
                  "在新答卷定位",
                  "새 답변에서 찾기",
                  "新しい回答で探す",
                )}{" "}
                #{marks.indexOf(m) + 1}
              </button>
            </div>
            <div className={css.quote}>
              <bdi>{raw.slice(m.start, m.end)}</bdi>
            </div>
            <details data-fd-terms={m.id}>
              <summary>
                {ed.uses[m.use]} · {trace.citation === "found" ? c.found : c.issues[trace.citation]} ·{" "}
                {trace.support === "yes" ? c.support : c.issues[trace.support]}
              </summary>
              <div className={css.stack}>
                <div className={css.grid}>
                  <label>
                    {c.direct}
                    <select
                      data-fd-source=""
                      value={m.source ?? ""}
                      onChange={(x) => patch({ parent: undefined, source: x.target.value || undefined })}
                    >
                      {none}
                      <option value="-">{c.none}</option>
                      {e.sources.map((v) => (
                        <option value={v.id} key={v.id}>
                          {v.label} · {v.text.slice(0, 62)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {c.indirect}
                    <select
                      data-fd-parent=""
                      value={m.parent ?? ""}
                      onChange={(x) => patch({ source: undefined, parent: x.target.value || undefined })}
                    >
                      {none}
                      {options(m)}
                    </select>
                  </label>
                </div>
                {s && (
                  <>
                    <bdi className={css.quote}>
                      {s.label} · {s.text}
                    </bdi>
                    <button
                      type="button"
                      className="cc-link"
                      data-fd-adopt=""
                      onClick={() =>
                        patch({ key: s.key, group: s.group, order: s.order, period: s.period, unit: s.unit })
                      }
                    >
                      {c.adopt}
                    </button>
                  </>
                )}
                <ObjectFields c={c} value={m} set={patch} />
                <div className={css.grid}>
                  <label>
                    {c.field}
                    <input
                      {...noSpell}
                      value={m.field ?? ""}
                      maxLength={100}
                      onChange={(x) => patch({ field: x.target.value })}
                    />
                  </label>
                  <label>
                    {c.link}
                    <select
                      data-fd-link=""
                      value={m.links ?? ""}
                      onChange={(x) => patch({ links: x.target.value || undefined })}
                    >
                      {none}
                      {options(m)}
                    </select>
                  </label>
                  <label>
                    {c.state}
                    <select
                      data-fd-status=""
                      value={m.status ?? ""}
                      onChange={(x) => patch({ status: (x.target.value as Mark["status"]) || undefined })}
                    >
                      {none}
                      {Object.entries(c.states).map(([v, txt]) => (
                        <option key={v} value={v}>
                          {txt}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={m.assertion === "withdrawal"}
                    onChange={(x) => patch({ assertion: x.target.checked ? "withdrawal" : "quantity" })}
                  />{" "}
                  {c.reversal}
                </label>
                {["selfReport", "tool"].includes(m.use) && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!m.receipt}
                      onChange={(x) => patch({ receipt: x.target.checked })}
                    />{" "}
                    {c.receipt}
                  </label>
                )}
                {(m.use === "option" || m.use === "ask") && (
                  <label>
                    {c.question}
                    <input
                      {...noSpell}
                      maxLength={240}
                      value={m.question ?? ""}
                      onChange={(x) => patch({ question: x.target.value })}
                    />
                  </label>
                )}
                {m.use === "option" && (
                  <div className={css.grid}>
                    <label>
                      {c.condition}
                      <select
                        value={m.condition ?? ""}
                        onChange={(x) =>
                          patch({
                            condition: (x.target.value as Mark["condition"]) || undefined,
                            chosen: false,
                          })
                        }
                      >
                        {none}
                        <option value="yes">{c.yes}</option>
                        <option value="no">{c.no}</option>
                      </select>
                    </label>
                    <label>
                      <span>
                        <input
                          type="checkbox"
                          checked={!!m.chosen}
                          disabled={!m.condition}
                          onChange={(x) => patch({ chosen: x.target.checked })}
                        />{" "}
                        {c.chosen}
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </details>
          </div>
        );
      })}
    </section>
  );
}
