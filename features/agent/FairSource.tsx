"use client";
import { useRef, useState, useLayoutEffect } from "react";
import { type Picked } from "./excerpt-scope";
import {
  type Grant,
  type Part,
  annotate,
  balance,
  canExclude,
  referenced,
  chain,
  cover,
  outline,
} from "./fair-compare";
import {
  binding,
  readTraceFile,
  originalFile,
  levels,
  notes,
  type Trace,
  type Level,
  type Note,
} from "./fair-source";
import type { Words } from "./fair-copy";
import type { FairSide } from "./fair-workflow";
import css from "./LocateDesk.module.css";
import ui from "./FairDesk.module.css";

type Props = {
  onRead: () => void;
  w: Words;
  side: FairSide;
  p: Picked;
  apply: (value: Grant) => void;
  cancel: () => void;
};
export function Binder({ w, side, p, apply, cancel, onRead }: Props) {
  const { t, c } = w;
  const file = originalFile(p);
  const [rows, setRows] = useState<Trace[]>([]),
    [chosen, select] = useState(-1),
    [busy, wait] = useState(false),
    [error, say] = useState(false);
  const [checked, confirm] = useState(false),
    [complete, all] = useState(false),
    [method, rule] = useState<Grant["method"]>("unknown");
  const ref = useRef<HTMLHeadingElement>(null),
    alert = useRef<HTMLParagraphElement>(null),
    generation = useRef(0);
  useLayoutEffect(() => {
    ref.current?.focus();
    const handle = generation;
    return () => {
      handle.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);
  const row = rows[chosen];
  function pick(n: number, rs = rows) {
    select(n);
    confirm(false);
    all(false);
    rule(rs[n]?.method ?? "unknown");
  }
  async function load(f: File, original = false) {
    onRead();
    const ticket = ++generation.current;
    wait(true);
    say(false);
    setRows([]);
    pick(-1);
    try {
      const data = await readTraceFile(f, original ? p.source : undefined);
      if (ticket !== generation.current) return;
      setRows(data);
      const exact = data.map((r, i) => (binding(r, p) === "exact" ? i : -1)).filter((i) => i >= 0);
      if (exact.length === 1) pick(exact[0], data);
    } catch {
      if (ticket === generation.current) say(true);
    } finally {
      if (ticket === generation.current) wait(false);
    }
  }
  const kind = row && binding(row, p);
  const collision =
    !!row && rows.some((v) => v !== row && v.reply === row.reply && !!row.reply && v.domain !== row.domain);
  return (
    <div className={css.panel} data-fi-binder={side}>
      <div className={css.line}>
        <h4 ref={ref} tabIndex={-1}>
          {c.f.base[side]} · {w.bind}
        </h4>
        <button type="button" className="cc-link" data-fi-cancel="" onClick={cancel}>
          {w.w.cancel}
        </button>
      </div>
      <small>
        {t(
          "授权本机读取请求记录，先预览再关联。重新关联会清除依赖原请求的比较和未保存的复判。",
          "Allow local inspection of requests. Preview first. Relinking resets dependent comparisons and unsaved reviews.",
          "授權本機預覽請求。重新關聯會清除相關比較和未儲存的複判。",
          "요청을 로컬에서 미리 봅니다. 재연결하면 관련 비교와 미저장 판정이 지워집니다.",
          "端末でリクエストを確認します。再関連付けで関連する比較と未保存の判定を消去します。",
        )}
      </small>
      <div className={css.line}>
        {file && (
          <button className="cc-button" type="button" data-fi-own="" onClick={() => void load(file, true)}>
            {t(
              "授权查看同一文件中的输入",
              "Inspect inputs in this file",
              "授權檢視同檔輸入",
              "이 파일의 입력 확인",
              "同じファイルの入力を許可",
            )}
          </button>
        )}
        <label className={ui.file}>
          {t(
            "选择请求或日志文件",
            "Select request or log",
            "選擇請求或記錄檔",
            "요청 또는 로그 선택",
            "リクエストやログを選択",
          )}
          <input
            type="file"
            data-fi-file=""
            accept=".txt,.json,.ndjson,.log,.jsonl"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
      </div>
      <small>{w.w.limits} · JSON / JSONL / TXT</small>
      {busy && <span role="status">…</span>}
      {error && (
        <p ref={alert} tabIndex={-1} role="alert">
          {w.invalid}
        </p>
      )}
      {rows.length > 0 && (
        <label>
          {w.bind} · {rows.length}
          <select value={chosen} data-fi-record="" onChange={(e) => pick(Number(e.target.value))}>
            <option value={-1}>{w.w.choose}</option>
            {rows.map((r, i) => (
              <option key={i} value={i} disabled={binding(r, p) === "conflict"}>
                #{i + 1} · {r.reply ?? c.unknown} · {r.branch} · {w.state[r.state]} ·{" "}
                {binding(r, p) === "conflict"
                  ? w.w.conflict
                  : binding(r, p) === "manual"
                    ? c.unknown
                    : c.result}
              </option>
            ))}
          </select>
        </label>
      )}
      {rows.length > 0 && !rows.some((r) => binding(r, p) !== "conflict") && (
        <strong role="alert">{w.gates.identity}</strong>
      )}
      {row && (
        <>
          <small>
            {w.w.task} · {row.task} · {c.f.model} · {row.model ?? c.unknown} · {w.metrics.requests} #
            {row.ordinal ?? "?"} ·{" "}
            {row.domain !== "[null,null,null]"
              ? JSON.parse(row.domain).filter(Boolean).join(" / ")
              : c.unknown}
          </small>
          {collision && <strong role="alert">{w.gates.collision}</strong>}
          {kind === "manual" && <strong>{w.gates.identity}</strong>}
          {levels.map((k) => (
            <div className={css.stack} key={k}>
              <strong>
                {w.stages[k]} · {row.layers[k]?.length ?? "—"}
              </strong>
              {row.layers[k]?.map((s, n) => (
                <div key={n} className={ui.piece} dir="auto">
                  <small>
                    #{n + 1} · {w.role[s.role]}
                  </small>
                  <div>{s.hidden ? "[…]" : s.text}</div>
                  {s.omitted && <strong>{w.gates.coverage}</strong>}
                </div>
              ))}
            </div>
          ))}
          <label>
            {t("选稿方式", "Selection rule", "選稿方式", "선택 방식", "選択方法")}
            <select
              data-fi-method=""
              value={method}
              onChange={(e) => {
                rule(e.target.value as Grant["method"]);
                confirm(false);
              }}
            >
              {(Object.keys(w.method) as Grant["method"][]).map((k) => (
                <option key={k} value={k}>
                  {w.method[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              data-fi-complete=""
              type="checkbox"
              checked={complete}
              onChange={(e) => all(e.target.checked)}
            />{" "}
            {t(
              "已核实本次全部尝试，包括失败",
              "All attempts accounted for, including failures",
              "已核實本次所有嘗試，包含失敗",
              "실패를 포함한 전체 시도 확인",
              "失敗を含む全試行を確認",
            )}
          </label>
          <label>
            <input
              data-fi-confirm=""
              type="checkbox"
              checked={checked}
              onChange={(e) => confirm(e.target.checked)}
            />{" "}
            {t(
              "核实这是生成该答卷的请求，允许比较同任务尝试",
              "This request produced the selected reply. Allow comparison with attempts at the same task.",
              "確認此請求產生了這份答卷，允許比較同任務嘗試",
              "응답을 생성한 요청임을 확인하고 같은 작업 시도 비교 허용",
              "この回答を生成したリクエストと確認し、同一課題の試行比較を許可",
            )}
          </label>
          <button
            className="cc-primary"
            type="button"
            disabled={!checked || kind === "conflict"}
            data-fi-link=""
            onClick={() =>
              apply({ rows, index: chosen, complete, method, manual: kind !== "exact", collision })
            }
          >
            {w.use}
          </button>
        </>
      )}
    </div>
  );
}
// Textarea selections count a CRLF as one code unit.
function rawOffset(text: string, pos: number) {
  let offset = 0;
  for (let i = 0; i < pos; i++) offset += text.startsWith("\r\n", offset) ? 2 : 1;
  return offset;
}
function Block({
  g,
  w,
  k,
  i,
  part,
  change,
}: {
  g: Grant;
  w: Words;
  k: Level;
  i: number;
  part: Part;
  change: (g: Grant) => void;
}) {
  const [exclude, allow] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    [error, say] = useState(false);
  const { t } = w,
    r = g.rows[g.index];
  const patch = (next: Trace) => change({ ...g, rows: g.rows.map((x) => (x === r ? next : x)) });
  const hide = () => {
    const e = input.current;
    if (!e) return;
    try {
      patch(
        cover(
          r,
          k,
          i,
          rawOffset(part.text, e.selectionStart),
          rawOffset(part.text, e.selectionEnd),
          exclude && canExclude(r.layers[k]!, part),
        ),
      );
      say(false);
    } catch {
      say(true);
      e.focus();
    }
  };
  return (
    <div className={ui.piece}>
      <label>
        {w.role[part.role]} · #{i + 1} ·{" "}
        {part.boundary >= 0 ? w.position + " " + (part.boundary + 1) : w.role[part.role]}
        {part.hidden ? (
          <span> […]</span>
        ) : (
          <textarea
            dir="auto"
            data-fi-block={i}
            ref={input}
            spellCheck={false}
            readOnly
            rows={Math.min(5, Math.max(2, part.text.split("\n").length))}
            value={part.text}
          />
        )}
      </label>
      <label>
        {t("内容性质", "Classification", "內容性質", "내용 분류", "内容の種類")}
        <select
          data-fi-note={i}
          value={part.note}
          disabled={
            !!part.masked ||
            part.hidden ||
            (["answer", "hint", "annotation", "subtotal"].includes(part.note) && !part.manualNote)
          }
          onChange={(e) => {
            allow(false);
            patch(annotate(r, k, i, e.target.value as Note));
          }}
        >
          {notes.map((a) => (
            <option key={a} value={a}>
              {w.note[a]}
            </option>
          ))}
        </select>
      </label>
      {!part.hidden && (
        <button className="cc-link" type="button" data-fi-mask={i} onClick={hide}>
          {t("遮盖选中文字", "Mask selected text", "遮蔽所選內容", "선택 부분 가리기", "選択部分を隠す")}
        </button>
      )}
      {part.note === "unrelated" && canExclude(r.layers[k]!, part) && (
        <label>
          <input
            type="checkbox"
            data-fi-exclude={i}
            checked={exclude}
            onChange={(e) => allow(e.target.checked)}
          />
          {t(
            "确认整段无关，遮盖后排除",
            "Exclude this unrelated passage after masking",
            "確認整段無關，遮蔽後排除",
            "관련 없는 구간으로 확인 후 제외",
            "無関係な箇所をマスク後に除外",
          )}
        </label>
      )}
      {part.note === "unrelated" && !part.masked && !canExclude(r.layers[k]!, part) && (
        <small>{w.note.subtotal}</small>
      )}
      {error && <small role="alert">{w.w.invalid}</small>}
      {(part.masked || part.omitted || part.hidden) && (
        <small>{part.excluded ? w.note.unrelated : w.gates.coverage}</small>
      )}
    </div>
  );
}
export function Review({
  g,
  w,
  change,
  reply,
}: {
  reply: string;
  g: Grant;
  w: Words;
  change: (g: Grant) => void;
}) {
  const { t, c } = w,
    r = g.rows[g.index],
    history = outline(g),
    past = chain(g),
    b = r.budget;
  const [level, pick] = useState<Level>(() => [...levels].reverse().find((k) => r.layers[k]) ?? "draft");
  const parts = r.layers[level] ?? [];
  const [count, more] = useState(6);
  return (
    <>
      <div className={ui.metrics} data-fi-counts="">
        {(Object.keys(w.metrics) as (keyof typeof w.metrics)[]).map((k) => (
          <span key={k}>
            <b>
              {history.lower && k === "requests" ? "≥" : ""}
              {history[k]}
            </b>{" "}
            {w.metrics[k]}
          </span>
        ))}
      </div>
      <small>
        {w.method[g.method]} · {w.state[r.state]} · #{r.ordinal ?? "?"}
        {r.edited ? " · " + w.note.edited : ""} {r.interrupted ? " · " + w.gates.failed : ""}
      </small>
      <details className={css.panel} data-fi-input="">
        <summary>
          {w.bind} · {parts.length}
        </summary>
        <div className={css.stack}>
          <label>
            {w.position}
            <select
              data-fi-layer=""
              value={level}
              onChange={(e) => {
                pick(e.target.value as Level);
                more(6);
              }}
            >
              {levels.map((k) => (
                <option key={k} value={k}>
                  {w.stages[k]} · {r.layers[k]?.length ?? "—"}
                </option>
              ))}
            </select>
          </label>
          {r.layers.draft &&
            r.layers.sent &&
            JSON.stringify(r.layers.draft) !== JSON.stringify(r.layers.sent) && (
              <strong>
                {w.note.edited} · {w.stages.draft} ≠ {w.stages.sent}
              </strong>
            )}
          {parts.length === 0 && <small>{c.missing}</small>}
          {referenced(parts, reply).map((ref, i) => (
            <small key={i}>
              {ref.quote} · {t("可能指向", "Possible reference", "可能指向", "참조 후보", "参照候補")}{" "}
              {ref.position ? "#" + ref.position : c.unknown}
            </small>
          ))}
          {parts.slice(0, count).map((part, i) => (
            <Block key={level + i} g={g} k={level} w={w} i={i} part={part} change={change} />
          ))}
          {count < parts.length && (
            <button className="cc-button" type="button" onClick={() => more((n) => n + 12)}>
              + {parts.length - count}
            </button>
          )}
          {past.missing && <strong>{w.gates.earlier}</strong>}
          {past.parents.map((p, i) => (
            <details key={i}>
              <summary>
                {t("上游轮次", "Ancestor", "上游輪次", "이전 요청", "祖先のターン")} #{i + 1} ·{" "}
                {p.ordinal ?? "?"}
              </summary>
              {levels.map((layer) =>
                p.layers[layer]?.map((s, n) => (
                  <p className={ui.piece} key={layer + n}>
                    {w.stages[layer]} · {w.role[s.role]} · {s.hidden ? "[…]" : s.text}
                  </p>
                )),
              )}
            </details>
          ))}
        </div>
      </details>
      <details data-fi-budget="" className={css.panel}>
        <summary>
          {w.budget.output} · {b.output ?? "—"}
        </summary>
        <dl className={ui.list}>
          {(Object.keys(w.budget) as (keyof typeof w.budget)[]).map((k) => (
            <div key={k}>
              <dt>{w.budget[k]}</dt>
              <dd>
                {typeof b[k] === "boolean" ? (b[k] ? w.yes : w.no) : (b[k] ?? "—")}{" "}
                {k === "output" &&
                  {
                    explicit: t("显式", "Explicit", "明確指定", "명시", "明示"),
                    default: t("默认", "Default", "預設", "기본", "既定"),
                    unknown: c.unknown,
                  }[b.source]}
              </dd>
            </div>
          ))}
          <div>
            <dt>{t("可用余额", "Remaining", "可用餘額", "남은 용량", "残り")}</dt>
            <dd>{balance(r) ?? "—"}</dd>
          </div>
        </dl>
        {past.changes.length > 0 && (
          <small>
            {t("相比上次", "Changed since prior attempt", "相較上次", "직전 대비", "前回からの変更")} ·{" "}
            {past.changes.map((k) => w.budget[k]).join(" / ")}
          </small>
        )}
        {past.updated && <strong>{w.gates.materials}</strong>}
      </details>
    </>
  );
}
