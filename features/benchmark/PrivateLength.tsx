"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import { availableInput, isObservation, lengthTasks, reviewLengths, type LengthObservation } from "./private-length";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSession, UpgradeSettings } from "./upgrade-session";
import styles from "./ContextCheck.module.css";

type Text = ReturnType<typeof useInterfaceText>;
type Side = 0 | 1;
type Measured = { row: LengthObservation; expires: number; maxTokens: number };
type Probe = { ticket: string; port: number; model: string; side: Side };

function words(t: Text) {
  return {
    task: t("题目", "Task", "題目", "문제", "課題"),
    pilot: t("试评", "Pilot", "試評", "시범 평가", "試行"),
    lanes: [t("当前", "Baseline", "目前", "기준", "現在"), t("候选", "Candidate", "候選", "후보", "候補")],
    unknown: t("未知", "Unknown", "未知", "알 수 없음", "不明"),
    tokens: t("含模板输入", "Input with template", "含範本輸入", "템플릿 포함 입력", "テンプレート適用後の入力"),
    clear: t("取消", "Cancel", "取消", "취소", "キャンセル"),
    stale: t("请重新计数", "Measure again", "請重新計數", "다시 측정하세요", "再計測してください"),
    review: t("待复查", "Review", "待複查", "확인 필요", "要確認"),
  };
}

