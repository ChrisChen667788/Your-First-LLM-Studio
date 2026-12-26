"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConversationIcon, ExpandEditor } from "./ConversationControls";
import { agentTargets as builtinAgentTargets } from "@/lib/agent/catalog";
import type {
  AgentChatResponse,
  AgentProviderProfile,
  AgentRuntimePrewarmResponse,
  AgentRuntimeStatus,
  AgentThinkingMode
} from "@/lib/agent/types";

const SIMPLE_PROMPTS = {
  en: "In one sentence, explain what a local coding agent does.",
  zh: "请用一句中文解释什么是本地编码 Agent。",
};

const CONTEXT_OPTIONS = [4096, 8192, 16384, 32768];

export function AgentRescueConsole() {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const english = locale.startsWith("en");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState<"done" | "error" | "">("");
  const [availableTargets, setAvailableTargets] = useState(builtinAgentTargets);
  const agentTargets = availableTargets;
  const localTargets = useMemo(() => agentTargets.filter((target) => target.execution === "local"), [agentTargets]);
  const [targetId, setTargetId] = useState(localTargets[1]?.id || localTargets[0]?.id || agentTargets[0]?.id || "");
  const defaultPrompt = english ? SIMPLE_PROMPTS.en : SIMPLE_PROMPTS.zh;
  const [input, setInput] = useState(defaultPrompt);
  useEffect(() => {
    setInput((text) => Object.values(SIMPLE_PROMPTS).includes(text) ? defaultPrompt : text);
  }, [defaultPrompt]);
  const [enableRetrieval, setEnableRetrieval] = useState(false);
  const [contextWindow, setContextWindow] = useState(32768);
  const [pending, setPending] = useState(false);
  const [runtime, setRuntime] = useState<AgentRuntimeStatus | null>(null);
  const [response, setResponse] = useState<AgentChatResponse | null>(null);
  const [error, setError] = useState("");
  const [prewarmMessage, setPrewarmMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function loadAvailableTargets() {
      try {
        const response = await fetch("/api/agent/targets", { cache: "no-store" });
        const payload = (await response.json()) as { targets?: typeof builtinAgentTargets };
        if (!response.ok || cancelled || !Array.isArray(payload.targets) || !payload.targets.length) return;
        setAvailableTargets(payload.targets);
      } catch {
        // keep builtin targets when sync fails
      }
    }

    void loadAvailableTargets();
    const timer = window.setInterval(() => {
      void loadAvailableTargets();
    }, 30000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const requestId = useRef(0);
  const loadRuntime = useCallback(async (currentTargetId: string) => {
    const current = ++requestId.current;
    try {
      const next = await fetch(
        `/api/agent/runtime?targetId=${encodeURIComponent(currentTargetId)}&thinkingMode=standard`,
        { cache: "no-store" }
      );
      const data = (await next.json()) as AgentRuntimeStatus & { error?: string };
      if (requestId.current !== current) return;
      if (!next.ok) {
        throw new Error(data.error || "无法读取运行状态，请检查模型连接。");
      }
      setRuntime(data);
    } catch (runtimeError) {
      if (requestId.current !== current) return;
      setRuntime(null);
      setError(runtimeError instanceof Error ? runtimeError.message : "无法读取运行状态，请检查模型连接。");
    }
  }, []);

  useEffect(() => {
    if (!targetId) return;
    const sequence = requestId;
    void loadRuntime(targetId);
    return () => { sequence.current++; };
  }, [targetId, loadRuntime]);

  useEffect(() => {
    setTargetId((current) => (agentTargets.some((target) => target.id === current) ? current : localTargets[0]?.id || agentTargets[0]?.id || ""));
  }, [agentTargets, localTargets]);

  async function handlePrewarm() {
    if (!targetId) return;
    setPrewarmMessage("正在预热本地模型...");
    try {
      const next = await fetch("/api/agent/runtime/prewarm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetId })
      });
      const data = (await next.json()) as AgentRuntimePrewarmResponse & { error?: string };
      if (!next.ok || !data.ok) {
        throw new Error(data.error || data.message || "Prewarm failed");
      }
      setPrewarmMessage(data.message);
      await loadRuntime(targetId);
    } catch (prewarmError) {
      setPrewarmMessage(prewarmError instanceof Error ? prewarmError.message : "Prewarm failed");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim() || !targetId) return;

    setPending(true);
    setError("");
    setResponse(null);

    try {
      const next = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetId,
          input,
          messages: [],
          enableTools: false,
          enableRetrieval,
          contextWindow,
          providerProfile: "balanced" satisfies AgentProviderProfile,
          thinkingMode: "standard" satisfies AgentThinkingMode
        })
      });
      const data = (await next.json()) as AgentChatResponse & { error?: string };
      if (!next.ok) {
        throw new Error(data.error || "Chat failed");
      }
      setResponse(data);
      await loadRuntime(targetId);
    } catch (chatError) {
      setError(chatError instanceof Error ? chatError.message : "Chat failed");
    } finally {
      setPending(false);
    }
  }

  const selectedTarget = agentTargets.find((target) => target.id === targetId) || agentTargets[0];

  const local = selectedTarget?.execution === "local";
  const unavailable = runtime && !runtime.available;
  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(response?.content || "");
      setCopied("done");
    } catch {
      setCopied("error");
    }
  }
  useEffect(() => {
    setCopied("");
  }, [response]);
  return (
    <main className="workbench px-3 py-4 sm:px-5 xl:px-6">
      <div className="cc-route cc-rescue">
        <header className="cc-top">
          <div>
            <h1>{ui("简易对话", "Quick chat", "簡易對話", "간편 채팅", "簡易チャット")}</h1>
            <small>{ui("发送一条独立消息，测试模型连接。不使用对话历史和工具。", "Test a single request without chat history or tools.", "發送一條獨立消息，測試模型連線。不使用對話歷程和工具。", "기록이나 도구 없이 메시지 하나로 모델 연결을 확인합니다.", "履歴やツールを使わず、1 件のメッセージで接続を確認します。")}</small>
          </div>
          <a href="/agent" className="cc-link">{ui("打开完整对话", "Open chat", "打開完整對話", "전체 채팅 열기", "通常のチャットを開く")} <ConversationIcon name="arrow" /></a>
        </header>
        <div className="cc-split">
          <aside className="cc-card cc-stack">
            <div className="cc-row">
              <h2>{ui("连接设置", "Connection", "連線設定", "연결 설정", "接続設定")}</h2>
              <span className="cc-tag">
                <ConversationIcon name={local ? "models" : "cloud"} />
                {local ? ui("本地", "Local", "本地", "로컬", "ローカル") : ui("远端", "Remote", "遠端", "원격", "リモート")}
              </span>
            </div>
            <label>
              {ui("模型", "Model", "模型", "모델", "モデル")}
              <select value={targetId} disabled={pending} onChange={(event) => setTargetId(event.target.value)}>
                {agentTargets.map((target) => <option key={target.id} value={target.id}>{target.label}</option>)}
              </select>
            </label>
            <label>
              {ui("上下文长度", "Context window", "上下文長度", "컨텍스트 길이", "コンテキスト長")}
              <select value={contextWindow} onChange={(event) => setContextWindow(Number(event.target.value))}>
                {CONTEXT_OPTIONS.map((option) => <option key={option} value={option}>{Math.floor(option / 1024)}K</option>)}
              </select>
            </label>
            <label className="cc-links">
              <input type="checkbox" checked={enableRetrieval} onChange={(event) => setEnableRetrieval(event.target.checked)} />
              {ui("检索增强", "Use retrieval", "檢索增強", "검색 증강", "検索拡張")}
            </label>
            <div className="cc-row cc-runtime-heading">
              <strong>{ui("服务状态", "Service status", "服務狀態", "서비스 상태", "サービスの状態")}</strong>
              <button type="button" className="cc-link" disabled={!targetId} onClick={() => void loadRuntime(targetId)}>
                <ConversationIcon name="refresh" /> {ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
              </button>
            </div>
            {unavailable ? (
              <div className="cc-notice" data-tone="warning" role="status">
                <strong>{ui("服务暂不可用", "Service unavailable", "服務暫不可用", "서비스를 사용할 수 없습니다", "サービスを利用できません")}</strong>
                <p>{ui("请检查模型服务是否启动、地址是否正确，再刷新状态。", "Check that the service is running and the address is correct, then refresh.", "請檢查模型服務是否啓動、地址是否正確，再重新整理狀態。", "서비스가 실행 중인지, 주소가 올바른지 확인하고 새로고침하세요.", "サービスの起動とアドレスを確認し、再読み込みしてください。")}</p>
                {runtime.message && <details><summary>{ui("查看详情", "Details", "檢視詳情", "자세히 보기", "詳細を表示")}</summary><p>{runtime.message}</p></details>}
              </div>
            ) : runtime ? (
              <>
                <dl className="cc-runtime-stats">
                  <div><dt>{ui("已加载", "Loaded", "已載入", "로드됨", "読み込み済み")}</dt><dd>{runtime.loadedAlias || "—"}</dd></div>
                  <div><dt>{ui("排队", "Queued", "排隊", "대기 중", "待機中")}</dt><dd>{runtime.queueDepth ?? "—"}</dd></div>
                  <div><dt>{ui("运行中", "Active", "執行中", "실행 중", "実行中")}</dt><dd>{runtime.activeRequests ?? "—"}</dd></div>
                </dl>
                {runtime.message && <small>{runtime.message}</small>}
              </>
            ) : (
              <small>{ui("尚未获取运行状态", "Status unknown", "尚未獲取執行狀態", "상태를 아직 확인하지 않았습니다", "実行状態は未取得です")}</small>
            )}
            {selectedTarget?.execution === "local" && (
              <button type="button" className="cc-button" onClick={() => void handlePrewarm()}>
                {ui("预热模型", "Warm up model", "預熱模型", "모델 예열", "モデルを予熱")}
              </button>
            )}
            {prewarmMessage && <p role="status">{prewarmMessage}</p>}
          </aside>
          <section className="cc-card cc-stack">
            <div className="cc-model-identity">
              <span className="cc-model-glyph"><ConversationIcon name={local ? "models" : "cloud"} size={22} /></span>
              <div className="cc-model-info">
                <h2>{selectedTarget?.label}</h2>
                <small>{selectedTarget?.providerLabel} · {contextWindow / 1024}K</small>
              </div>
            </div>
            {selectedTarget?.execution === "remote" && (
              <p className="cc-notice" data-tone="warning">
                {ui("消息与上下文将发送至远端服务商，可能产生费用。", "Your message and context go to a remote provider. Charges may apply.", "消息與上下文將發送至遠端服務商，可能產生費用。", "메시지와 컨텍스트가 원격 제공자에게 전송되며 요금이 부과될 수 있습니다.", "メッセージとコンテキストを外部に送信します。料金が発生する場合があります。")}
              </p>
            )}
            <form className="cc-task" onSubmit={handleSubmit}>
              <div className="cc-write" data-expanded={expanded}>
                <ExpandEditor expanded={expanded} onToggle={() => setExpanded(!expanded)} english={english} />
                <textarea value={input} rows={expanded ? 13 : 6} aria-label={ui("消息", "Message", "消息", "메시지", "メッセージ")}
                onChange={(event) => setInput(event.target.value)} />
              </div>
              <div className="cc-row">
                {error ? <p role="alert" className="cc-notice" data-tone="warning">{error}</p> : <small>{input.length} {ui("字符", "chars", "字元", "자", "文字")}</small>}
                <button type="submit" className="cc-primary" disabled={pending || !targetId || !input.trim()}>
                  <ConversationIcon name={pending ? "clock" : "send"} />
                  {pending ? ui("发送中…", "Sending…", "發送中…", "전송 중…", "送信中…") : ui("发送", "Send", "發送", "전송", "送信")}
                </button>
              </div>
            </form>
            {response && (
              <div className="cc-stack cc-answer">
                <div className="cc-row">
                  <h2>{ui("回答", "Response", "回答", "답변", "回答")}</h2>
                  {response.content && (
                    <button type="button" className="cc-link" onClick={() => void copyAnswer()}>
                      <ConversationIcon name={copied === "done" ? "check" : "copy"} />
                      {copied === "done" ? ui("已复制", "Copied", "已複製", "복사됨", "コピー済み") : ui("复制", "Copy", "複製", "복사", "コピー")}
                    </button>
                  )}
                </div>
                {copied === "error" && <small role="alert">{ui("无法访问剪贴板，请选中文本后复制。", "Clipboard unavailable. Select the text to copy.", "無法訪問剪貼簿，請選中文本後複製。", "클립보드에 접근할 수 없습니다. 텍스트를 선택해 복사하세요.", "クリップボードにアクセスできません。文字列を選択してコピーしてください。")}</small>}
                <small>{response.providerLabel} · {response.resolvedModel} · {response.providerProfile} · {response.thinkingMode}</small>
                {response.warning && <p className="cc-notice" data-tone="warning">{response.warning}</p>}
                {response.localFallbackUsed && (
                  <p className="cc-notice" data-tone="warning">
                    {ui("已切换至备用模型", "Fallback", "已切換至備用模型", "대체 모델로 전환됨", "代替モデルに切り替えました")} · {response.localFallbackTargetLabel} · {response.localFallbackReason}
                  </p>
                )}
                <pre dir="auto">{response.content || (ui("空响应", "Empty response", "空響應", "빈 응답", "空の応答"))}</pre>
                {response.retrieval && (
                  <small>
                    {ui("检索命中", "Retrieval hits", "檢索命中", "검색 결과", "検索ヒット")} · {response.retrieval.hitCount}<br />
                    {ui("低置信度", "Low confidence", "低置信度", "낮은 신뢰도", "信頼度低")} · {response.retrieval.lowConfidence ? (ui("是", "Yes", "是", "예", "はい")) : (ui("否", "No", "否", "아니요", "いいえ"))}<br />
                    {ui("跳过检索约束", "Grounding bypassed", "跳過檢索約束", "검색 제한 건너뛰기", "検索制約をスキップ")} · {response.retrieval.bypassGrounding
                      ? response.retrieval.bypassReason || (ui("是", "Yes", "是", "예", "はい")) : (ui("否", "No", "否", "아니요", "いいえ"))}
                  </small>
                )}
                {response.verification && (
                  <small>
                    {ui("验证结论", "Verification", "驗證結論", "검증 결과", "検証結果")} · {response.verification.verdict}<br />
                    {ui("回退", "Fallback", "回退", "대체 처리", "フォールバック")} · {response.verification.fallbackApplied
                      ? response.verification.fallbackReason || (ui("是", "Yes", "是", "예", "はい")) : (ui("否", "No", "否", "아니요", "いいえ"))}<br />
                    {response.verification.notes.join(", ")}
                  </small>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
