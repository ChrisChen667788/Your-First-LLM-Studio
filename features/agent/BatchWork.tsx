"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Note } from "./basis-record";
import type { AnswerPair } from "./basis-types";
import { sides } from "./basis-verdict";
import { batchWords } from "./batch-copy";
import {
  details,
  scopes,
  distinct,
  pagesOf,
  rememberBatch,
  revokedScope,
  checkTarget,
  type BatchCarry,
  type Progress,
} from "./batch-record";
import { compareBatch, freshPair, type Plan, type Snapshot } from "./batch-review";
import { Metrics, Findings, amount } from "./BatchFindings";
import BatchSubmission from "./BatchSubmission";
import BatchTrace from "./BatchTrace";
import { deferredPanel } from "./continuation-panel";
const { Panel: Movement } = deferredPanel(() => import("./MovementDesk"));
import css from "./BatchDesk.module.css";

type Props = {
  locale: string;
  scope: Snapshot;
  branch: number[];
  answers?: AnswerPair;
  note: Note;
  initial?: string;
  sample: boolean;
  binding: string;
  save: (p: Progress, carry?: BatchCarry) => boolean;
  busy: boolean;
  restart: (report: string) => void;
  revoke: (page: string) => void;
};
export default function BatchWork({
  locale,
  scope,
  branch,
  answers,
  sample,
  binding,
  note,
  save,
  busy,
  restart,
  revoke,
  initial,
}: Props) {
  const c = batchWords(locale),
    { t } = c;
  const [pair, change] = useState(freshPair);
  const [equal, confirm] = useState(false);
  const [following, follow] = useState(false);
  const returnToReview = useRef(false);
  const [phase, move] = useState<"enter" | "report" | "issues">("enter");
  const [group, choose] = useState(initial);
  const [page, preview] = useState("");
  const [plan, pick] = useState<Plan>("offline");
  const [pin, carry] = useState(false),
    [failed, warn] = useState(false),
    [working, wait] = useState(false);
  const [saved, notify] = useState(false);
  const seq = useRef(0);
  const box = useRef<HTMLDivElement>(null),
    back = useRef(false);
  const { manifest: m, rules: r, required } = scope;
  const rows = details(m),
    names = scopes(m);
  const result = useMemo(() => compareBatch(scope, pair, equal), [pair, equal, scope]);
  const { a, b } = result;
  const impact = page ? revokedScope(m, page) : undefined;
  useLayoutEffect(() => {
    const ticket = seq;
    return () => {
      ticket.current++;
    };
  }, [phase, scope, pair, group, equal, pin, following]);
  useLayoutEffect(() => {
    if (following) return;
    if (returnToReview.current) {
      box.current?.querySelector<HTMLElement>("[data-mv-open]")?.focus();
      returnToReview.current = false;
      return;
    }
    const tag =
      phase === "issues" ? "issues" : phase === "enter" ? "entry" : back.current ? "problems" : "result";
    box.current?.querySelector<HTMLElement>("[data-batch-" + tag + "]")?.focus();
    back.current = false;
  }, [phase, following]);
  const plans = {
    offline: t("核对已有答卷", "Check existing replies", "核對現有答卷", "기존 답안 검토", "既存回答の確認"),
    page: t("补充缺页", "Supply missing pages", "補充缺頁", "누락 페이지 보완", "不足ページの補足"),
    rerun: t(
      "重新取得完整答卷",
      "Get full replies again",
      "重新取得完整答卷",
      "전체 답안 재확보",
      "完全な回答を再取得",
    ),
  };
  function old() {
    const report = [
      c.mode[r.mode],
      c.rounds[r.rounding],
      c.decisions[result.decision],
      ...sides.flatMap((k) => {
        const x = result[k];
        return [
          c[k] + " · " + c[x.status] + " · " + x.audit.covered.length + " / " + rows.length,
          ...x.audit.groups.map((g) =>
            [g.group, amount(g.expected, c), amount(g.actual, c), c[g.status]].join(" · "),
          ),
          c.missing +
            " · " +
            rows
              .filter((row) => x.audit.missing.includes(row.id))
              .map((row) => row.key)
              .join(", "),
          c.repeated +
            " · " +
            pair[k].rows
              .filter((row) => x.audit.repeated.includes(row.id))
              .map((row) => row.key)
              .join(", "),
        ];
      }),
    ];
    restart(report.join("\n"));
  }
  async function pause() {
    const id = ++seq.current;
    wait(true);
    warn(false);
    try {
      const pending = phase === "enter" ? names : result.pending;
      const p = await rememberBatch(binding, note, m, r, required, pending, group);
      if (id !== seq.current) return;
      if (note.batch?.source === p.source && note.batch.rules === p.rules) {
        p.movement = note.batch.movement;
        p.statement = note.batch.statement;
      }
      if (!save(p, pin && !sample ? checkTarget(r, required) : undefined)) warn(true);
      else notify(true);
    } catch {
      if (id === seq.current) warn(true);
    } finally {
      wait(false);
    }
  }
  const view = { c, scope, pair, result };
  const canReview = m.complete && rows.length > 0 && !a.audit.sourceConflict && !a.audit.collisions.length;
  const launch = (
    <button
      type="button"
      data-mv-open=""
      className="cc-button"
      disabled={!canReview || working || busy}
      onClick={() => {
        follow(true);
        notify(false);
      }}
    >
      {t("核对后续变更", "Review subsequent changes", "核對後續變更", "이후 변경 검토", "その後の変更を照合")}
    </button>
  );
  if (following)
    return (
      <Movement
        locale={locale}
        binding={binding}
        branch={branch}
        sample={sample}
        scope={scope}
        busy={busy}
        note={note}
        pending={result.pending}
        group={group}
        save={save}
        close={() => {
          returnToReview.current = true;
          follow(false);
        }}
      />
    );
  return (
    <div ref={box} className={css.stack}>
      {phase === "enter" ? (
        <>
          <div className={css.row}>
            <h4 tabIndex={-1} data-batch-entry="">
              {c.mode[r.mode]} · {rows.length}
            </h4>
            <button type="button" className="cc-link" onClick={old}>
              {c.rules}
            </button>
          </div>
          {(note.batch?.movement || note.batch?.statement) && launch}
          <small>
            {t(
              "粘贴本次实际交付的表格，含列头。可用空编号标小计，编号和组名都空标总计。替换后需重新核实送达情况。",
              "Paste delivered tables with headers. Leave ID blank for a subtotal and both ID and group blank for a total. Recheck delivery after replacement.",
              "貼上含欄名的實際交付表。小計留空編號，總計另留空組名。更換後重核送達。",
              "열 이름이 있는 답안을 붙여넣으세요. 소계는 번호, 총계는 번호와 그룹을 비우세요. 변경 후 수신을 재확인하세요.",
              "見出し付きの回答を貼り付けます。小計は番号を、合計は番号とグループを空欄にします。差し替え後は到達を再確認してください。",
            )}
          </small>
          <div className={css.pair}>
            {sides.map((k) => (
              <BatchSubmission
                key={k}
                k={k}
                locale={locale}
                scope={scope}
                answer={answers?.[k]}
                value={pair[k]}
                change={(v) => {
                  change((o) => ({ ...o, [k]: v }));
                  confirm(false);
                  notify(false);
                  carry(false);
                }}
              />
            ))}
          </div>
          <label className={css.check}>
            <input
              type="checkbox"
              data-batch-equal=""
              checked={equal}
              onChange={(e) => {
                confirm(e.target.checked);
                notify(false);
              }}
            />
            {t(
              "已核实任务、交付要求、设置及预算一致，模型制品不同",
              "Same task, requirements, settings and budget. Different model artifacts verified.",
              "已核實任務、交付要求、設定與預算一致，模型製品不同",
              "작업·조건·설정·예산이 같고 모델 파일이 다름을 확인했습니다",
              "タスク・要件・設定・予算が同じでモデル実体が異なることを確認済み",
            )}
          </label>
          <button
            type="button"
            className="cc-primary"
            data-batch-compare=""
            disabled={!pair.a.rows.length || !pair.b.rows.length}
            onClick={() => {
              move("report");
              notify(false);
            }}
          >
            {c.compare}
          </button>
        </>
      ) : phase === "issues" ? (
        <Findings
          {...view}
          group={group}
          select={choose}
          back={() => {
            back.current = true;
            move("report");
          }}
        />
      ) : (
        <section className={css.stack} tabIndex={-1} data-batch-result="" data-decision={result.decision}>
          <div className={css.hero}>
            <small>
              {c.mode[r.mode]} · {m.complete ? c.all : c.pending} · {c.source} {rows.length}
            </small>
            <h3 role="status">{c.decisions[result.decision]}</h3>
            <div className={css.row}>
              <span>
                {t("同条件可比", "Comparable", "同條件可比", "동일 조건 비교", "同条件で比較可")} ·{" "}
                {result.included.length} / {rows.length}
              </span>
              <button
                className="cc-primary"
                type="button"
                data-batch-problems=""
                onClick={() => move("issues")}
              >
                {c.review}
              </button>
              {launch}
              {!canReview && (
                <small>
                  {t(
                    "请先核实基准范围、行键及小计。",
                    "Verify the baseline scope, IDs and subtotals first.",
                    "先核實基準範圍、編號及小計。",
                    "기준 범위·번호·소계를 먼저 확인하세요.",
                    "基準範囲・番号・小計を先にご確認ください。",
                  )}
                </small>
              )}
            </div>
            {result.included.length > 0 && (
              <small data-batch-subset="">
                {c.covered}
                {"　"}
                {sides
                  .map(
                    (k) =>
                      c[k] +
                      " " +
                      result.included.filter((row) => result[k].covered.has(row.id)).length +
                      " / " +
                      result.included.length,
                  )
                  .join(" · ")}
              </small>
            )}
          </div>
          <div className={css.pair}>
            {sides.map((k) => (
              <Metrics key={k} k={k} {...view} />
            ))}
          </div>
          <details className={css.card} data-batch-eligibility="">
            <summary>
              {t(
                "同条件明细与排除原因",
                "Comparable rows and exclusions",
                "同條件明細與排除原因",
                "비교 내역 및 제외 이유",
                "比較対象と除外理由",
              )}{" "}
              · {result.included.length} / {rows.length}
            </summary>
            <div className={css.list}>
              {rows.map((row) => (
                <div key={row.id} className={css.item}>
                  <bdi>
                    {row.id} · {row.group} · {row.key}
                  </bdi>
                  {sides.map((k) => (
                    <small key={k}>
                      {c[k]} ·{" "}
                      {result[k].members.has(row.id)
                        ? t("已收到", "Received", "已收到", "수신", "受信済み")
                        : result[k].trace.missing.includes(row.id)
                          ? t("未送达", "Not delivered", "未送達", "미전달", "未到達")
                          : c.pending}{" "}
                      ·{" "}
                      {result[k].covered.has(row.id)
                        ? c.covered
                        : result[k].missing.includes(row.id)
                          ? c.fail
                          : c.pending}
                    </small>
                  ))}
                  {!result.included.includes(row) && (
                    <small>
                      {!equal
                        ? t("条件未确认", "Check conditions", "條件待核", "조건 미확인", "条件未確認")
                        : !a.ready || !b.ready
                          ? t(
                              "核对清单、版本、请求和传输结束记录",
                              "Check scope, version, request and completion",
                              "核對範圍、版本、請求和傳輸",
                              "범위·버전·요청·전송 확인",
                              "範囲・版・要求・完了を確認",
                            )
                          : t(
                              "双方未同时确认收到",
                              "Not verified on both sides",
                              "雙方未同時確認收到",
                              "양쪽 수신 미확인",
                              "双方の受信未確認",
                            )}
                    </small>
                  )}
                </div>
              ))}
            </div>
          </details>
          <details className={css.card}>
            <summary>
              {t(
                "追查各页与引用",
                "Review pages and references",
                "追查各頁及引用",
                "페이지·인용 확인",
                "ページと参照の確認",
              )}
            </summary>
            <div className={css.pair}>
              {sides.map((k) => (
                <section key={k}>
                  <b>{c[k]}</b>
                  <BatchTrace
                    locale={locale}
                    manifest={m}
                    rows={pair[k].rows}
                    rules={r}
                    value={pair[k].form}
                    audit={result[k].audit}
                    readOnly
                  />
                </section>
              ))}
            </div>
          </details>
          <div className={css.note}>
            <div className={css.row}>
              <strong>
                {t(
                  "整件工作净省（秒）",
                  "Seconds saved per job",
                  "整件淨省（秒）",
                  "작업당 절약 시간(초)",
                  "作業全体の短縮秒数",
                )}{" "}
                · {result.net ?? "—"}
              </strong>
              <small>
                {t(
                  "按工作计一次，负数表示更慢",
                  "Counted once per job. Negative means slower.",
                  "每件只計一次，負數較慢",
                  "작업당 한 번, 음수는 지연",
                  "作業ごとに一度集計。負数は遅延",
                )}
              </small>
            </div>
            <label>
              {t("复查方式", "Review method", "複核方式", "재검토 방식", "再確認方法")}
              <select data-batch-plan="" value={plan} onChange={(e) => pick(e.target.value as Plan)}>
                {Object.entries(plans).map(([id, x]) => (
                  <option key={id} value={id}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            <b data-batch-requests="">
              {c.requests} · {plan === "rerun" ? result.retries.length : 0}{" "}
              {plan === "rerun" && result.retries.map((k) => c[k]).join(" + ")}
            </b>
            <small>
              {t(
                "仅预览。局部修订只影响相关分组，不能据此认定整表已重交。本页不运行模型。",
                "Preview only. Local corrections cannot establish a new full delivery. No model calls.",
                "僅預覽。局部更正不能代表整批重交，不執行模型。",
                "미리보기 전용입니다. 일부 수정은 전체 재제출이 아니며 모델을 실행하지 않습니다.",
                "見積もりのみ。局所的な修正は全体の再提出を意味しません。モデル呼出なし。",
              )}
            </small>
          </div>
          <div className={css.row}>
            <button
              type="button"
              className="cc-button"
              data-batch-edit=""
              onClick={() => {
                move("enter");
                notify(false);
                carry(false);
              }}
            >
              {t(
                "修订答卷与成员",
                "Edit replies and members",
                "修訂答卷與成員",
                "답안 및 구성 수정",
                "回答・内訳を修正",
              )}
            </button>
            <button type="button" className="cc-link" data-batch-revise="" onClick={old}>
              {t(
                "更改范围或规则",
                "Change scope or rules",
                "變更範圍或規則",
                "범위·규칙 변경",
                "範囲・規則を変更",
              )}
            </button>
          </div>
        </section>
      )}
      {phase !== "issues" && (
        <>
          <details className={css.card} data-batch-remove="">
            <summary>
              {t(
                "撤回原页授权",
                "Withdraw a page",
                "撤回原頁授權",
                "페이지 승인 철회",
                "ページの許可を取り消す",
              )}
            </summary>
            <label>
              {c.page}
              <select data-batch-page-drop="" value={page} onChange={(e) => preview(e.target.value)}>
                <option value="">—</option>
                {distinct([...m.rows, ...m.excluded].flatMap(pagesOf)).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            {impact && (
              <>
                <p data-batch-impact="">
                  {impact.groups.join(" / ")} · {c.subtotal} · {c.total} · {c.ref}
                </p>
                <small>
                  {t(
                    "清除关联分组、跨页明细及两份答卷。保留无关分组的授权行。",
                    "Remove affected groups, joined rows and both replies. Keep unrelated source groups.",
                    "清除相關組、跨頁明細與兩份答卷，保留無關組的原件。",
                    "해당 그룹, 연결 행, 양쪽 답안을 삭제합니다. 무관한 그룹은 유지합니다.",
                    "関連グループ、結合行、両回答を消去し、無関係な原本の行を保持します。",
                  )}
                </small>
                <button
                  type="button"
                  className="cc-button"
                  data-batch-drop=""
                  disabled={working || busy}
                  onClick={() => revoke(page)}
                >
                  {t("确认撤回", "Confirm removal", "確認撤回", "철회 확인", "取り消しを確定")}
                </button>
              </>
            )}
          </details>
          {!sample && phase === "report" && (
            <label className={css.check}>
              <input
                type="checkbox"
                data-batch-carry=""
                checked={pin}
                onChange={(e) => {
                  carry(e.target.checked);
                  notify(false);
                }}
              />
              {t(
                "下个候选仅沿用交付规则，重新选择原件与关键行",
                "Reuse only the rules for the next candidate. Select sources and critical rows again.",
                "下個候選僅沿用規則，重選原件和關鍵列",
                "다음 후보에는 규칙만 적용하고 원본과 필수 행은 다시 선택",
                "次の候補には規則のみ引き継ぎ、原本と必須行を再選択",
              )}
            </label>
          )}
          <div className={css.row}>
            <button
              type="button"
              className="cc-button"
              data-batch-pause=""
              onClick={() => void pause()}
              disabled={working || busy}
            >
              {t("暂存核对位置", "Bookmark progress", "暫存核對位置", "검토 위치 저장", "照合位置を記録")}
            </button>
            <small role="status" data-batch-saved={String(saved)}>
              {saved
                ? sample
                  ? c.base.sample
                  : t(
                      "已记在本页。请保存整周进度。",
                      "On this page. Save the week to keep it.",
                      "已記在本頁。請儲存整週。",
                      "현재 페이지에 반영됨. 주간 기록을 저장하세요.",
                      "画面に反映。週の記録を保存してください。",
                    )
                : t(
                    "只记位置和规则，不存原表、答卷或结论",
                    "Positions and rules only. No tables, replies or verdicts.",
                    "僅存位置及規則，不存原表、答卷或結論",
                    "위치·규칙만 기록하며 표, 답안 및 판정은 저장하지 않습니다.",
                    "位置と規則のみ記録。原表・回答・判定は保存しません。",
                  )}
            </small>
          </div>
          {failed && <small role="alert">{c.error}</small>}
        </>
      )}
    </div>
  );
}
