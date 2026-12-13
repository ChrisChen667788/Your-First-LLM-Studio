import type { BenchmarkModelIdentity } from "@/lib/agent/types";

export function BenchmarkModelEvidence({ identity, isEnglish }: { identity?: BenchmarkModelIdentity; isEnglish: boolean }) {
  const unknown = isEnglish ? "unknown" : "未知";
  if (!identity) return <p className="mt-2 text-xs text-slate-400">{isEnglish ? "Legacy run · model identity unknown" : "旧记录 · 模型变体未知"}</p>;
  return (
    <details className="mt-2 text-xs text-slate-300">
      <summary className="cursor-pointer break-all">{isEnglish ? "Returned model" : "返回模型"} · {identity.actualModel || unknown}</summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-all">
        {Boolean(identity.legacyUnverifiedSamples) && <><dt>{isEnglish ? "Legacy samples · variant unverified" : "旧样本 · 变体未核实"}</dt><dd>{identity.legacyUnverifiedSamples}</dd></>}
        <dt>{isEnglish ? "Requested model" : "请求模型"}</dt><dd>{identity.requestedModel}</dd>
        <dt>{isEnglish ? "Catalog artifact" : "目录制品"}</dt><dd>{[identity.repository, identity.quantization, identity.adapterId].filter(Boolean).join(" · ") || unknown}</dd>
        <dt>{isEnglish ? "Reported artifact" : "端点返回制品"}</dt><dd>{[identity.actualQuantization, identity.actualArtifactRevision?.slice(0, 16)].filter(Boolean).join(" · ") || unknown}</dd>
        <dt>{isEnglish ? "Window · requested / effective" : "窗口 · 请求 / 生效"}</dt><dd>{identity.requestedContextWindow} / {identity.effectiveContextWindow ?? unknown}</dd>
        <dt>{isEnglish ? "Thinking · requested / effective" : "思考 · 请求 / 生效"}</dt><dd>{identity.requestedThinkingMode} / {identity.effectiveThinkingMode ?? unknown}</dd>
      </dl>
    </details>
  );
}
