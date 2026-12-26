"use client";

import { useEffect, useId, useRef, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import type { UserManagedEndpoint } from "@/features/runtime/user-managed-endpoints";
import { BENCHMARK_ENDPOINTS_API_PATH } from "./contracts";
import type { ProbeResult } from "./endpoint-probe";
import { probeLimits } from "./probe-limits";

function describe(t: ReturnType<typeof useInterfaceText>, status: ProbeResult["status"]) {
  switch (status) {
    case "confirmed":
      return t(
        "收到 7，返回的模型名一致。仅确认本次通信。",
        "Received 7 with the requested model name. Connection only.",
        "收到 7，回傳的模型名稱一致。僅確認本次通訊。",
        "7을 받았고 모델명이 일치합니다. 이번 연결만 확인했습니다.",
        "7 を受信し、モデル名も一致しました。今回の通信のみ確認済みです。",
      );
    case "unverified":
      return t(
        "收到 7，服务未返回模型名。",
        "Received 7. Model name not reported.",
        "收到 7，服務未回傳模型名稱。",
        "7을 받았지만 모델명이 없습니다.",
        "7 を受信しましたが、モデル名は不明です。",
      );
    case "changed":
      return t(
        "返回的配置不一致。刷新目录并重新选择。",
        "Model details changed. Refresh and reselect.",
        "回傳的設定不一致。重新整理目錄並重選。",
        "모델 정보가 다릅니다. 새로 고친 후 다시 선택하세요.",
        "モデル情報が異なります。一覧を更新し、選び直してください。",
      );
    case "unexpected":
      return t(
        "服务已回复，未按要求只输出 7。检查对话模板。",
        "The reply was not exactly 7. Check the chat template.",
        "服務已回覆，未依要求只輸出 7。檢查對話範本。",
        "7만 반환되지 않았습니다. 대화 템플릿을 확인하세요.",
        "応答が 7 のみではありません。会話テンプレートを確認してください。",
      );
    case "limit":
      return t(
        "已达输出上限。检查服务的思考设置。",
        "Output limit reached. Check reasoning settings.",
        "已達輸出上限。檢查服務的思考設定。",
        "출력 한도에 도달했습니다. 추론 설정을 확인하세요.",
        "出力上限に達しました。推論設定を確認してください。",
      );
    case "filtered":
      return t(
        "服务过滤了回复。",
        "The service filtered the reply.",
        "服務已篩除回覆。",
        "서버가 응답을 필터링했습니다.",
        "応答がフィルター処理されました。",
      );
    case "empty":
      return t(
        "没有可见回答。检查模型模板和输出上限。",
        "No visible answer. Check the template and output cap.",
        "沒有可見回答。檢查模型範本和輸出上限。",
        "표시할 답변이 없습니다. 템플릿과 출력 한도를 확인하세요.",
        "表示できる回答がありません。テンプレートと出力上限を確認してください。",
      );
    case "offline":
      return t(
        "无法读取模型目录。检查服务与端口。",
        "Cannot read the catalog. Check the service and port.",
        "無法讀取模型目錄。檢查服務與連接埠。",
        "목록을 읽지 못했습니다. 서비스와 포트를 확인하세요.",
        "一覧を取得できません。サービスとポートを確認してください。",
      );
    case "busy":
      return t(
        "这台服务正在检查中。请稍后再试。",
        "Another check is running on this service.",
        "此服務正在檢查中，請稍後再試。",
        "이미 이 서비스에서 확인 중입니다.",
        "このサービスはすでに確認中です。",
      );
    case "auth":
      return t(
        "服务需要单独认证。请在服务端检查权限。",
        "The service requires authentication. Check its settings.",
        "服務需要個別驗證，請檢查權限。",
        "서비스 인증이 필요합니다. 권한을 확인하세요.",
        "サービスの認証設定を確認してください。",
      );
    case "memory":
      return t(
        "服务报告内存不足。卸载闲置模型或缩短窗口。",
        "Out of memory. Unload idle models or reduce context.",
        "記憶體不足。卸載閒置模型或縮短視窗。",
        "메모리가 부족합니다. 유휴 모델을 내리거나 문맥 길이를 줄이세요.",
        "メモリ不足です。未使用モデルを解放するか、コンテキストを短くしてください。",
      );
    case "incomplete":
      return t(
        "没有收到完整的流式回复。检查服务日志。",
        "Incomplete stream. Check the service log.",
        "未收到完整的串流回覆。檢查服務記錄。",
        "응답이 불완전합니다. 서비스 로그를 확인하세요.",
        "応答が不完全です。サービスのログを確認してください。",
      );
    default:
      return t(
        "未确认完成。服务可能仍在运行，请核对后再试。",
        "Completion unknown. Check the service before retrying.",
        "未確認完成。服務可能仍在執行，核對後再試。",
        "완료 여부가 불명확합니다. 재시도 전에 서비스를 확인하세요.",
        "完了は未確認です。再試行前にサービスを確認してください。",
      );
  }
}

export function EndpointProbe({
  endpoint,
  disabled,
  token,
  requestToken,
  clearToken,
}: {
  endpoint: UserManagedEndpoint;
  disabled: boolean;
  token: string;
  requestToken(): void;
  clearToken(): void;
}) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const promptId = useId();
  const [model, choose] = useState(endpoint.models[0]);
  const [direct, setDirect] = useState(false);
  const [extended, setExtended] = useState(false);
  const maxTokens = extended ? probeLimits.extended : probeLimits.cap;
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );
  const interrupted = () => setResult({ status: "interrupted", elapsedMs: 0, dispatched: true });
  async function check() {
    if (active.current || disabled || !endpoint.models.includes(model)) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    setPending(true);
    setResult(null);
    try {
      const response = await fetch(BENCHMARK_ENDPOINTS_API_PATH, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", ...(token ? { "x-first-llm-operator-key": token } : {}) },
        body: JSON.stringify({
          action: "check",
          baseUrl: endpoint.baseUrl,
          model,
          maxTokens,
          ...(direct && { direct: true }),
          revision: endpoint.revision ?? null,
        }),
      });
      if (response.status === 401) {
        if (!ctrl.signal.aborted) requestToken();
        return;
      }
      const body = await response.json();
      if (ctrl.signal.aborted) return;
      if (response.status === 409) {
        setResult({ status: "changed", dispatched: false, elapsedMs: 0 });
        return;
      }
      if (!response.ok || !body.check?.status) throw new Error();
      clearToken();
      setResult(body.check);
    } catch {
      if (active.current === ctrl) interrupted();
    } finally {
      if (active.current === ctrl) {
        if (ctrl.signal.aborted) interrupted();
        active.current = null;
        setPending(false);
      }
    }
  }

  const confirmed = result?.status === "confirmed";
  // A busy, disconnected or interrupted service gave no answer to evaluate.
  const unknown = !result || !["unexpected", "limit", "empty", "filtered", "confirmed"].includes(result.status);
  const tone = pending ? "neutral" : confirmed ? "good" : unknown ? "warn" : "bad";
  const state = pending
    ? t("检查中", "Checking", "檢查中", "확인 중", "確認中")
    : confirmed
      ? t("已通过", "Passed", "已通過", "통과", "合格")
      : unknown
        ? t("未确认", "Unconfirmed", "未確認", "미확인", "未確認")
        : t("未通过", "Not passed", "未通過", "통과하지 못함", "未通過");
  const times = result && "catalogMs" in result && result.catalogMs !== undefined ? result : null;
  const modelLabel = t("待检模型", "Model to check", "待檢模型", "확인할 모델", "確認するモデル");
  return (
    <details
      className="analysis-pane model-probe"
      onToggle={(e) => {
        if (!e.currentTarget.open) active.current?.abort();
      }}
    >
      <summary className="analysis-head">
        <span className="analysis-title">
          <StudioIcon name="scan" />
          <span>
            {t("检查模型响应", "Check model response", "檢查模型回應", "모델 응답 확인", "モデルの応答を確認")}
          </span>
        </span>
        {(pending || result) && (
          <span className="analysis-badge" data-tone={tone}>
            {state}
          </span>
        )}
        <StudioIcon name="down" size={15} />
      </summary>
      <div className="probe-body">
        <p id={promptId} className="analysis-note">
          {t(
            "仅发送下方短题，可能加载模型。不发送私题，不计入评测。",
            "Only the prompt below is sent. The model may load. Private tasks and scores are unaffected.",
            "僅傳送下方短題，可能載入模型。不傳送私題，不計入評測。",
            "아래 질문만 보내며 모델을 로드할 수 있습니다. 개인 문제와 채점은 제외됩니다.",
            "次の一問だけを送信します。モデルが読み込まれる場合があります。非公開の問題は送信せず、採点もしません。",
          )}
        </p>
        <div className="probe-prompt">
          <code lang="en" dir="ltr">
            {probeLimits.prompt}
          </code>
          <span>
            {t("输出上限", "Output limit", "輸出上限", "출력 한도", "出力上限")} {maxTokens}{" "}
            {t("token", "tokens", "token", "토큰", "トークン")}
          </span>
        </div>
        <div className="probe-options">
          {endpoint.service === "ollama" && (
            <label className="probe-option">
              <input
                type="checkbox"
                checked={direct}
                disabled={pending || disabled}
                onChange={(e) => {
                  setDirect(e.target.checked);
                  setResult(null);
                }}
              />
              {t(
                "仅本次检查请求关闭思考。服务可能忽略此设置。",
                "Request no reasoning for this check only. The server may ignore it.",
                "僅本次檢查請求關閉思考。服務可能忽略此設定。",
                "이번 확인에만 추론 끄기를 요청합니다. 서버가 무시할 수 있습니다.",
                "この確認時のみ思考の無効化を要求します。サービスが対応しない場合があります。",
              )}
            </label>
          )}
          <label className="probe-option">
            <input
              type="checkbox"
              checked={extended}
              disabled={pending || disabled}
              onChange={(event) => {
                setExtended(event.target.checked);
                setResult(null);
              }}
            />
            {t(
              "为推理模型预留 512 个输出 token，可能需要更长时间。",
              "Allow 512 output tokens for reasoning models. This may take longer.",
              "為推理模型預留 512 個輸出 token，可能需要更長時間。",
              "추론 모델에 출력 토큰 512개를 허용합니다. 더 오래 걸릴 수 있습니다.",
              "推論モデルに出力 512 トークンを許可します。時間がかかる場合があります。",
            )}
          </label>
        </div>
        <div className="probe-controls">
          <label>
            <span>{modelLabel}</span>
            <select
              aria-label={modelLabel}
              dir="ltr"
              title={model}
              value={model}
              disabled={pending || disabled}
              onChange={(event) => {
                choose(event.target.value);
                setExtended(false);
                setDirect(false);
                setResult(null);
              }}
            >
              {endpoint.models.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={disabled && !pending}
            className={pending ? "analysis-action" : "studio-primary"}
            aria-describedby={pending ? undefined : promptId}
            onClick={() => (pending ? active.current?.abort() : void check())}
          >
            <StudioIcon name={pending ? "pause" : "play"} size={15} />
            {pending
              ? t("停止等待", "Stop waiting", "停止等待", "대기 중지", "待機を中止")
              : t("发送测试题", "Send test prompt", "傳送測試題", "테스트 전송", "テストを送信")}
          </button>
        </div>
        {model.length > 32 && (
          <bdi dir="ltr" className="probe-identifier">
            {model}
          </bdi>
        )}
        <div role="status" aria-atomic="true" className="probe-feedback" data-tone={tone}>
          {(pending || result) && (
            <p>
              <StudioIcon name={pending ? "clock" : confirmed ? "check" : "alert"} size={16} />
              {pending
                ? t("等待模型响应…", "Waiting for response…", "等待模型回應…", "응답 대기 중…", "応答待ち…")
                : describe(t, result!.status)}
            </p>
          )}
          {times && (
            <dl>
              {(
                [
                  [t("目录核对", "Catalog check", "目錄核對", "목록 확인", "一覧の確認"), times.catalogMs],
                  [
                    t(
                      "请求至首字",
                      "Request to visible text",
                      "請求至首字",
                      "요청부터 첫 글자까지",
                      "要求から最初の表示まで",
                    ),
                    times.firstVisibleMs,
                  ],
                  [
                    t("请求至完成", "Request to finish", "請求至完成", "요청부터 완료까지", "要求から完了まで"),
                    times.generationMs,
                  ],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {value == null ? (
                      <>
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">
                          {t("未测得", "Not measured", "未測得", "측정되지 않음", "未計測")}
                        </span>
                      </>
                    ) : (
                      value.toLocaleString(locale) + " ms"
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </details>
  );
}
