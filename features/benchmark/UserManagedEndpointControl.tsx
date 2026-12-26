"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useEffect, useRef, useState } from "react";
import type { UserManagedEndpoint } from "@/features/runtime/user-managed-endpoints";
import { EndpointProbe } from "./EndpointProbe";
import { notifyEvaluationTargetsChanged } from "./use-evaluation-targets";
import { BENCHMARK_ENDPOINTS_API_PATH } from "./contracts";

const buttonClass = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-50";

const messages = {
  read: ["无法读取已保存的连接。检查数据目录后重新打开。", "Cannot read saved connections. Check the data folder and reopen this panel.", "無法讀取已儲存的連線。檢查資料目錄後重新打開。", "저장한 연결을 읽지 못했습니다. 데이터 폴더를 확인하고 패널을 다시 여세요.", "保存済みの接続を読み込めません。データフォルダーを確認し、パネルを開き直してください。"],
  skipped: ["没有可用的本机对话模型。核对服务类型并加载本机文本模型后刷新。", "No eligible local chat model. Check the service type, load a text model and refresh.", "沒有可用的本機對話模型。核對服務類型並載入本機文本模型後重新整理。", "사용 가능한 로컬 대화 모델이 없습니다. 서비스 유형을 확인하고 텍스트 모델을 로드한 후 새로고침하세요.", "利用可能なローカル対話モデルがありません。サービスの種類を確認しテキストモデルを読み込んで更新してください。"],
  empty: ["服务目录为空。请在服务中添加模型后刷新。", "Empty catalog. Add a model in the service, then refresh.", "服務目錄為空。請在服務中添加模型後重新整理。", "모델 목록이 비어 있습니다. 서비스에 모델을 추가하고 새로고침하세요.", "モデル一覧が空です。サービスにモデルを追加して更新してください。"],
  single: ["此服务列出 1 个模型。再添加一份不同的配置即可对照。", "This service lists one model. Select a different configuration to compare it with.", "此服務列出 1 個模型。再添加一份不同的設定即可對照。", "이 서비스에는 모델이 하나 있습니다. 비교할 다른 구성을 하나 더 선택하세요.", "このサービスにはモデルが1つあります。比較用に別の設定を追加してください。"],
  removed: ["已从此工作区移除连接。", "Disconnected from this workspace.", "已從此工作區移除連線。", "작업 공간에서 연결 해제됨.", "このワークスペースから接続を削除しました。"],
  refreshed: ["模型目录已刷新。选择模型后可试跑，核对实际回答与运行配置。", "Catalog refreshed. Select models, then run a pilot to check answers and runtime details.", "模型目錄已重新整理。選擇模型後可試跑，核對實際回答與執行設定。", "목록을 갱신했습니다. 모델을 선택하고 시험 실행하여 답변과 설정을 확인하세요.", "一覧を更新しました。モデルを選んで試行し、回答と実行設定を確認してください。"],
  offline: ["无法连接。请确认本机服务已启动，核对地址和端口后重试。", "Cannot reach the service. Start the local server, check its address and port, then retry.", "無法連線。請確認本機服務已啓動，核對地址和端口後重試。", "연결할 수 없습니다. 로컬 서버를 시작하고 주소와 포트를 확인한 후 다시 시도하세요.", "接続できません。ローカルサービスを起動し、アドレスとポートを確認して再試行してください。"],
  url: ["请填写本机地址，例如 http://127.0.0.1:11434/v1。", "Use a local address such as http://127.0.0.1:11434/v1.", "請填寫本機地址，例如 http://127.0.0.1:11434/v1。", "로컬 주소를 입력하세요. 예: http://127.0.0.1:11434/v1.", "ローカルアドレスを入力してください。例 http://127.0.0.1:11434/v1。"],
  auth: ["推理服务要求单独认证。请勿在此输入服务密钥。", "The server requires its own authentication. Do not enter its API key here.", "推理服務要求單獨認證。請勿在此輸入服務密鑰。", "서버에 별도 인증이 필요합니다. 여기에 API 키를 입력하지 마세요.", "サービス側で別途認証が必要です。ここに API キーを入力しないでください。"],
  workspace: ["请输入有效的工作区操作令牌，然后重试。", "Enter a valid workspace operator token, then retry.", "請輸入有效的工作區操作令牌，然後重試。", "올바른 작업 공간 작업 토큰을 입력하고 다시 시도하세요.", "有効なワークスペース操作トークンを入力して再試行してください。"],
  conflict: ["连接信息已变更。请刷新目录后重试。", "The connection changed. Refresh its catalog and try again.", "連線資訊已變更。請重新整理目錄後重試。", "연결이 변경되었습니다. 목록을 갱신하고 다시 시도하세요.", "接続が変更されました。一覧を更新して再試行してください。"],
  catalog: ["无法确认模型目录。核对服务类型、版本和端口后刷新。", "Cannot confirm the model catalog. Check service type, version and port, then refresh.", "無法確認模型目錄。核對服務類型、版本和端口後重新整理。", "모델 목록을 확인할 수 없습니다. 서비스 유형, 버전과 포트를 확인한 후 새로고침하세요.", "モデル一覧を確認できません。サービスの種類、バージョン、ポートを確認して更新してください。"],
  failed: ["连接未更新。检查本机服务和工作区权限后重试。", "Connection update failed. Check the local service and workspace permissions, then retry.", "連線未更新。檢查本機服務和工作區權限後重試。", "연결을 갱신하지 못했습니다. 로컬 서비스와 작업 공간 권한을 확인한 후 다시 시도하세요.", "接続を更新できません。ローカルサービスと操作権限を確認して再試行してください。"],
} satisfies Record<string, Parameters<ReturnType<typeof useInterfaceText>>>;
type Message = keyof typeof messages;

