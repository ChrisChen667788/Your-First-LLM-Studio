"use client";
import { useState, useRef, useMemo, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { timingDigest } from "./portable-client-clock";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { reviewText } from "./recheck-text";
import { RecheckRecord, Conditions } from "./RecheckRecord";
import { RecheckCarry } from "./RecheckCarry";
import { RecheckRules } from "./RecheckRules";
import { ReconcileDesk } from "./ReconcileDesk";
import { LineageDesk } from "./LineageDesk";
import { HandoverDesk } from "./HandoverDesk";
import { RecheckTime } from "./RecheckTime";
import { gradePair } from "./recheck-rules";
import { policyIssue, configComparison, readProfile, translated, type Alias } from "./recheck-config";
import {
  reviewSource,
  progressOf,
  readReviewFile,
  sides,
  reviewNeeds,
  type Loaded,
  type Inputs,
  type Side,
} from "./recheck-review";
import css from "./Recheck.module.css";
import pane from "./PortableReview.module.css";

type Change = { side: Side; entry: Loaded; config: boolean };
export function RecheckDesk() {
  const c = reviewText(useInterfaceText());
  const [open, show] = useState(false);
  return (
    <details
      className={css.root}
      data-recheck=""
      onToggle={(e) => {
        if (e.target === e.currentTarget) show(e.currentTarget.open);
      }}
    >
      <summary>{c.title}</summary>
      {open && <Workspace />}
    </details>
  );
}
function Workspace() {
  const t = useInterfaceText(),
    c = reviewText(t);
  const [inputs, set] = useState<Inputs>({}),
    [previous, remember] = useState<Inputs>(),
    [pending, preview] = useState<Change>();
  const [aliases, map] = useState<Alias[]>([]),
    [same, confirm] = useState(false),
    [rules, apply] = useState("");
  const [times, setTimes] = useState<Partial<Record<Side, number>>>({});
  const [phase, notice] = useState<
    "loading" | "invalid" | "confirmed" | "cleared" | "preview" | "cancel" | "blocked"
  >();
  const [revision, bump] = useState(0);
  const file = useRef<HTMLInputElement>(null),
    slot = useRef<{ side: Side; config: boolean }>({ side: "A", config: false });
  const ticket = useRef(0),
    status = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(status);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const { A, B } = inputs;
  const diff = useMemo(
    () => configComparison({ A: A?.profile ?? undefined, B: B?.profile ?? undefined }, aliases),
    [A, B, aliases],
  );
  const pair = useMemo(() => translated(inputs, diff.links), [inputs, diff]);
  const fair = !!(
    A &&
    B &&
    A.digest !== B.digest &&
    !A.trace.problem &&
    !B.trace.problem &&
    same &&
    diff.valid &&
    (!diff.links.length || pair.B !== B)
  );
  const grades = useMemo(() => gradePair(pair, rules), [pair, rules]);
  const needs = reviewNeeds(inputs, grades, times, fair);
  const has = !!(A || B);
  function update(next: Inputs, undo = false, clear = false) {
    ticket.current++;
    remember(undo || clear ? undefined : inputs);
    set(next);
    map([]);
    confirm(false);
    preview(undefined);
    if (clear) {
      apply("");
      setTimes({});
    } else
      setTimes((old) =>
        Object.fromEntries(
          sides.filter((s) => next[s] && next[s]?.digest === inputs[s]?.digest).map((s) => [s, old[s]]),
        ),
      );
    bump((v) => v + 1);
    notice(clear ? "cleared" : "confirmed");
    focus();
  }
  function choose(side: Side, config: boolean) {
    slot.current = { side, config };
    file.current?.click();
  }
  async function load(selected: File, { side, config }: { side: Side; config: boolean }) {
    const n = ++ticket.current;
    notice("loading");
    preview(undefined);
    try {
      const raw = await readReviewFile(selected);
      if (n !== ticket.current) return;
      const current = inputs[side];
      if (config && !current) throw Error();
      let entry: Loaded;
      if (config && current) {
        const profile = readProfile(raw.replace(/^\uFEFF/, ""));
        entry = {
          ...current,
          profile,
          policyIssue: policyIssue(current.trace, profile),
          requestDigest: await timingDigest(raw),
        };
      } else entry = await reviewSource(raw);
      if (n !== ticket.current) return;
      if (current) {
        preview({ side, entry, config });
        notice("preview");
        focus();
      } else update({ ...inputs, [side]: entry });
    } catch {
      if (n === ticket.current) {
        notice(config ? "blocked" : "invalid");
        focus();
      }
    }
  }
  const mark = (entry: Loaded) =>
    entry.trace.problem
      ? c.problem[entry.trace.problem]
      : c.phase[progressOf(entry.trace)] + " · " + c.calls + " " + entry.trace.calls.length;
  function cancel() {
    ticket.current++;
    preview(undefined);
    notice("cancel");
    focus();
  }
  function toggle(link: Alias) {
    map(diff.links.includes(link) ? diff.links.filter((v) => v !== link) : [...diff.links, link]);
    bump((v) => v + 1);
  }
  const prev = pending && inputs[pending.side];
  return (
    <div data-review-workspace="">
      <ReconcileDesk />
      <p>
        {t(
          "选择响应或多轮消息，先查调用卡在哪一步。每份最多 128 KiB。仅读取本机文件，不会执行工具。",
          "Open a reply or message history to locate a stalled call. Up to 128 KiB per file. Local reading only. No tools run.",
          "選取回應或多輪訊息，找出停在哪一步。每份最多 128 KiB。僅在本機讀取，不執行工具。",
          "응답이나 대화 파일에서 호출이 멈춘 단계를 확인하세요. 파일당 최대 128 KiB. 로컬에서 읽으며 도구를 실행하지 않습니다.",
          "応答や会話履歴から停止箇所を確認します。各 128 KiB まで。ローカルで読み取り、ツールは実行しません。",
        )}
      </p>
      {has && (
        <p>
          {t(
            "收起本栏会清空本次复核。下次可用原文件和判据重新打开。",
            "Closing this section clears the review. Keep the files and rules to reopen it.",
            "收合本欄將清空本次核對。請保留原檔與判準以便重開。",
            "이 영역을 닫으면 검토가 지워집니다. 다시 열려면 원본과 규칙을 보관하세요.",
            "ここを閉じると確認内容が消えます。再開するには元のファイルとルールを保管してください。",
          )}
        </p>
      )}
      <input
        type="file"
        hidden
        ref={file}
        data-review-file=""
        onChange={(e) => {
          const selection = e.target.files?.[0];
          e.target.value = "";
          if (selection) void load(selection, slot.current);
        }}
      />
      <div className={css.pair} data-single={!!A !== !!B}>
        {sides.map((side) => (
          <RecheckRecord
            key={side + (inputs[side]?.digest ?? "")}
            side={side}
            source={inputs[side]}
            pick={(config) => choose(side, config)}
            remove={() => {
              const next = { ...inputs };
              delete next[side];
              update(next);
            }}
          />
        ))}
      </div>
      <div
        role="status"
        aria-busy={phase === "loading"}
        data-review-status={phase}
        ref={status}
        tabIndex={-1}
        className={css.status}
      >
        {phase && c[phase]}
        {pending && prev && (
          <>
            <p>
              <bdi>{pending.side}</bdi> ·{" "}
              {pending.config
                ? c.field.tool +
                  " " +
                  (prev.profile?.tools.length ?? "—") +
                  " → " +
                  pending.entry.profile?.tools.length +
                  " · " +
                  c.choice[pending.entry.profile!.choice]
                : mark(prev) + " → " + mark(pending.entry)}
            </p>
            {!pending.config && (
              <p data-review-change="">
                {prev.digest === pending.entry.digest
                  ? t("同一份内容", "Identical content", "相同內容", "내용이 같습니다", "同じ内容です")
                  : t(
                      "文件内容有变化",
                      "File contents changed",
                      "檔案內容有變更",
                      "파일 내용이 다릅니다",
                      "ファイルの内容が異なります",
                    )}
                {prev.trace.model !== pending.entry.trace.model &&
                  " · " +
                    t(
                      "模型标识有变化",
                      "Model ID changed",
                      "模型識別碼有變更",
                      "모델 ID가 다릅니다",
                      "モデル ID が異なります",
                    )}
                {prev.trace.kind !== pending.entry.trace.kind &&
                  " · " +
                    t("协议有变化", "Protocol changed", "協定有變更", "프로토콜이 다릅니다", "形式が異なります")}
              </p>
            )}
            {pending.config && (
              <p>
                {t(
                  "请确认这是该次调用的原请求。",
                  "Confirm this request belongs to the call.",
                  "請確認這是該次呼叫的原請求。",
                  "해당 호출의 원본 요청인지 확인하세요.",
                  "この呼び出しの元リクエストか確認してください。",
                )}
              </p>
            )}
          </>
        )}
      </div>
      <div className={css.buttons}>
        {pending && (
          <button
            type="button"
            className="analysis-action"
            data-review-apply=""
            onClick={() => update({ ...inputs, [pending.side]: pending.entry })}
          >
            {c.apply} {pending.side}
          </button>
        )}
        {(pending || phase === "loading") && (
          <button className="analysis-action" type="button" data-review-cancel="" onClick={cancel}>
            {c.cancel}
          </button>
        )}
        {previous && (
          <button
            className="analysis-action"
            type="button"
            data-review-undo=""
            onClick={() => update(previous, true)}
          >
            {c.undo}
          </button>
        )}
        {(has || previous || rules || pending) && (
          <button
            type="button"
            className="analysis-action"
            data-review-clear=""
            onClick={() => update({}, false, true)}
          >
            {c.clear}
          </button>
        )}
      </div>
      {A && B && <Conditions comparison={diff} same={same} confirm={confirm} toggle={toggle} fair={fair} />}
      {has && (
        <>
          <LineageDesk inputs={inputs} fair={fair}>
            <HandoverDesk inputs={inputs} same={same} fair={fair} links={diff.links} rules={rules} />
          </LineageDesk>
          <RecheckRules
            pair={pair}
            rules={rules}
            onRules={(value) => {
              apply(value);
              bump((n) => n + 1);
            }}
            comparable={fair}
          />
          <section className={css.advice} data-review-needs="">
            <strong>
              {t(
                "只补缺少的材料",
                "Fill the evidence gaps",
                "只補缺少的資料",
                "누락된 자료만 보완",
                "不足している資料だけを追加",
              )}
            </strong>
            {needs.map((item) => (
              <p key={item.side} data-review-need={item.action}>
                <b>{item.side}</b> ·{" "}
                {item.critical && (
                  <strong>{t("关键错误", "Critical error", "關鍵錯誤", "중요 오류", "重大なエラー")} · </strong>
                )}
                {c.action[item.action]}
                {item.action === "answer" && (
                  <>
                    {" "}
                    ·{" "}
                    {item.time == null
                      ? t("耗时未知", "Time unknown", "耗時未知", "시간 미확인", "時間不明")
                      : t("上次等待", "Prior wait", "上次等待", "이전 대기", "前回の待ち時間") +
                        " " +
                        item.time +
                        " ms"}
                  </>
                )}
              </p>
            ))}
          </section>
          <RecheckTime pair={pair} rules={rules} grades={grades} comparable={fair} onTimes={setTimes} />
          <RecheckCarry
            key={revision}
            inputs={inputs}
            rules={rules}
            grades={grades}
            links={diff.links}
            onRules={(value) => {
              apply(value);
              bump((n) => n + 1);
              notice("confirmed");
              focus();
            }}
          />
        </>
      )}
    </div>
  );
}
