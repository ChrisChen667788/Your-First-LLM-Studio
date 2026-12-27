"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { DEVICE_PRESSURE_API_PATH } from "./contracts";
import type { Receipt } from "./device-receipt";
import {
  assess,
  prepareRetry,
  reading,
  remaining,
  repeatBudget,
  sampleLimit,
  type Reading,
  type RetryMode,
} from "./pressure-recheck";
import pane from "./DeviceInsight.module.css";
import css from "./PressureRecheck.module.css";

type Attempt = Awaited<ReturnType<typeof prepareRetry>>;
type State =
  "idle" | "sampling" | "preparing" | "disabled" | "missing" | "cancelled" | "failed" | ReturnType<typeof assess>;
function wait(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, 1000);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function save(attempt: Attempt) {
  const item = document.createElement("a");
  const url = URL.createObjectURL(new Blob([JSON.stringify(attempt.plan, null, 2)], { type: "application/json" }));
  item.href = url;
  item.download = attempt.file;
  item.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function PressureSession({ report }: { report: Receipt }) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const budget = repeatBudget(report);
  const [mode, setMode] = useState<RetryMode>(budget.reduced ? "short" : "original");
  const [samples, setSamples] = useState<Reading[]>([]);
  const [state, setState] = useState<State>("idle");
  const [confirmed, setConfirmed] = useState(false);
  const [attempt, setAttempt] = useState<Attempt>();
  const pending = useRef<AbortController | null>(null);
  const busy = state === "sampling" || state === "preparing";
  const mismatch = report.stopped === "artifact-mismatch" || report.artifact?.status === "changed";

  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== "hidden") return;
      pending.current?.abort();
      pending.current = null;
      setAttempt(undefined);
      setConfirmed(false);
      setState((s) => (s === "idle" || s === "disabled" ? s : "cancelled"));
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      pending.current?.abort();
      pending.current = null;
    };
  }, []);
  useEffect(() => {
    if (!samples.length || !["stable", "warning", "single", "inconsistent"].includes(state)) return;
    const timer = setTimeout(
      () => {
        setState("stale");
        setAttempt(undefined);
        setConfirmed(false);
      },
      Math.ceil(remaining(samples[0], Date.now(), performance.now())),
    );
    return () => clearTimeout(timer);
  }, [samples, state]);

  async function sample(count: number, prepare = false) {
    if (pending.current) return;
    if (prepare && (!confirmed || mismatch || state !== "stable")) return;
    const job = new AbortController();
    pending.current = job;
    const rows = prepare ? [...samples] : [];
    setState(prepare ? "preparing" : "sampling");
    if (!prepare) setSamples([]);
    setConfirmed(false);
    setAttempt(undefined);
    try {
      if (prepare && assess(rows, Date.now(), performance.now()) !== "stable") {
        setState("stale");
        return;
      }
      for (let i = 0; i < count; i++) {
        if (i) await wait(job.signal);
        if (job.signal.aborted) return;
        const response = await fetch(DEVICE_PRESSURE_API_PATH, {
          method: "POST",
          cache: "no-store",
          redirect: "error",
          headers: { "x-studio-lab": "device-check", "x-device-action": "pressure" },
          signal: AbortSignal.any([job.signal, AbortSignal.timeout(4000)]),
        });
        if (job.signal.aborted) return;
        if (!response.ok) {
          setState(response.status === 403 ? "disabled" : "missing");
          return;
        }
        const data = await response.json();
        if (job.signal.aborted) return;
        const value = reading(data, Date.now(), performance.now());
        if (!value) {
          setState("missing");
          return;
        }
        rows.push(value);
        setSamples([...rows]);
        const status = assess(rows, Date.now(), performance.now());
        if (status !== "single" && status !== "stable") {
          setState(status);
          return;
        }
        if (i === count - 1) {
          if (prepare) {
            if (status !== "stable") {
              setState("missing");
              return;
            }
            try {
              const result = await prepareRetry(report, mode);
              if (job.signal.aborted) return;
              if (assess(rows, Date.now(), performance.now()) !== "stable") {
                setState("stale");
                return;
              }
              setAttempt(result);
            } catch {
              if (!job.signal.aborted) setState("failed");
              return;
            }
          }
          setState(status);
        }
      }
    } catch {
      if (!job.signal.aborted) setState("missing");
    } finally {
      if (pending.current === job) pending.current = null;
    }
  }
  const hints: Record<string, string> = {
    "artifact-mismatch": t(
      "模型文件或引擎版本不符。请先核对安装版本，再新建测试。",
      "Model or engine mismatch. Verify the installation before starting a new test.",
      "模型檔案或引擎版本不符。請先核對安裝版本，再建立測試。",
      "모델 또는 엔진이 다릅니다. 설치 버전을 확인한 후 새로 테스트하세요.",
      "モデルまたはエンジンが一致しません。インストール内容を確認後、新規テストを作成してください。",
    ),
    "pressure-unavailable": t(
      "请先恢复内存读数。",
      "Restore pressure readings first.",
      "請先恢復記憶體讀數。",
      "메모리 측정 상태를 먼저 복구하세요.",
      "先にメモリ計測の状態を確認してください。",
    ),
    "memory-pressure": t(
      "请等内存压力恢复正常，再检查本机。",
      "Wait for memory pressure to return to normal, then check this computer.",
      "請等記憶體壓力恢復正常，再檢查本機。",
      "메모리 압력이 정상으로 돌아오면 이 컴퓨터를 확인하세요.",
      "メモリ負荷が正常に戻ったら、この端末を確認してください。",
    ),
    "unsafe-escalation": t(
      "升档前读数不稳定。先核对内存和低负载结果。",
      "Pressure checks blocked a higher load. Review memory and lighter windows first.",
      "升級負載前讀數不穩。請先核對記憶體與低負載結果。",
      "부하 증가가 중단되었습니다. 메모리와 낮은 부하의 결과를 확인하세요.",
      "負荷を上げる前の計測が不安定です。メモリと低負荷時の結果を確認してください。",
    ),
    "window-below-target": t(
      "请先查看超时和错答，检查当前目标能否达到。",
      "Review late and incorrect answers before reassessing the target.",
      "請先檢視逾時與錯答，確認目前目標能否達成。",
      "시간 초과와 오답을 살펴본 후 목표를 검토하세요.",
      "遅延と誤答を確認して目標を見直してください。",
    ),
    cancelled: t(
      "客户端已停止。请确认服务端的上一轮请求也已结束。",
      "The client stopped. Confirm the previous requests have ended on the server.",
      "用戶端已停止。請確認伺服器端的上一輪請求也已結束。",
      "클라이언트가 중지되었습니다. 서버의 이전 요청도 끝났는지 확인하세요.",
      "クライアントは停止済みです。サーバー側でも前のリクエストが終了したか確認してください。",
    ),
    budget: t(
      "本轮超过时间预算。先核对服务速度与窗口数。",
      "The time budget expired. Check the service speed and window count.",
      "本次已超出時間預算。請先核對服務速度與視窗數。",
      "시간 한도를 넘었습니다. 서비스 속도 및 구간 수를 확인하세요.",
      "制限時間を超過しました。サービスの速度と区間数を確認してください。",
    ),
    "warmup-failed": t(
      "请核对模型、端口与预热响应。",
      "Check the model, port and warmup response.",
      "請核對模型、連接埠與預熱回應。",
      "모델과 포트, 예열 응답을 확인하세요.",
      "モデル、ポート、ウォームアップ応答を確認してください。",
    ),
    "stage-failed": t(
      "请核对失败请求，等服务恢复并空闲。",
      "Review the failed request and wait for the service to recover and become idle.",
      "請核對失敗的請求，等待服務恢復並閒置。",
      "실패한 요청을 검토하고 서비스가 복구될 때까지 기다리세요.",
      "失敗したリクエストを確認し、サービスが復旧して待機状態になるまでお待ちください。",
    ),
  };
  const status = {
    idle: t("尚未检查。", "Not checked yet.", "尚未檢查。", "아직 확인하지 않았습니다.", "未確認です。"),
    sampling: t("正在检查", "Checking", "正在檢查", "확인 중", "確認中") + " · " + samples.length + "/" + sampleLimit,
    single: t(
      "当前读数正常。准备重试前请连续检查。",
      "Normal now. Collect three samples before preparing a retry.",
      "目前讀數正常。準備重試前請連續檢查。",
      "현재 정상입니다. 재시도 전 연속 확인하세요.",
      "現在は正常です。再試行の準備には連続計測を行ってください。",
    ),
    stable: t(
      "连续读数正常，仅代表当前控制机。",
      "Consecutive readings are normal on this controller only.",
      "連續讀數正常，僅代表目前控制機。",
      "이 컴퓨터의 연속 측정값만 정상입니다.",
      "この端末での連続計測は正常です。",
    ),
    stale: t(
      "读数已过期，请重新检查。",
      "Readings expired. Check again.",
      "讀數已過期，請重新檢查。",
      "측정이 만료되었습니다. 다시 확인하세요.",
      "計測の有効期限が切れました。再確認してください。",
    ),
    warning: t(
      "内存压力升高。请稍后重新检查。",
      "Memory pressure is high. Check again later.",
      "記憶體壓力升高。請稍後重新檢查。",
      "메모리 압력이 높습니다. 나중에 다시 확인하세요.",
      "メモリ負荷が高まっています。後で再確認してください。",
    ),
    inconsistent: t(
      "读数来源或时间不一致，请重新检查。",
      "Reading sources or times are inconsistent. Check again.",
      "讀數來源或時間不一致，請重新檢查。",
      "측정 출처나 시간이 다릅니다. 다시 확인하세요.",
      "計測元または時刻が一致しません。再確認してください。",
    ),
    missing: t(
      "没有有效读数。请确认本机传感器与服务状态。",
      "No valid reading. Check the local sensor and service.",
      "沒有有效讀數。請確認本機感測器與服務狀態。",
      "유효한 측정값이 없습니다. 센서와 서비스를 확인하세요.",
      "有効な計測値がありません。端末のセンサーとサービスを確認してください。",
    ),
    cancelled: t(
      "检查已取消。",
      "Check cancelled.",
      "檢查已取消。",
      "확인이 취소되었습니다.",
      "確認をキャンセルしました。",
    ),
    disabled: t(
      "请在已启用设备自测的本机通过 127.0.0.1 打开，或在目标设备上使用命令行。",
      "Open via 127.0.0.1 on a host with local checks enabled, or use the CLI on the target device.",
      "請在已啟用裝置自測的本機透過 127.0.0.1 開啟，或在目標裝置上使用命令列。",
      "기기 테스트를 활성화한 컴퓨터에서 127.0.0.1로 열거나 대상 기기에서 명령줄을 사용하세요.",
      "端末テストを有効にして 127.0.0.1 で開くか、対象の端末で CLI を使用してください。",
    ),
    preparing: t(
      "正在复核压力与配方…",
      "Rechecking pressure and recipe…",
      "正在複核壓力與設定…",
      "압력 및 설정 재확인 중…",
      "負荷と設定を再確認中…",
    ),
    failed: t(
      "无法生成配方。请使用支持 Web Crypto 的本机浏览器。",
      "Could not create a recipe. Use a local browser with Web Crypto.",
      "無法產生設定。請使用支援 Web Crypto 的本機瀏覽器。",
      "설정을 만들 수 없습니다. Web Crypto를 지원하는 로컬 브라우저를 사용하세요.",
      "設定を作成できません。Web Crypto 対応のローカルブラウザーを使用してください。",
    ),
  } satisfies Record<State, string>;
  const labels = {
    normal: t("正常", "Normal", "正常", "정상", "正常"),
    warning: t("警告", "Warning", "警告", "경고", "警告"),
    critical: t("严重", "Critical", "嚴重", "심각", "深刻"),
  };
  const original = t("原配方", "Original recipe", "原設定", "원본 설정", "元の設定");
  const reduced = t("缩小负载", "Reduced load", "縮小負載", "부하 축소", "低負荷");
  return (
    <div className={css.body}>
      <p>{hints[mismatch ? "artifact-mismatch" : report.stopped!]}</p>
      <dl className={css.metrics}>
        <div>
          <dt>
            {original} · {t("最多请求", "Max requests", "最多請求", "최대 요청", "最大リクエスト数")}
          </dt>
          <dd data-retry-original="">{budget.original}</dd>
        </div>
        {budget.reduced && (
          <div>
            <dt>
              {reduced} · {t("最多请求", "Max requests", "最多請求", "최대 요청", "最大リクエスト数")}
            </dt>
            <dd data-retry-short="">{budget.short}</dd>
          </div>
        )}
      </dl>
      <p>
        {t(
          "各含一次预热，从第一窗重跑。缩小负载只检查服务能否响应，不能复现原并发结果。",
          "Each plan starts over with one warmup. A reduced load checks responsiveness only and cannot reproduce the original concurrency result.",
          "各含一次預熱，從第一個視窗重跑。縮小負載僅檢查服務能否回應，無法重現原並行結果。",
          "예열 1회를 포함해 첫 구간부터 다시 시작합니다. 낮은 부하는 응답 확인용이며 기존 동시성 결과를 재현하지 않습니다.",
          "いずれもウォームアップ1回を含み、最初の区間から開始します。低負荷では応答のみを確認し、元の同時実行の結果は再現できません。",
        )}
      </p>
      <p>
        {t(
          "仅检查运行 Studio 的电脑，不读取推理服务器状态，不启动模型。读数有效期 30 秒。",
          "Checks the computer running Studio only. It does not inspect the inference server or run a model. Readings expire after 30 seconds.",
          "僅檢查執行 Studio 的電腦，不讀取推論伺服器狀態，不啟動模型。讀數有效期 30 秒。",
          "Studio를 실행하는 컴퓨터만 확인합니다. 추론 서버를 조회하거나 모델을 실행하지 않습니다. 측정값은 30초간 유효합니다.",
          "Studio を実行中の端末のみを確認します。推論サーバーの状態確認やモデル実行は行いません。計測値は30秒間有効です。",
        )}
      </p>
      <div className={pane.flex}>
        <button
          className="analysis-action"
          type="button"
          data-sample="once"
          disabled={busy}
          onClick={() => void sample(1)}
        >
          {t("检查当前压力", "Check now", "檢查目前壓力", "현재 확인", "現在の負荷を確認")}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-sample="series"
          disabled={busy}
          onClick={() => void sample(sampleLimit)}
        >
          {t("连续检查 3 次", "Check 3 times", "連續檢查 3 次", "3회 연속 확인", "3回連続で確認")}
        </button>
        {busy && (
          <button
            type="button"
            className="analysis-action"
            data-cancel-sample=""
            onClick={() => {
              pending.current?.abort();
              pending.current = null;
              setState("cancelled");
              setConfirmed(false);
              setAttempt(undefined);
            }}
          >
            {t("取消检查", "Cancel check", "取消檢查", "확인 취소", "確認をキャンセル")}
          </button>
        )}
      </div>
      <p role="status" data-pressure-status={state}>
        <span
          className="analysis-badge"
          data-tone={
            state === "stable" ? "good" : state === "warning" ? "bad" : state === "idle" || busy ? undefined : "warn"
          }
        >
          {status[state]}
        </span>
      </p>
      {samples.length > 0 && (
        <ul className={css.readings}>
          {samples.map((s, i) => (
            <li key={i} className={css.sample}>
              <time dateTime={new Date(s.at).toISOString()}>
                {new Date(s.at).toLocaleTimeString(locale, { hour12: false })}
              </time>
              <span>
                {s.sensor === "darwin-vm"
                  ? "macOS VM"
                  : t(
                      "可用内存占比",
                      "Available memory ratio",
                      "可用記憶體比例",
                      "가용 메모리 비율",
                      "空きメモリ比率",
                    )}
              </span>
              <strong>{labels[s.level]}</strong>
            </li>
          ))}
        </ul>
      )}
      {state === "stable" && !mismatch && !attempt && (
        <div className={`${pane.box} ${css.actions}`}>
          {budget.reduced && (
            <label>
              {t("重试方案", "Retry plan", "重試方案", "재시도 계획", "再試行プラン")}
              <select
                data-retry-mode=""
                value={mode}
                onChange={(event) => {
                  setMode(event.target.value as RetryMode);
                  setConfirmed(false);
                }}
              >
                <option value="short">
                  {reduced} · {budget.short}
                </option>
                <option value="original">
                  {original} · {budget.original}
                </option>
              </select>
            </label>
          )}
          <label>
            <input
              data-pressure-confirm=""
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {t(
              "上轮已结束，服务空闲，模型和版本已核对。",
              "The last run ended. The service is idle and I verified the model and version.",
              "上輪已結束，服務閒置，模型與版本已核對。",
              "이전 실행이 끝났고 서비스가 유휴 상태이며 모델과 버전을 확인했습니다.",
              "前回の処理が終了し、サービスの待機状態とモデル・バージョンを確認しました。",
            )}
          </label>
          <button
            type="button"
            className="analysis-action"
            data-prepare-retry=""
            disabled={!confirmed}
            onClick={() => void sample(1, true)}
          >
            {t("准备独立复测", "Prepare separate retry", "準備獨立複測", "별도 재시도 준비", "個別の再試行を準備")}
          </button>
        </div>
      )}
      {attempt && state === "stable" && (
        <div className={css.attempt}>
          <strong>
            {mode === "short" ? reduced : original} · {attempt.id.slice(0, 8)}
          </strong>
          <p>
            {t(
              "配方含公开题和来源编号。将文件放入项目根目录，替换 MODEL_ID 与端口，确认压力正常后手动运行。结果另存，运行编号由命令行生成。",
              "The recipe contains public tasks and a source ID. Place it in the project root, replace MODEL_ID and the port, check pressure and run manually. The CLI creates a separate result and run ID.",
              "設定含公開題與來源編號。將檔案放入專案根目錄，替換 MODEL_ID 與連接埠，確認壓力正常後手動執行。結果另存，執行編號由命令列產生。",
              "공개 문제와 출처 ID가 포함된 설정을 프로젝트 루트에 저장하세요. MODEL_ID와 포트를 바꾸고 압력을 확인한 후 수동으로 실행하세요. CLI에서 별도 결과와 실행 ID를 만듭니다.",
              "公開問題と元の実行 ID を含む設定をプロジェクト直下に保存し、MODEL_ID とポートを置き換え、負荷を確認後に手動実行してください。CLI で別の結果と実行 ID が生成されます。",
            )}
          </p>
          <button
            type="button"
            className="analysis-action"
            data-retry-download=""
            onClick={() => {
              if (assess(samples, Date.now(), performance.now()) !== "stable") {
                setState("stale");
                setAttempt(undefined);
                return;
              }
              save(attempt);
            }}
          >
            {t("下载本次配方", "Download retry recipe", "下載本次設定", "재시도 설정 다운로드", "再試行設定を保存")}
          </button>
          <code>{attempt.command}</code>
        </div>
      )}
    </div>
  );
}

export function PressureRecheck({ report }: { report: Receipt }) {
  const [open, setOpen] = useState(false);
  const t = useInterfaceText();
  return (
    <details
      className={`analysis-pane ${pane.pane}`}
      data-pressure-recheck=""
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="analysis-title">
          <StudioIcon name="restore" size={16} />
          {t(
            "中断后检查压力与重试预算",
            "Check memory and retry budget after interruption",
            "中斷後檢查記憶體壓力與重試預算",
            "중단 후 메모리 및 재시도 예산 확인",
            "中断後のメモリ負荷と再試行回数を確認",
          )}
        </span>
      </summary>
      {open && <PressureSession report={report} />}
    </details>
  );
}