function connectionError(reason: string): Message {
  if (/own authentication/i.test(reason)) return "auth";
  if (/loopback|invalid url/i.test(reason)) return "url";
  if (/fetch failed|failed to fetch|econn|timeout|aborted|network|timed out|transport failed|deadline exceeded/i.test(reason)) return "offline";
  if (/catalog|ambiguous|discovery/i.test(reason)) return "catalog";
  return "failed";
}

export function UserManagedEndpointControl({ picker = false }: { isEnglish: boolean; picker?: boolean }) {
  const ui = useInterfaceText();
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:11434/v1");
  const [service, setService] = useState("");
  const [endpoints, setEndpoints] = useState<UserManagedEndpoint[]>([]);
  const [message, setMessage] = useState<Message | null>(null);
  const [open, setOpen] = useState(false);
  const catalogRead = useRef<AbortController | null>(null);
  const updating = useRef(false);
  const [busy, setBusy] = useState(false);
  const [needsToken, setNeedsToken] = useState(false);
  const [token, setToken] = useState("");
  const operatorField = useRef<HTMLInputElement>(null);

  function requestToken() {
    setNeedsToken(true);
    setToken("");
    setMessage("workspace");
    // A second rejection leaves the field mounted.
    operatorField.current?.focus();
  }

  useEffect(() => {
    if (needsToken) operatorField.current?.focus();
  }, [needsToken]);

  useEffect(() => {
    if (!open || updating.current) return;
    const controller = new AbortController();
    catalogRead.current = controller;
    fetch(BENCHMARK_ENDPOINTS_API_PATH, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.endpoints)) throw new Error();
        if (!controller.signal.aborted) setEndpoints(data.endpoints);
      })
      .catch(() => { if (!controller.signal.aborted) setMessage("read"); });
    return () => controller.abort();
  }, [open]);

  async function update(method: "POST" | "DELETE", url: string, protocol?: string, revision?: string | null) {
    if (updating.current) return;
    updating.current = true;
    catalogRead.current?.abort();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(BENCHMARK_ENDPOINTS_API_PATH, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { "x-first-llm-operator-key": token } : {}),
        },
        body: JSON.stringify({ baseUrl: url, ...(protocol && { service: protocol }), revision }),
      });
      if (response.status === 401) {
        requestToken();
        return;
      }
      if (response.status === 409 || response.status === 503) {
        setMessage(response.status === 409 ? "conflict" : "read");
        return;
      }
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.endpoints)) throw new Error(data.error || "Endpoint update failed.");
      setEndpoints(data.endpoints);
      setToken("");
      setNeedsToken(false);
      notifyEvaluationTargetsChanged();
      const count = data.discovered?.models?.length;
      if (method === "DELETE") setMessage("removed");
      else if (count === 0) setMessage(data.discovered.excluded ? "skipped" : "empty");
      else if (picker && count === 1) setMessage("single");
      else setMessage("refreshed");
    } catch (error) {
      setMessage(connectionError(error instanceof Error ? error.message : String(error)));
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  return (
    <details data-endpoint="" onToggle={event => setOpen(event.currentTarget.open)} className="mt-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-slate-200">
        {ui("连接本机推理服务", "Connect a local inference service", "連線本機推理服務", "로컬 추론 서비스 연결", "ローカル推論サービスに接続")}
      </summary>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        {ui("先在本机启动 Ollama、LM Studio 或兼容服务。批量评测前，用一道短题确认能收到完整回答。模型加载和上下文长度由服务端管理。", "Start Ollama, LM Studio or a compatible server on this device. Check that a short prompt returns a complete answer before running a batch. The server controls loading and context length.", "先在本機啓動 Ollama、LM Studio 或兼容服務。批量評測前，用一道短題確認能收到完整回答。模型載入和上下文長度由伺服器端管理。", "Ollama, LM Studio 또는 호환 서비스를 실행하세요. 일괄 평가 전에 짧은 질문으로 전체 답변을 받는지 확인하세요. 모델 로딩과 컨텍스트 길이는 서버에서 관리합니다.", "Ollama、LM Studio または互換サービスを起動します。一括評価の前に短い質問で最後まで回答を受け取れるか確認してください。モデルの読み込みとコンテキスト長はサーバー側で管理します。")}
      </p>
      {picker && <div className="mt-2 flex flex-wrap gap-2">
        {([["Ollama", "11434"], ["LM Studio", "1234"]] as const).map(([name, port]) => {
          const url = "http://127.0.0.1:" + port + "/v1";
          return <button key={name} className={buttonClass} type="button" disabled={busy}
            onClick={() => {setBaseUrl(url);setService("");setMessage(null);setToken("");}}>
            {name} · {port}
          </button>;
        })}
        <p className="basis-full text-xs leading-5 text-slate-400">{ui("端口以本机服务显示为准。点击「发现模型」只读取目录，不下载权重，也不发送题目。", "Use the port shown in your server. Discovery only reads the catalog. No model downloads or tasks are sent.", "端口以本機服務顯示為準。點擊「發現模型」只讀取目錄，不下載權重，也不發送題目。", "서비스에 표시된 포트를 사용하세요. 모델 찾기는 목록만 읽으며 가중치를 다운로드하거나 문제를 보내지 않습니다.", "サービスに表示されたポートを使ってください。「モデルを検出」では一覧だけを読み取り、重みのダウンロードや課題の送信は行いません。")}</p>
      </div>}
      <form onSubmit={e => { e.preventDefault(); void update("POST", baseUrl, service); }}>
        <label className="mt-2 block text-xs text-slate-300">
          {ui("OpenAI 兼容服务地址", "OpenAI-compatible base URL", "OpenAI 兼容服務地址", "OpenAI 호환 서비스 주소", "OpenAI 互換サービスのアドレス")}
          <input type="url" dir="ltr" autoComplete="off" disabled={busy} value={baseUrl} onChange={e => {setBaseUrl(e.target.value);setToken("");setMessage(null);}}
            className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-2 py-2 text-sm text-slate-100" />
        </label>
        <fieldset disabled={busy} className="mt-2 flex min-w-0 flex-wrap gap-x-4 gap-y-2 text-xs text-slate-200">
          <legend className="mb-1 text-slate-400">{ui("模型目录类型", "Model discovery", "模型目錄類型", "모델 목록 유형", "モデル一覧の種類")}</legend>
          {[
            ["", ui("自动", "Automatic", "自動", "자동", "自動")],
            ["ollama", "Ollama"], ["lm-studio", "LM Studio"],
            ["compatible", ui("其他 OpenAI 兼容服务", "Other OpenAI-compatible", "其他 OpenAI 兼容服務", "기타 OpenAI 호환 서비스", "その他の OpenAI 互換サービス")],
          ].map(([value, label]) => (
            <label key={value} className="flex cursor-pointer items-center gap-1 py-1">
              <input type="radio" name="catalog-protocol" value={value} checked={service === value}
                onChange={() => { setService(value); setMessage(null); }} />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="mt-1 text-xs leading-5 text-slate-400">{ui("自定义端口请指定服务类型。使用私有任务前，请确认服务在本机推理。", "For custom ports, select the service. Verify that the server runs locally before sending private tasks.", "自訂端口請指定服務類型。使用私有任務前，請確認服務在本機推理。", "사용자 지정 포트의 경우 서비스 유형을 지정하세요. 개인 문제 사용 전 로컬 추론인지 확인하세요.", "独自ポートの場合はサービスの種類を指定します。個人の課題を使う前にローカルで推論されるか確認してください。")}</p>
        <button type="submit" className={buttonClass + " mt-2"} disabled={busy || !baseUrl.trim()}>
          {busy ? (ui("更新中…", "Updating…", "更新中…", "업데이트 중…", "更新中…")) : (ui("发现模型", "Discover models", "發現模型", "모델 찾기", "モデルを検出"))}
        </button>
      </form>
      {/* Authentication is shared by multiple actions. Enter here must never submit discovery. */}
        {needsToken && (
          <label className="mt-2 block text-xs text-slate-300">
            {ui("工作区操作令牌", "Workspace operator token", "工作區操作令牌", "작업 공간 작업 토큰", "ワークスペース操作トークン")}
            <input ref={operatorField} type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)}
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-2" />
          </label>
        )}
      {endpoints.map(endpoint => (
        <div key={endpoint.baseUrl} className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span className="break-all">{endpoint.service === "ollama" ? "Ollama · " :
            endpoint.service === "lm-studio" ? "LM Studio · " : ""}{endpoint.baseUrl} · {endpoint.models.length} {ui("个模型", "models", "個模型", "개 모델", "件のモデル")}</span>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("POST", endpoint.baseUrl, undefined, endpoint.revision ?? null)}>
            {ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("DELETE", endpoint.baseUrl, undefined, endpoint.revision ?? null)}>
            {ui("移除连接", "Disconnect", "移除連線", "연결 해제", "接続を削除")}
          </button>
          {endpoint.excluded ? <span className="basis-full">{ui(
            `已排除 ${endpoint.excluded} 个远端、非对话或身份未匹配的条目。`,
            `Skipped ${endpoint.excluded} remote, incompatible or unmatched entries.`,
            `已排除 ${endpoint.excluded} 個遠端、非對話或身分未確認的項目。`,
            `원격, 비대화 또는 식별 불가 항목 ${endpoint.excluded}개 제외.`,
            `リモート、対話非対応、識別できない項目を${endpoint.excluded}件除外しました。`,
          )}</span> : null}
          {open && !!endpoint.service && !!endpoint.models.length && (
            <EndpointProbe key={endpoint.revision ?? endpoint.baseUrl} endpoint={endpoint} disabled={busy}
              token={token} requestToken={requestToken}
              clearToken={() => {setToken("");setNeedsToken(false);setMessage(null);}} />
          )}
          {!!endpoint.artifacts?.length && <details className="min-w-0 basis-full">
            <summary className="cursor-pointer">{ui("模型目录详情", "Model catalog details", "模型目錄詳情", "모델 목록 세부 정보", "モデル一覧の詳細")}</summary>
            <p className="pt-1">{ui("以下为目录数据。每次生成实际返回的信息单独记录。", "Catalog values only. Response details are recorded separately.", "以下為目錄資料。每次生成實際返回的資訊單獨記錄。", "목록 정보입니다. 실제 응답 정보는 생성 시마다 따로 기록됩니다.", "一覧の情報です。実際の応答情報は生成ごとに別途記録されます。")}</p>
            <ul className="mt-2 max-h-56 space-y-2 overflow-auto">
              {endpoint.artifacts.map(item => <li key={item.model} className="break-words">
                <bdi className="break-all text-slate-200">{item.model}</bdi>
                <div>{[item.parameters, item.quantizationLabel, item.bytes && (item.bytes / 2 ** 30).toFixed(2) + " GiB",
                  item.artifactRevision && item.artifactRevision.slice(0, 12),
                  item.loadedContext && (ui("加载上下文 ", "Loaded context ", "載入上下文 ", "로드된 컨텍스트 ", "読み込み時のコンテキスト ")) + item.loadedContext,
                  item.maxContext && (ui("最大上下文 ", "Maximum ", "最大上下文 ", "최대 컨텍스트 ", "最大コンテキスト ")) + item.maxContext].filter(Boolean).join(" · ")}</div>
              </li>)}
            </ul>
          </details>}
        </div>
      ))}
      {message && <p role="status" className="mt-2 text-sm text-slate-200">{ui(...messages[message])}</p>}
    </details>
  );
}
