"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { BENCHMARK_DEVICE_API_PATH } from "./contracts";
import { parseDeviceReceipt, type Receipt } from "./device-receipt";
import { deviceLanguages, type DeviceLanguage } from "./device-tasks";
import {
  isTrialID,
  readTrialList,
  trialJob,
  ticketLifetime,
  trialMatches,
  trialProfiles,
  type TrialList,
  type TrialProfile,
} from "./trial-profile";
import pane from "./DeviceInsight.module.css";
import css from "./DeviceLaunch.module.css";

function control(
  action: string,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
  deadline = AbortSignal.timeout(5000),
) {
  return fetch(BENCHMARK_DEVICE_API_PATH, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    mode: "same-origin",
    headers: { "x-studio-lab": "device-check", "x-device-action": action, "x-device-protocol": "2", ...headers },
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
}
function stopTicket(id: string) {
  return control("stop", { "x-device-ticket": id }).catch(() => undefined);
}
type Status = "catalog" | "prepare" | "start" | "stopping" | "idle";
type Lease = { id: string; expires: number; version: string };
type Notice =
  | "check-timeout"
  | "run-timeout"
  | "expired"
  | "changed"
  | "unsupported"
  | "pressure"
  | "busy"
  | "cancelled"
  | "uncertain"
  | "unavailable"
  | "upgrade"
  | "invalid";
type Job = { abort: AbortController; ticket?: string; drainTimer?: number };
const drainSeconds = 5;
type Props = {
  language: DeviceLanguage;
  loaded: (receipt: Receipt) => void;
  lock: (busy: boolean) => void;
  reading: boolean;
};

export function DeviceLaunch({ language, loaded, lock, reading }: Props) {
  const t = useInterfaceText();
  const [enabled, setEnabled] = useState(false);
  const [status, phase] = useState<Status>("idle");
  const [notice, inform] = useState<Notice>();
  const [tail, keepTail] = useState<Receipt>();
  const sent = tail?.stages.reduce((n, stage) => n + stage.dispatched, 0);
  const succeeded = tail?.stages.reduce((n, stage) => n + stage.succeeded, 0);
  const [catalog, replace] = useState<TrialList>();
  const [selected, choose] = useState("");
  const [profile, plan] = useState<TrialProfile>("short");
  const [lease, review] = useState<Lease>();
  const [confirmed, confirm] = useState(false);
  const job = useRef<Job | null>(null);
  const ticket = useRef<string | undefined>(undefined);
  const consent = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLButtonElement>(null);
  const showTail = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const current = catalog?.options.find((o) => o.id === selected);
  const busy = status !== "idle";
  const budget = trialProfiles[profile];
  const labels = {
    "check-timeout": t(
      "本机检查超时，未启动推理。请检查 Ollama 后刷新目录。",
      "Local check timed out. No inference started. Check Ollama and refresh the list.",
      "本機檢查逾時，未啟動推理。請檢查 Ollama 後重新整理。",
      "로컬 확인 시간이 초과되었습니다. 추론은 시작되지 않았습니다. Ollama를 확인하고 목록을 새로 고치세요.",
      "端末の確認が時間切れになりました。推論は未開始です。Ollama を確認し、一覧を更新してください。",
    ),
    "run-timeout": t(
      "试跑等待超时，推理可能仍在进行。请先检查 Ollama，再决定是否重试。",
      "Trial timed out. Inference may still be running. Check Ollama before trying again.",
      "試跑等候逾時，推理可能仍在進行。請先檢查 Ollama，再決定是否重試。",
      "시험 대기 시간이 초과되었습니다. 추론이 진행 중일 수 있습니다. 재시도 전에 Ollama를 확인하세요.",
      "試行の待機時間を超えました。推論が続いている可能性があります。再試行の前に Ollama を確認してください。",
    ),
    expired: t(
      "选择已过期，请刷新目录。",
      "Selection expired. Refresh the list.",
      "選擇已過期，請重新整理。",
      "선택이 만료되었습니다. 새로 고치세요.",
      "選択期限が切れました。一覧を更新してください。",
    ),
    changed: t(
      "模型或服务版本已变化，请重新选择。",
      "Model or service changed. Choose again.",
      "模型或服務版本已變更，請重新選擇。",
      "모델 또는 서비스가 변경되었습니다. 다시 선택하세요.",
      "モデルまたはサービスが変更されました。再選択してください。",
    ),
    unsupported: t(
      "无法确认模型支持文本生成。请换一个模型。",
      "Text generation unconfirmed. Try another model.",
      "無法確認文字生成能力，請改選模型。",
      "텍스트 생성 지원을 확인할 수 없습니다. 다른 모델을 선택하세요.",
      "テキスト生成を確認できません。別のモデルを選択してください。",
    ),
    unavailable: t(
      "未读到本机目录，请检查 Ollama 和 11434 端口。",
      "No local inventory. Check Ollama on port 11434.",
      "無法讀取本機目錄，請檢查 Ollama 和連接埠 11434。",
      "Ollama와 포트 11434를 확인하세요.",
      "Ollama とポート 11434 を確認してください。",
    ),
    cancelled: t(
      "已取消检查，未启动推理。",
      "Check cancelled. No inference started.",
      "已取消檢查，未啟動推論。",
      "확인을 취소했습니다. 추론은 시작되지 않았습니다.",
      "確認をキャンセルしました。推論は未開始です。",
    ),
    uncertain: t(
      "无法确认推理是否停止。重试前请检查 Ollama。",
      "Inference may still be running. Check Ollama before retrying.",
      "無法確認推論是否停止。重試前請檢查 Ollama。",
      "추론이 진행 중일 수 있습니다. 재시도 전에 Ollama를 확인하세요.",
      "推論が続いている可能性があります。再試行の前に Ollama を確認してください。",
    ),
    upgrade: t(
      "界面与服务版本不同，请更新后重新打开。",
      "Update both the service and the app, then reopen.",
      "介面與服務版本不同，請更新後重新開啟。",
      "서비스와 앱을 모두 업데이트한 후 다시 여세요.",
      "サービスとアプリを更新し、再度開いてください。",
    ),
    busy: t(
      "另一次试跑尚未结束或检查过于频繁，请稍后重试。",
      "Another trial is active or the check limit was reached. Try later.",
      "其他試跑尚未結束或檢查過於頻繁，請稍後再試。",
      "다른 시험이 진행 중이거나 너무 자주 확인했습니다. 나중에 다시 시도하세요.",
      "他の試行中または確認回数の上限です。しばらくして再試行してください。",
    ),
    pressure: t(
      "未确认内存压力正常，未启动推理。请稍后再检查。",
      "Normal memory pressure unconfirmed. No inference started. Check later.",
      "無法確認記憶體壓力正常，未啟動推論。請稍後再檢查。",
      "정상 메모리 상태가 확인되지 않아 시작하지 않았습니다. 나중에 다시 확인하세요.",
      "メモリ負荷が正常か確認できないため未実行です。後で確認してください。",
    ),
    invalid: t(
      "返回的记录与本次试跑不符，已停止导入。",
      "Trial details differ. Report not loaded.",
      "記錄與試跑不符，已停止匯入。",
      "기록이 일치하지 않아 가져오지 않았습니다.",
      "試行と記録が一致しないため読み込みませんでした。",
    ),
  };
  const steps = {
    catalog: t(
      "正在读取本机目录…",
      "Reading local inventory…",
      "正在讀取本機目錄…",
      "로컬 목록 확인 중…",
      "一覧を読み込み中…",
    ),
    prepare: t(
      "正在检查模型能力…",
      "Checking capabilities…",
      "正在檢查模型能力…",
      "모델 기능 확인 중…",
      "モデルの機能を確認中…",
    ),
    start: t(
      "正在核对版本并试跑…",
      "Verifying versions and running…",
      "正在核對版本並試跑…",
      "버전 확인 및 실행 중…",
      "バージョンを確認して試行中…",
    ),
    stopping: t(
      `已请求停止，最多等 ${drainSeconds} 秒接收已发送请求的结果。`,
      `Stop requested. Waiting up to ${drainSeconds} s for results from requests already sent.`,
      `已要求停止，最多等候 ${drainSeconds} 秒接收已送出請求的結果。`,
      `중지를 요청했습니다. 이미 보낸 요청의 결과를 최대 ${drainSeconds}초 기다립니다.`,
      `停止をリクエストしました。送信済みの結果を最大 ${drainSeconds} 秒待ちます。`,
    ),
  };
  useEffect(() => {
    if (location.hostname !== "127.0.0.1") return;
    const abort = new AbortController();
    void control("available", {}, abort.signal)
      .then(async (res) => {
        if (!res.ok) return;
        const info = await res.json();
        if (info.enabled && !abort.signal.aborted) {
          setEnabled(true);
          if (info.protocol !== 2) inform("upgrade");
        }
      })
      .catch(() => {});
    return () => {
      abort.abort();
      window.clearTimeout(job.current?.drainTimer);
      job.current?.abort.abort();
      job.current = null;
      if (ticket.current) void stopTicket(ticket.current);
      ticket.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) (showTail.current ?? list.current)?.focus();
  }, [busy]);
  useEffect(() => {
    if (!lease || busy) return;
    consent.current?.focus();
    const timer = window.setTimeout(
      () => {
        if (job.current || ticket.current !== lease.id) return;
        ticket.current = undefined;
        void stopTicket(lease.id);
        confirm(false);
        review(undefined);
        replace(undefined);
        choose("");
        inform("expired");
      },
      Math.max(0, lease.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [lease, busy]);

  function reset() {
    const id = ticket.current;
    ticket.current = undefined;
    if (id) void stopTicket(id);
    keepTail(undefined);
    review(undefined);
    confirm(false);
    choose("");
    replace(undefined);
    inform(undefined);
  }
  function finish() {
    window.clearTimeout(job.current?.drainTimer);
    job.current = null;
    phase("idle");
    lock(false);
  }
  async function run(action: "catalog" | "prepare" | "start") {
    if (job.current || reading || notice === "upgrade") return;
    if (action !== "catalog" && !current) return;
    if (action === "start" && (!lease || !confirmed || ticket.current !== lease.id)) return;
    if (action === "start" && lease && lease.expires <= Date.now()) {
      reset();
      inform("expired");
      return;
    }
    if (action === "catalog") reset();
    const work: Job = trialJob(action, lease?.id);
    const headers: Record<string, string> = {};
    if (action === "prepare") {
      headers["x-device-choice"] = selected;
      headers["x-device-language"] = language;
      headers["x-device-profile"] = profile;
    }
    if (action === "start" && lease) {
      headers["x-device-ticket"] = lease.id;
      headers["x-device-confirm"] = "local-ollama";
    }
    job.current = work;
    inform(undefined);
    phase(action);
    lock(true);
    // A timeout after start cannot prove whether the service received the request.
    const timedOut = action === "start" ? "run-timeout" : "check-timeout";
    const deadline = AbortSignal.timeout(action === "start" ? budget.maxSeconds * 1000 + 18000 : 12000);
    // A slow transport or response decoder may outlive its aborted signal.
    // Expire this job independently. The existing identity checks ignore late results.
    const expire = () => {
      if (job.current !== work) return;
      work.abort.abort();
      reset();
      finish();
      inform(work.drainTimer !== undefined ? "uncertain" : timedOut);
    };
    deadline.addEventListener("abort", expire, { once: true });
    try {
      const res = await control(action, headers, work.abort.signal, deadline);
      if (job.current !== work) return;
      if (!res.ok) {
        const reason = (await res.json()).reason;
        if (job.current !== work) return;
        reset();
        if (work.drainTimer !== undefined || (action === "start" && reason === "cancelled")) {
          inform("uncertain");
          return;
        }
        if (reason === "timeout") {
          inform(timedOut);
          return;
        }
        inform(
          reason !== "check-timeout" &&
            reason !== "run-timeout" &&
            Object.hasOwn(labels, reason) &&
            typeof reason === "string" &&
            !(action === "start" && reason === "unavailable")
            ? (reason as Notice)
            : action === "start"
              ? "uncertain"
              : "unavailable",
        );
        return;
      }
      if (action === "start" && current && lease) {
        const receipt = await parseDeviceReceipt(new File([await res.blob()], "local-check.json"));
        const valid = await trialMatches(receipt, current.label, language, profile, {
          version: lease.version,
          quantization: current.quantization,
        });
        if (job.current !== work) return;
        ticket.current = undefined;
        if (!valid) {
          reset();
          inform("invalid");
          return;
        }
        if (work.drainTimer !== undefined) {
          // Cancellation never replaces the user's report, even if completion won the race.
          reset();
          keepTail(receipt);
          inform("uncertain");
          return;
        }
        loaded(receipt);
      } else {
        const data = await res.json();
        if (job.current !== work) return;
        if (action === "catalog") {
          replace(readTrialList(data));
          return;
        }
        if (
          !isTrialID(data.ticket) ||
          data.ttlMs !== ticketLifetime ||
          typeof data.version !== "string" ||
          !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(data.version)
        )
          throw Error();
        ticket.current = data.ticket;
        review({ id: data.ticket, version: data.version, expires: Date.now() + data.ttlMs });
      }
    } catch {
      if (job.current === work) {
        reset();
        inform(deadline.aborted ? timedOut : action === "start" ? "uncertain" : "unavailable");
      }
    } finally {
      deadline.removeEventListener("abort", expire);
      if (job.current === work) finish();
    }
  }
  function stop() {
    const work = job.current;
    if (!work || work.drainTimer !== undefined) return;
    restoreFocus.current = true;
    if (!work.ticket) {
      work.abort.abort();
      reset();
      finish();
      inform("cancelled");
      return;
    }
    // "stop" only acknowledges the request. Keep the original "start" response
    // alive and the UI locked until its receipt is checked or the wait expires.
    phase("stopping");
    ticket.current = undefined;
    work.drainTimer = window.setTimeout(() => {
      if (job.current !== work) return;
      work.abort.abort();
      reset();
      finish();
      inform("uncertain");
    }, drainSeconds * 1000);
    void stopTicket(work.ticket);
  }
  if (!enabled) return null;
  return (
    <section className={"analysis-pane " + pane.pane + " " + css.trial} data-local-trial="">
      <h2>
        <StudioIcon name="device" size={18} />
        {t(
          "在本机试跑 4 道收据题",
          "Try four receipt tasks locally",
          "在本機試跑 4 道收據題",
          "로컬 영수증 4문제 시험",
          "ローカルでレシート4問を試す",
        )}
      </h2>
      <p>
        {t(
          "从本机 Ollama 选择已安装的模型。读取目录和检查能力不会发起推理。",
          "Choose an installed Ollama model. Listing and checking models do not start inference.",
          "從本機 Ollama 選擇已安裝的模型。讀取目錄與檢查能力不會啟動推論。",
          "설치된 Ollama 모델을 선택하세요. 목록 및 기능 확인 시 추론하지 않습니다.",
          "インストール済みの Ollama モデルを選択します。一覧と機能の確認では推論しません。",
        )}
      </p>
      {notice !== "upgrade" && (
        <div className={pane.flex}>
          <button
            ref={list}
            className="analysis-action"
            disabled={busy || reading}
            type="button"
            data-trial-list=""
            onClick={() => void run("catalog")}
          >
            <StudioIcon name="refresh" size={14} />
            {catalog
              ? t("刷新目录", "Refresh list", "重新整理", "새로 고침", "一覧を更新")
              : t("读取本机目录", "List local models", "讀取本機目錄", "로컬 목록 읽기", "一覧を読み込む")}
          </button>
          {catalog && (
            <button type="button" className="analysis-action" disabled={busy} onClick={reset}>
              {t(
                "清除选择与目录",
                "Clear selection and list",
                "清除選擇與目錄",
                "선택 및 목록 지우기",
                "選択と一覧を消去",
              )}
            </button>
          )}
        </div>
      )}
      {catalog && (
        <>
          {!catalog.options.length && (
            <p role="status">
              {t(
                "没有可核对的本地模型。请先在 Ollama 安装本地 GGUF 模型。",
                "No verifiable local models. Install a local GGUF model in Ollama first.",
                "沒有可核對的本機模型。請先在 Ollama 安裝本機 GGUF 模型。",
                "확인할 모델이 없습니다. Ollama에 로컬 GGUF 모델을 설치하세요.",
                "確認できるモデルがありません。Ollama にローカル GGUF モデルをインストールしてください。",
              )}
            </p>
          )}
          {catalog.excluded > 0 && (
            <p>
              {t(
                "已排除云端、重名或资料不全的条目",
                "Excluded remote, ambiguous or incomplete entries",
                "已排除雲端、重名或資料不足的項目",
                "원격·중복·정보 부족 항목 제외",
                "外部・同名・情報不足の項目を除外",
              )}{" "}
              · {catalog.excluded}
            </p>
          )}
          {catalog.options.length > 0 && (
            <>
              <div className={pane.box}>
                <label>
                  {t("本机模型", "Local model", "本機模型", "로컬 모델", "ローカルモデル")}
                  <select
                    disabled={busy || !!lease}
                    value={selected}
                    data-trial-model=""
                    onChange={(e) => choose(e.currentTarget.value)}
                  >
                    <option value="">
                      {t("请选择模型", "Choose a model", "請選擇模型", "모델 선택", "モデルを選択")}
                    </option>
                    {catalog.options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t(
                    "单次超时 / 总预算",
                    "Request / total timeout",
                    "單次逾時 / 總預算",
                    "요청 / 전체 제한 시간",
                    "リクエスト / 全体の上限",
                  )}
                  <select
                    data-trial-profile=""
                    disabled={busy || !!lease}
                    value={profile}
                    onChange={(e) => plan(e.currentTarget.value as TrialProfile)}
                  >
                    <option value="short">{t("短测", "Quick", "短測", "짧게", "短時間")} · 20 s / 45 s</option>
                    <option value="extended">
                      {t("慢启动", "Slow start", "慢啟動", "느린 시작", "起動に余裕")} · 60 s / 100 s
                    </option>
                  </select>
                </label>
              </div>
              {current && (
                <>
                  <div className={css.info}>
                    <strong>{current.label}</strong>
                    <p>
                      {current.quantization} · {(current.bytes / 2 ** 30).toFixed(2)} GiB · {deviceLanguages[language]}
                      {lease && " · Ollama " + lease.version}
                    </p>
                    <p>
                      {t(
                        "文件大小不代表内存占用。预热 1 次，再依次测 4 题。每题 5 秒内答对才达标。",
                        "File size differs from memory use. One warm-up, then four sequential tasks. Each must be correct within 5 s.",
                        "檔案大小不等於記憶體用量。預熱 1 次，再依序測 4 題，每題需在 5 秒內答對。",
                        "파일 크기와 메모리 사용량은 다릅니다. 예열 후 4문제를 순서대로 풉니다. 각 문제는 5초 안에 맞혀야 합니다.",
                        "ファイル容量と所要メモリは異なります。予熱後、4問を順に実行します。各問5秒以内の正解が必要です。",
                      )}
                    </p>
                  </div>
                  {!lease && !busy && (
                    <button
                      type="button"
                      data-trial-prepare=""
                      className="analysis-action"
                      disabled={reading}
                      onClick={() => void run("prepare")}
                    >
                      {t(
                        "检查模型能力",
                        "Check model capabilities",
                        "檢查模型能力",
                        "모델 기능 확인",
                        "モデルの機能を確認",
                      )}
                    </button>
                  )}
                  {lease && !busy && (
                    <>
                      <p>
                        {t(
                          "支持文本生成。请在 45 秒内确认，过期后重新读取目录。",
                          "Text generation supported. Confirm within 45 s or refresh the list.",
                          "支援文字生成。請在 45 秒內確認，逾期請重新整理。",
                          "텍스트 생성을 지원합니다. 45초 안에 확인하거나 목록을 새로 고치세요.",
                          "テキスト生成に対応しています。45秒以内に確認するか、一覧を更新してください。",
                        )}
                      </p>
                      <label>
                        <input
                          ref={consent}
                          type="checkbox"
                          checked={confirmed}
                          onChange={(e) => confirm(e.currentTarget.checked)}
                        />
                        {t(
                          "我已确认 11434 端口在本机推理，不转发至远端。",
                          "I verified that port 11434 runs locally without forwarding to a remote service.",
                          "我已確認 11434 連接埠在本機推論，不轉送至遠端。",
                          "11434 포트에서 원격 전달 없이 로컬 추론하는 것을 확인했습니다.",
                          "ポート11434で外部転送せずローカル推論することを確認しました。",
                        )}
                      </label>
                      <button
                        className="analysis-action"
                        type="button"
                        disabled={!confirmed || reading}
                        data-trial-start=""
                        onClick={() => void run("start")}
                      >
                        {t("开始试跑", "Start trial", "開始試跑", "시범 실행 시작", "試行を開始")}
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      {(busy || notice) && (
        <p role="status" aria-atomic="true" data-trial-status={busy ? status : notice}>
          {tail && (
            <strong data-trial-tail="">
              {t(
                `已收到试跑记录。正式测试发出 ${sent} 题，成功返回 ${succeeded} 题。`,
                `Trial record received. ${sent} tasks sent, ${succeeded} successful responses.`,
                `已收到試跑記錄。正式測試送出 ${sent} 題，成功回傳 ${succeeded} 題。`,
                `시험 기록을 받았습니다. 본 시험 전송 ${sent}건, 응답 성공 ${succeeded}건.`,
                `試行記録を受信しました。本番の送信 ${sent} 件、応答成功 ${succeeded} 件。`,
              )}{" "}
            </strong>
          )}
          {status !== "idle" ? steps[status] : notice && labels[notice]}
        </p>
      )}
      {tail && (
        <button
          ref={showTail}
          type="button"
          className="analysis-action"
          disabled={busy || reading}
          onClick={() => loaded(tail)}
          data-trial-view=""
        >
          {t("查看试跑记录", "View trial record", "檢視試跑記錄", "시험 기록 보기", "試行記録を見る")}
        </button>
      )}
      {busy && (
        <button
          type="button"
          className="analysis-action"
          disabled={status === "stopping"}
          onClick={stop}
          data-trial-stop=""
        >
          {status === "start" || status === "stopping"
            ? t("请求停止", "Request stop", "要求停止", "중지 요청", "停止を依頼")
            : t("取消检查", "Cancel check", "取消檢查", "확인 취소", "確認をキャンセル")}
        </button>
      )}
    </section>
  );
}