export function useLengthChecks(plan: UpgradePlan | null, settings: UpgradeSettings, localOnly: boolean) {
  const t = useInterfaceText();
  const w = words(t);
  const tasks = useMemo(() => plan ? lengthTasks(plan) : [], [plan]);
  const restricted = localOnly || tasks.some(row => row.localOnly);
  const [position, setPosition] = useState(1);
  const [results, setResults] = useState<Measured[]>([]);
  const [probe, setProbe] = useState<Probe>();
  const [pending, setPending] = useState<Side>();
  const [unknown, setUnknown] = useState<Side>();
  const [consent, setConsent] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [now, setNow] = useState(0);
  function cancel() {
    controller.current?.abort();
    controller.current = null;
    setPending(undefined);
    setProbe(undefined);
    setConsent(false);
    setUnknown(undefined);
  }
  useLayoutEffect(() => {
    setPosition(1);
    setResults([]);
  }, [plan, restricted, settings.thinkingMode]);
  useLayoutEffect(() => {
    cancel();
    return () => { controller.current?.abort(); };
  }, [plan, restricted, position, settings.thinkingMode, settings.maxTokens, settings.contextWindow]);
  useLayoutEffect(() => {
    const expires = Math.min(...results.filter(r => r.expires > now).map(r => r.expires));
    if (!Number.isFinite(expires)) return;
    const timeout = setTimeout(() => setNow(Date.now()), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [results, now]);

  const current = tasks[position - 1];
  const stale = (r: Measured) => r.maxTokens !== settings.maxTokens || now >= r.expires;
  const exceeds = (r: Measured) => r.row.rendered > availableInput(r.row, settings);
  const problem = results.find(exceeds) ?? results.find(stale);
  const label = (n: number) => n <= (plan?.selected.length ?? 0) ? w.task + " " + n :
    w.pilot + " " + (n - (plan?.selected.length ?? 0));
  const checks = results.map(r => r.row).sort((a, b) => a.position - b.position || a.side - b.side);

  async function check(side: Side, render: boolean) {
    if (restricted || !current || !plan || controller.current ||
        (render && (!consent || !probe || probe.side !== side))) return;
    const target = side ? plan.candidateId : plan.baselineId;
    const pendingRequest = new AbortController();
    controller.current = pendingRequest;
    const { signal } = pendingRequest;
    setPending(side);
    setConsent(false);
    setProbe(undefined);
    setUnknown(undefined);
    try {
      const taskHash = render ? undefined : Array.from(new Uint8Array(await crypto.subtle.digest(
        "SHA-256", new TextEncoder().encode(current.prompt))), byte => byte.toString(16).padStart(2, "0")).join("");
      const response = await fetch("/api/benchmarks/input-length", {
        method: "POST", cache: "no-store", redirect: "error", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target, position, side, localOnly: false, maxTokens: settings.maxTokens, thinkingMode: settings.thinkingMode,
          ...(render ? {
            action: "render", prompt: current.prompt, ticket: probe?.ticket, confirmed: true,
          } : { action: "probe", taskHash }),
        }),
      });
      const data = await response.json();
      if (signal.aborted) return;
      if (!response.ok || data?.available !== true) throw Error();
      if (!render) {
        const { ticket, port, model } = data;
        if (typeof ticket !== "string" || typeof model !== "string" || !Number.isInteger(port)) throw Error();
        setProbe({ ticket, port, model, side });
        return;
      }
      const row = data.observation;
      if (!isObservation(row) || row.side !== side || row.position !== position) throw Error();
      const expires = Date.now() + 29 * 60000;
      setResults(prior => [...prior.filter(r => r.row.position !== position || r.row.side !== side),
        { row, expires, maxTokens: settings.maxTokens }]);
    } catch {
      if (!signal.aborted) setUnknown(side);
    } finally {
      if (!signal.aborted) {
        controller.current = null;
        setPending(undefined);
      }
    }
  }

  const panel = plan && current && <details className={"analysis-pane " + styles.panel}
    id="private-length" onToggle={event => { if (!event.currentTarget.open) cancel(); }}>
    <summary>
      {t("核对模板输入", "Check template input", "核對範本輸入", "템플릿 입력 확인", "テンプレート入力を確認")}
      {" · "}{checks.length} / {tasks.length * 2}{problem ? " · " + w.review : ""}
    </summary>
    <div className={styles.stack}>
      <p>{t("题面按字符计。输入按各模型套用系统提示和对话模板后的 token 计。", "Task size uses characters. Input tokens include the system message and each model’s chat template.", "題面按字元計。輸入按各模型套用系統提示和對話範本後的 token 計。", "문제는 문자 수로, 입력은 시스템 메시지와 모델별 대화 템플릿 적용 후 토큰 수로 표시합니다.", "課題は文字数、入力はシステムメッセージと各モデルの会話テンプレートを適用したトークン数です。")}</p>
      <label>{w.task}
        <select value={position} onChange={e => setPosition(Number(e.target.value))}>
          {tasks.map((_, index) => <option key={index} value={index + 1}>{label(index + 1)}</option>)}
        </select>
      </label>
      <details>
        <summary>{t("查看本题", "Review this task", "查看本題", "문제 보기", "課題を表示")} · {Array.from(current.prompt).length} {t("字符", "characters", "字元", "자", "文字")}</summary>
        <pre>{current.prompt}</pre>
      </details>
      {restricted ? <p>{t("含仅本机题目。无法确认预处理位置，已停用整批检测。", "This batch contains device-only tasks. Preprocessing location is unverified, so checks are off for both models.", "含僅限本機的題目。無法確認前處理位置，已停用整批檢測。", "기기 전용 문제가 있습니다. 전처리 위치를 확인할 수 없어 양쪽 검사를 중지했습니다.", "端末限定の課題があります。前処理の場所が不明なため、両側の確認を停止しました。")}</p> :
        <p>{t("先查接口，不发送题面。仅已登记且启用 Render 的本机 vLLM 服务可计数。未知时仍可手动核对。", "Discovery sends no task text. Counting requires a registered loopback vLLM service with Render enabled. Check unknowns manually.", "先查介面，不傳送題面。僅已登記且啟用 Render 的本機 vLLM 服務可計數。未知時仍可手動核對。", "기능 확인 시 문제는 보내지 않습니다. 등록된 로컬 vLLM에서 Render를 켜야 합니다. 알 수 없으면 직접 확인하세요.", "検出時に課題は送りません。登録済みのローカル vLLM で Render が必要です。不明な場合は手動で確認してください。")}</p>}
      <div className={styles.grid}>
        {([0, 1] as const).map(side => {
          const target = side ? plan.candidateId : plan.baselineId;
          const measured = results.find(r => r.row.position === position && r.row.side === side);
          return <div className={styles.lane} key={side} data-length-side={side}>
            <strong>{w.lanes[side]}</strong>
            <div aria-live="polite">
              <p>{w.tokens} · {measured ? measured.row.rendered + " tokens" : w.unknown}</p>
              {measured && <p>{t("可用输入", "Input limit", "可用輸入", "입력 한도", "入力上限")} · {Math.max(0, availableInput(measured.row, settings))} tokens</p>}
              {pending === side && <p>{t("检查中…", "Checking…", "檢查中…", "확인 중…", "確認中…")}</p>}
              {unknown === side && <p>{t("未取得新计数。检查服务后重试。", "No new count. Check the service and retry.", "未取得新計數。檢查服務後重試。", "새 측정값이 없습니다. 서비스를 확인하고 다시 시도하세요.", "新しい値を取得できません。サービスを確認して再試行してください。")}</p>}
            </div>
            {!restricted && /^user-endpoint-[0-9a-f]{24}$/.test(target) &&
              <button type="button" className="analysis-action" disabled={pending !== undefined || !!probe}
                onClick={() => check(side, false)}>{t("检测接口", "Check service", "檢測介面", "서비스 확인", "サービスを確認")} · {w.lanes[side]}</button>}
          </div>;
        })}
      </div>
      {probe && <div className={styles.lane} data-length-confirm>
        <strong>{label(position)} · {w.lanes[probe.side]} · <bdi dir="ltr">{probe.model} · 127.0.0.1:{probe.port}</bdi></strong>
        <p>{t("该服务将收到完整题面和系统提示。回环地址无法证明它不会转发。仅在信任服务时继续。", "This service receives the full task and system message. Loopback services can forward data. Continue only if you trust it.", "該服務將收到完整題面和系統提示。回環位址無法證明它不會轉送。請只在信任時繼續。", "선택한 서비스에 문제와 시스템 메시지를 보냅니다. 로컬 서비스도 외부로 전달할 수 있으니 신뢰할 때만 진행하세요.", "課題全文とシステムメッセージを送ります。ループバックでも転送される可能性があります。信頼できる場合のみ続けてください。")}</p>
        <label className={styles.guard}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>
          {t("允许向该服务发送本题一次", "Send this task to this service once", "允許向此服務傳送本題一次", "이 서비스에 이 문제를 한 번만 전송", "この課題をこのサービスに1回だけ送信します")}</label>
        <button type="button" className="analysis-action" disabled={!consent} onClick={() => check(probe.side, true)}>
          {t("发送并计数", "Send and count", "傳送並計數", "전송 및 측정", "送信して計測")}</button>
      </div>}
      {(probe || pending !== undefined) && <button type="button" className="analysis-action" onClick={cancel}>{w.clear}</button>}
      <p>{t("预留输出", "Reserved output", "預留輸出", "출력 예약", "出力予約")} · {settings.maxTokens} tokens</p>
      {problem && <p role="alert">
        {label(problem.row.position)} · {w.lanes[problem.row.side]} · {exceeds(problem) ?
          t("输入与预留输出超过窗口，双方均暂停。请调整窗口或缩短题面。", "Input plus reserved output exceeds the window. Both sides are paused. Adjust the window or shorten the task.", "輸入與預留輸出超過視窗，雙方均暫停。請調整視窗或縮短題面。", "입력과 출력 예약량이 한도를 초과해 양쪽 모두 중지했습니다. 한도를 조정하거나 문제를 줄이세요.", "入力と出力予約の合計が上限を超えたため両方を停止しました。上限を調整するか課題を短くしてください。") : w.stale}
      </p>}
    </div>
  </details>;
  return { panel, blocked: !!problem || pending !== undefined || !!probe,
    extension: checks.length ? { lengthChecks: checks } : {} };
}

