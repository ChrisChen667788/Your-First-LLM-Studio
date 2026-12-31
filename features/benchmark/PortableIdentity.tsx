import { useId, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { identityText } from "./portable-identity-text";
import {
  constraintReport,
  emptyIdentity,
  IdentityError,
  identityTemplate,
  linkIdentities,
  maxIdentityBytes,
  parseIdentity,
  type PrivateIdentity,
} from "./portable-identity";
import { repairText } from "./portable-repair-text";
import { portableHistoryText } from "./portable-history-text";
import { repairKinds, type RepairKind } from "./portable-repair";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { ScoredReply } from "./portable-review";
import type { PortablePlan } from "./portable-types";
import css from "./PortableReview.module.css";

type Props = { plan: PortablePlan; rows: ScoredReply[]; jump: (index: number) => void; clear: () => void };
const button = "analysis-action";

function IdentityPanel({ plan, rows, jump, clear }: Props) {
  const t = useInterfaceText(),
    text = identityText(t);
  const [data, apply] = useState<PrivateIdentity>(emptyIdentity);
  const [selected, choose] = useState(new Map<ScoredReply, string>());
  const [alias, toggle] = useState(false);
  const links = useMemo(() => linkIdentities(rows, data, selected, alias), [rows, data, selected, alias]);
  const [input, write] = useState(""),
    [problem, fail] = useState<IdentityError>(),
    [index, pick] = useState(0);
  const active = rows[index] ? index : 0,
    row = rows[active],
    link = links.get(row)!;
  const target = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLSelectElement>(null);
  const focusInput = useFocusAfterAction(target),
    focusPicker = useFocusAfterAction(picker);
  const request = link.request,
    instance = link.instance,
    applied = data !== emptyIdentity;
  function update(value: string) {
    write(value);
    fail(undefined);
  }
  function verify() {
    try {
      const records = parseIdentity(input, rows);
      apply(records);
      choose(new Map());
      toggle(false);
      update("");
      focusPicker();
    } catch (error) {
      fail(error instanceof IdentityError ? error : new IdentityError("json"));
      focusInput();
    }
  }
  const value = (s?: string) => <bdi dir="auto">{s ?? text.unknown}</bdi>;
  const range = (a?: string, b?: string) => (
    <>
      {value(a)} → {value(b)}
    </>
  );
  const ready = !!input.trim();
  const errorId = useId();
  return (
    <>
      <details data-identity-input="">
        <summary className="py-2">{text.setup}</summary>
        <p>{text.help}</p>
        <p>
          {text.instructions} <code dir="ltr">{'{"from":"latest","to":"local-v1"}'}</code>
        </p>
        <button
          type="button"
          className={button}
          data-identity-blank=""
          disabled={!!input || !rows.some((r) => r.reply.runId && r.reply.responseId)}
          onClick={() => {
            update(identityTemplate(rows));
            focusInput();
          }}
        >
          {text.generate}
        </button>
        <label className="mt-3 block">
          {text.input}
          <textarea
            ref={target}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            dir="ltr"
            maxLength={maxIdentityBytes + 1}
            rows={7}
            className="mt-1 block w-full rounded-lg border border-[var(--control)] bg-[var(--paper)] p-2 font-mono text-sm"
            data-identity-json=""
            value={input}
            onChange={(e) => update(e.target.value)}
            aria-invalid={!!problem}
            aria-describedby={problem ? errorId : undefined}
          />
        </label>
        {problem && (
          <p id={errorId} role="alert" data-identity-error={problem.problem}>
            {text.errors[problem.problem]}
            {problem.row !== undefined && " · #" + problem.row}
          </p>
        )}
        <div className={css.actions}>
          <button type="button" className={button} data-identity-apply="" disabled={!ready} onClick={verify}>
            {text.apply}
          </button>
          {!!input && (
            <button
              type="button"
              className={button}
              data-identity-cancel=""
              onClick={() => {
                update("");
                focusInput();
              }}
            >
              {t("放弃输入", "Discard input", "放棄輸入", "입력 취소", "入力を破棄")}
            </button>
          )}
        </div>
      </details>
      {ready && (
        <p role="status">
          {t(
            "新记录尚未应用，约束比较已暂停。",
            "Comparison paused until you check or discard the input.",
            "新紀錄尚未套用，已暫停比較。",
            "새 기록을 확인하거나 취소할 때까지 비교를 멈춥니다.",
            "入力を確認または破棄するまで比較を保留します。",
          )}
        </p>
      )}
      <div hidden={ready}>
        {applied && (
          <p role="status">
            {text.applied} · {data.requests.length}
          </p>
        )}
        <label>
          {text.select}
          <select data-identity-row="" ref={picker} value={active} onChange={(e) => pick(Number(e.target.value))}>
            {rows.map((r, i) => (
              <option key={i} value={i}>
                {i + 1} · {r.side} · #{r.original} · R{r.reply.round} ·{" "}
                {links.get(r)?.problem ? text.unknown : text.aligned}
              </option>
            ))}
          </select>
        </label>
        <div className={css.card}>
          <div>
            <strong>{text.request}</strong> · <span data-identity-request="">{value(request?.requested)}</span>
          </div>
          <div>
            <strong>{text.reply}</strong> · <span data-identity-reported="">{value(row.reply.model)}</span>
          </div>
          {!!data.aliases.length && (
            <>
              <button
                type="button"
                data-identity-alias=""
                aria-pressed={alias}
                className={button + " my-2"}
                onClick={() => toggle(!alias)}
              >
                {alias ? text.undo : text.aliases} · {data.aliases.length}
              </button>
              {alias && (
                <div>
                  {text.resolved} · {value(link.canonical)}
                </div>
              )}
            </>
          )}
          {!!data.instances.length && (
            <label className="mt-2 block">
              {text.snapshot}
              <select
                data-identity-snapshot=""
                value={selected.get(row) ?? ""}
                disabled={!request}
                onChange={(e) => {
                  const next = new Map(selected);
                  if (e.target.value) next.set(row, e.target.value);
                  else next.delete(row);
                  choose(next);
                }}
              >
                <option value="">{text.pick}</option>
                {data.instances.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.id} · {item.model}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div role="status" className={css.note + " mt-2"}>
            <div data-identity-status={link.problem ?? "aligned"}>
              {link.problem ? text.issue[link.problem] : text.aligned}
            </div>
            {link.switched && <strong data-identity-switched="">{text.switched}</strong>}
          </div>
          <details key={active} data-identity-evidence="">
            <summary className="py-2">{text.evidence}</summary>
            <div>runId · {value(row.reply.runId)}</div>
            <div>responseId · {value(row.reply.responseId)}</div>
            <div>
              {text.period} · {range(request?.started, request?.finished)}
            </div>
            <div>
              {text.window} · {range(instance?.from, instance?.to)}
            </div>
            {instance && (
              <div>
                {text.snapshot} · {value(instance.id)} · {value(instance.model)}
              </div>
            )}
            <div>
              {text.served} · {value(request?.servedDigest)}
            </div>
            <div>
              {text.directory} · {value(instance?.catalogDigest)}
            </div>
            <div>
              {text.service} · {range(instance?.before, instance?.after)}
            </div>
            <div>
              {text.adapter} · {value(request?.adapter)}
            </div>
            <div>
              {text.settings} · {value(request?.settings)}
            </div>
            {data.aliases.map(({ from, to }, i) => (
              <div key={i}>{range(from, to)}</div>
            ))}
          </details>
        </div>
      </div>
      <button type="button" className={button} data-identity-clear="" disabled={!applied && !input} onClick={clear}>
        {text.reset}
      </button>
      <div hidden={ready}>
        <ConstraintResults rows={rows} plan={plan} jump={jump} links={links} />
      </div>
    </>
  );
}

function ConstraintResults({
  plan,
  rows,
  jump,
  links,
}: Omit<Props, "clear"> & { links: ReturnType<typeof linkIdentities> }) {
  const t = useInterfaceText(),
    text = identityText(t),
    trial = repairText(t),
    history = portableHistoryText(t);
  const [repairs, set] = useState<RepairKind[]>([]);
  const report = useMemo(() => constraintReport(plan, rows, links, repairs), [plan, rows, links, repairs]);
  const [current, pick] = useState("");
  const id = (pair: (typeof report.pairs)[number]) => pair.task.line + "-" + pair.round;
  const pair =
    report.pairs.find((p) => id(p) === current) ??
    report.pairs.find((p) => p.veto) ??
    report.pairs.find((p) => p.newError) ??
    report.pairs[0];
  if (!pair) return null;
  const reason = {
    gain: t("改善", "Improved", "改善", "개선", "改善"),
    loss: t("退化", "Regressed", "退化", "저하", "低下"),
    same: t("判定相同", "Same result", "判定相同", "동일 결과", "同じ結果"),
    unverified: t("待核实", "Unverified", "待核實", "확인 필요", "未確認"),
  };
  const veto = t("必答题退化", "Required regression", "必答題退化", "필수 문항 저하", "必須課題が悪化");
  const business = t("新增业务值错误", "New value errors", "新增業務值錯誤", "새 값 오류", "新しい値の誤り");
  return (
    <div className={css.panel} data-identity-constraint="">
      <strong>{t("对照约束变化", "Compare constraints", "對照約束變更", "제약 비교", "制約の比較")}</strong>
      <p>
        {t(
          "按同题同轮对照 A 与 B。仅计可核实的对照，必答题退化优先。",
          "Compare A and B per task and round. Only supported pairs count. Check required regressions first.",
          "按同題同輪比較 A 與 B。只計可核實的對照，優先檢查必答題退化。",
          "같은 문항과 회차에서 A와 B를 비교합니다. 확인된 쌍만 집계하며 필수 문항 저하를 우선합니다.",
          "同じ課題・回で A と B を比較します。照合できる組のみ集計し、必須課題の悪化を優先します。",
        )}
      </p>
      <details>
        <summary className="py-2">
          {t(
            "两侧试用相同的预处理",
            "Try the same preprocessing on both sides",
            "兩側試用相同的前處理",
            "양쪽에 같은 전처리 시도",
            "両側で同じ前処理を試す",
          )}{" "}
          · {repairs.length}
        </summary>
        {repairKinds.map((kind) => (
          <label key={kind} className={css.confirm}>
            <input
              type="checkbox"
              data-identity-kind={kind}
              checked={repairs.includes(kind)}
              onChange={(e) => set(e.target.checked ? [...repairs, kind] : repairs.filter((k) => k !== kind))}
            />
            {trial.kinds[kind]}
          </label>
        ))}
      </details>
      <div className={css.card} role="status">
        <strong data-identity-veto={report.veto}>
          {veto} · {report.veto}
        </strong>
        <div>
          {business} · {report.newErrors}
        </div>
        <div>
          {reason.gain} · {report.gains} / {reason.loss} · {report.losses}
        </div>
        <div>
          {reason.unverified} · {report.unknown} / {report.pairs.length}
        </div>
      </div>
      <label>
        {t("逐题对照", "Task comparison", "逐題對照", "문항별 비교", "課題ごとの比較")}
        <select data-identity-pair="" value={id(pair)} onChange={(e) => pick(e.target.value)}>
          {report.pairs.map((p) => (
            <option key={id(p)} value={id(p)}>
              #{p.task.line} · R{p.round} · {p.veto ? veto : p.newError ? business : reason[p.change]}
            </option>
          ))}
        </select>
      </label>
      <div className="my-2 grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
        {(["A", "B"] as const).map((side) => {
          const result = pair[side];
          return (
            <div className={css.tile} key={side}>
              <b>
                {side} · {result ? history.mode[result.row.reply.mode] : text.unknown}
              </b>
              {result ? (
                <>
                  <div>
                    {trial.original} · {history.verdict[result.row.verdict]}
                  </div>
                  <div data-identity-trial={side}>
                    {trial.trial} · {history.verdict[result.trial]}
                  </div>
                  <button type="button" data-identity-jump={side} className={button} onClick={() => jump(result.index)}>
                    {t("查看原答", "Inspect answer", "查看原答", "원문 보기", "元の回答")} · {side}
                  </button>
                </>
              ) : (
                <span>{text.issue.missing}</span>
              )}
            </div>
          );
        })}
      </div>
      <div className={css.note} role="status" data-identity-effect={pair.blocked ?? pair.change}>
        {pair.veto && <strong>{veto}</strong>}
        {pair.business && (
          <div data-identity-business={pair.newError ? "new" : pair.exposed ? "exposed" : "present"}>
            {pair.newError
              ? business
              : pair.exposed
                ? t(
                    "格式改善后发现数值错误，无法确定是否新增。",
                    "A value error became visible after formatting improved. It may predate the change.",
                    "格式改善後發現數值錯誤，無法確定是否新增。",
                    "형식이 개선되어 값 오류가 드러났으나 새 오류인지는 알 수 없습니다.",
                    "書式改善後に値の誤りが判明。新規かは不明です。",
                  )
                : t(
                    "业务值仍有误",
                    "Value error remains",
                    "業務值仍有誤",
                    "값 오류가 남아 있습니다",
                    "値の誤りが残っています",
                  )}
          </div>
        )}
        <div>{pair.blocked ? text.issue[pair.blocked] : reason[pair.change]}</div>
        {!!pair.needs.length && (
          <div data-identity-needed={pair.needs.join("")}>
            {t(
              "先补齐记录。仍无法核对时补测",
              "Complete the records first. If still unresolved, rerun",
              "先補齊紀錄。仍無法核對時補測",
              "기록 보완 후에도 확인할 수 없으면 재검사",
              "記録を補っても不明な場合に再テスト",
            )}{" "}
            · {pair.needs.join(" + ")} × 1
          </div>
        )}
      </div>
    </div>
  );
}

export function PortableIdentity(props: Props) {
  const t = identityText(useInterfaceText());
  const [visited, visit] = useState(false);
  return (
    <details
      className={css.panel}
      data-identity=""
      onToggle={(e) => {
        if (e.currentTarget.open) visit(true);
      }}
    >
      <summary>{t.title}</summary>
      <p>{t.note}</p>
      {visited && props.rows.length > 0 && <IdentityPanel {...props} />}
    </details>
  );
}