export function LengthReview({ session, log, pilot = false }: {
  session: UpgradeSession; log: StoredBenchmarkLog | null; pilot?: boolean;
}) {
  const t = useInterfaceText();
  const w = words(t);
  const rows = useMemo(() => reviewLengths(session, log, pilot), [session, log, pilot]);
  const [position, setPosition] = useState(1);
  if (!rows.length) return null;
  const tasks = rows[rows.length - 1].task;
  const index = Math.min(position, tasks);
  const issues = rows.filter(r => r.different || r.reported === true);
  const first = issues[0];
  return <details className={"analysis-pane " + styles.panel} data-length-review>
    <summary>{pilot && w.pilot + " · "}{t("实跑输入", "Reported input", "實跑輸入", "실측 입력", "実行時の入力")} · {w.review} {issues.length} / {rows.length}</summary>
    <div className={styles.stack}>
      <p>{t("仅比较同一侧的模板与实跑计数。计数不同不足以判定输入被截断。", "Compare each model with its own render. A count difference alone cannot establish input truncation.", "只比較同一側的範本與實跑計數。計數不同不足以判定輸入被截斷。", "모델별로 템플릿과 실측 입력을 비교합니다. 차이만으로 입력 잘림을 판단할 수 없습니다.", "各モデルのテンプレートと実行時の入力を比較します。差だけでは入力の切り捨てを判断できません。")}</p>
      <label>{w.task}
        <select value={index} onChange={e => setPosition(Number(e.target.value))}>
          {Array.from({ length: tasks }, (_, i) => <option key={i} value={i + 1}>
            {w.task} {i + 1}{issues.some(r => r.task === i + 1) ? " · " + w.review : ""}
          </option>)}
        </select>
      </label>
      {first && first.task !== index && <button className="analysis-action" type="button" onClick={() => setPosition(first.task)}>
        {w.review} · {w.task} {first.task}
      </button>}
      <div className={styles.grid}>
        {rows.filter(r => r.task === index).map(row =>
          <div className={styles.lane} key={row.round * 2 + row.side}>
            <strong>{w.lanes[row.side]} · {t("轮次", "Round", "輪次", "회차", "ラウンド")} {row.round}</strong>
            <p>{w.tokens} · {row.rendered ?? w.unknown}<br/>
              {t("服务收到的输入", "Submitted input", "服務收到的輸入", "제출 입력", "送信時の入力")} · {row.submitted ?? w.unknown}<br/>
              {t("实跑输入", "Reported input", "實跑輸入", "실측 입력", "実行時の入力")} · {row.actual ?? w.unknown}</p>
            <p>{t("服务报告截断", "Service reported truncation", "服務報告截斷", "서비스의 잘림 보고", "サービスによる切り捨て報告")} · {row.reported == null ? w.unknown : row.reported ?
              t("是", "Yes", "是", "예", "はい") : t("否", "No", "否", "아니요", "いいえ")}</p>
            {(row.different || row.reported) && <strong>{w.review}</strong>}
          </div>)}
      </div>
    </div>
  </details>;
}
