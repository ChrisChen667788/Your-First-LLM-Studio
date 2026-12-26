"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import Link from "next/link";
import { RowDensity } from "@/components/layout/RowDensity";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { UpgradeCandidateLink } from "@/features/benchmark/UpgradeCandidateLink";
import { useEvaluationTargets } from "@/features/benchmark/use-evaluation-targets";
import type { AgentTarget } from "@/lib/agent/types";
import { ModelMark } from "./ModelMark";

function sourceLabel(target: AgentTarget, ui: ReturnType<typeof useInterfaceText>) {
  if (target.runtimeOwnership === "user-managed") return ui("自管服务", "External runtime", "自管服務", "직접 관리", "自己管理");
  switch (target.sourceKind) {
    case "configured": return ui("预设配置", "Configured", "預設設定", "기본 설정", "プリセット");
    case "huggingface-cache": return "Hugging Face";
    case "lm-studio": return "LM Studio";
    case "custom-directory": return ui("自定义目录", "Custom folder", "自訂目錄", "사용자 폴더", "カスタムフォルダ");
    case "adapter-runtime": return ui("适配器", "Adapter", "轉接器", "어댑터", "アダプター");
    default: return target.providerLabel;
  }
}

function recommendedContext(target: AgentTarget) {
  if (target.recommendedContext?.trim()) return target.recommendedContext.trim();
  return target.recommendedContextWindow ? target.recommendedContextWindow.toLocaleString() : "—";
}

function ModelRecord({target, english}: { target: AgentTarget; english: boolean }) {
  const ui = useInterfaceText();
  const [expanded, setExpanded] = useState(false);
  const [copyState, setCopyState] = useState<"copied" | "error" | "idle">("idle");
  const source = sourceLabel(target, ui);
  const model = target.modelDefault || target.id;
  async function copyModel() {
    try {
      await navigator.clipboard.writeText(model);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }
  return (
    <li className="mw-record">
      <div className="mw-model-row">
        <button type="button" className="mw-identity"
          aria-expanded={expanded} aria-label={ui("配置详情", "Configuration", "設定詳情", "설정 정보", "設定の詳細") + " · " + target.label}
          onClick={() => {setExpanded(!expanded); setCopyState("idle")}}>
          <ModelMark adapter={target.sourceKind === "adapter-runtime"} external={target.runtimeOwnership === "user-managed"} />
          <span><strong>{target.label}</strong><code title={model}>{model}</code></span>
          <StudioIcon name="down" size={15} />
        </button>
        <div className="mw-provenance"><span>{source}</span>{source !== target.providerLabel && <small>{target.providerLabel}</small>}</div>
        <div className="mw-specs">
          {target.parameterScale && <span>{target.parameterScale}</span>}
          <span>{target.quantizationLabel || ui("量化未知", "Unknown quantization", "量化未知", "양자화 미상", "量子化不明")}</span>
        </div>
        <div className="mw-context">
          <span className="mw-context-label">{ui("建议上下文", "Suggested context", "建議上下文", "권장 컨텍스트", "推奨コンテキスト")}</span>
          {recommendedContext(target)}
        </div>
        <div className="mw-model-actions">
          <Link className="mw-action" aria-label={ui("选择任务包", "Choose a task pack", "選擇任務包", "작업 팩 선택", "タスクパックを選択") + " · " + target.label}
            href={{pathname:"/benchmarks",query:{targetId:target.id}}}>
            {ui("选择任务包", "Choose a task pack", "選擇任務包", "작업 팩 선택", "タスクパックを選択")}
          </Link>
          <UpgradeCandidateLink from="models" target={target} english={english} />
        </div>
      </div>
      {expanded && (
        <div className="mw-spec-sheet">
          <dl>
            <div><dt>{ui("模型标识", "Model ID", "模型標識", "모델 식별자", "モデル識別子")}</dt><dd><code>{model}</code></dd></div>
            <div><dt>{ui("运行服务", "Provider", "執行服務", "실행 서비스", "実行サービス")}</dt><dd>{target.providerLabel}</dd></div>
            <div><dt>{ui("工具调用配置", "Tool calling", "工具呼叫設定", "도구 호출 설정", "ツール呼び出し設定")}</dt><dd>{target.supportsTools ? ui("支持", "Supported", "支持", "지원", "対応") : ui("未启用", "Off", "未啓用", "꺼짐", "オフ")}</dd></div>
            {target.artifactRevision && <div><dt>{ui("版本", "Revision", "版本", "버전", "バージョン")}</dt><dd><code>{target.artifactRevision}</code></dd></div>}
          </dl>
          <div className="mw-sheet-tools">
            <button type="button" className="mw-action" onClick={() => void copyModel()}>
              <StudioIcon name={copyState === "copied" ? "check" : "copy"} size={15}/>
              {ui("复制模型标识", "Copy model ID", "複製模型標識", "모델 ID 복사", "モデル ID をコピー")}
            </button>
            <a className="mw-text-link" href="#model-runtime">{ui("查看服务配置", "Runtime settings", "檢視服務設定", "서비스 설정 보기", "サービス設定を表示")} <StudioIcon name="right" size={14}/></a>
            <span role="status">{copyState === "copied" ? ui("已复制", "Copied", "已複製", "복사됨", "コピー済み") : copyState === "error" ? ui("请选中上方标识手动复制。", "Select the ID above to copy it manually.", "請選中上方標識手動複製。", "위 ID를 선택해 직접 복사하세요.", "上の ID を選択してコピーしてください。") : null}</span>
          </div>
        </div>
      )}
    </li>
  );
}

export function ModelEvaluationTargets({ isEnglish }: { isEnglish: boolean }) {
  const ui = useInterfaceText();
  const { targets, loaded, error, refresh } = useEvaluationTargets();
  const [query, setQuery] = useState("");
  const [quantization, setQuantization] = useState("");
  const localTargets = targets.filter((target) => target.execution === "local");
  const terms = query.trim().toLowerCase().split(/\s+/);
  const formats = Array.from(new Set(localTargets.map(target => target.quantizationLabel || ""))).filter(Boolean);
  const selected = formats.includes(quantization) ? quantization : "";
  const matches = localTargets.filter((target) => {
    if (selected && target.quantizationLabel !== selected) return false;
    const haystack = [target.id, target.label, target.modelDefault, target.providerLabel, target.sourceLabel,
      sourceLabel(target, ui), target.parameterScale, target.quantizationLabel, recommendedContext(target)].join(" ").toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
  const configured = matches.filter(target => target.sourceKind === "configured").length;
  return (
    <section className="mw-library">
      <div className="mw-library-tools">
        <label className="mw-search-box">
          <span className="sr-only">{ui("筛选本地模型", "Filter local models", "篩選本地模型", "로컬 모델 필터", "ローカルモデルを絞り込む")}</span>
          <StudioIcon name="search" size={16} />
          <input type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder={ui("搜索模型、来源或规格", "Search models, sources or specs", "搜尋模型、來源或規格", "모델, 출처 또는 사양 검색", "モデル、入手元、仕様で検索")} />
        </label>
        {formats.length > 1 && (
          <select aria-label={ui("量化方式", "Quantization", "量化方式", "양자화 방식", "量子化方式")} value={selected} onChange={event => setQuantization(event.target.value)}>
            <option value="">{ui("全部量化", "All quantizations", "全部量化", "모든 양자화", "すべての量子化")}</option>
            {formats.map(format => <option key={format} value={format}>{format}</option>)}
          </select>
        )}
        {loaded && !error && <span role="status" className="mw-count">{matches.length} / {localTargets.length} {ui("个模型", "models", "個模型", "개 모델", "モデル")}</span>}
        <button type="button" onClick={refresh} className="mw-action">
          <StudioIcon name="refresh" size={15}/> {ui("刷新模型", "Refresh models", "重新整理模型", "모델 새로고침", "モデルを更新")}
        </button>
        <a href="#model-discover" className="mw-primary"><StudioIcon name="plus" size={16}/>{ui("查找新模型", "Find a model", "查找新模型", "새 모델 찾기", "新しいモデルを探す")}</a>
          <RowDensity scope="models" />
          <PanelFocus panel=".mw-library" title={ui("本地模型", "Local models", "本地模型", "로컬 모델", "ローカルモデル")} />
      </div>
      {error && <div role="alert" className="mw-feedback">
        <span>{ui("无法读取模型列表，请检查本地服务后重试。", "Could not load models. Check the local service and retry.", "無法讀取模型列表，請檢查本地服務後重試。", "모델을 불러오지 못했습니다. 로컬 서비스를 확인한 후 다시 시도하세요.", "モデル一覧を読み込めません。ローカルサービスを確認し、再試行してください。")}</span>
        <button type="button" className="mw-action" onClick={refresh}>{ui("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
      </div>}
      {!loaded && !error && <div role="status" className="mw-skeleton"><p>{ui("正在读取模型目录…", "Loading models…", "正在讀取模型目錄…", "모델 목록을 읽는 중…", "モデル一覧を読み込み中…")}</p><i/><i/></div>}
      {loaded && !error && !matches.length && (
        <div className="mw-empty">
          <StudioIcon name={localTargets.length ? "search" : "models"} size={28} />
          {localTargets.length ? (
            <>
              <strong>{ui("没有匹配的模型", "No matching models", "沒有匹配的模型", "일치하는 모델 없음", "一致するモデルはありません")}</strong>
              <button type="button" className="mw-action" onClick={() => {setQuery("");setQuantization("");}}>{ui("清除筛选", "Clear filter", "清除篩選", "필터 지우기", "絞り込みを解除")}</button>
            </>
          ) : (
            <>
              <strong>{ui("还没有本地模型", "No local models yet", "還沒有本地模型", "로컬 모델 없음", "ローカルモデルがありません")}</strong>
              <p>{ui("可以先安装模型。已有本地服务时，请检查服务配置后刷新。", "Install a model, or check your local runtime settings and refresh.", "可以先安裝模型。已有本地服務時，請檢查服務設定後重新整理。", "모델을 설치하거나 로컬 서비스 설정을 확인하고 새로고침하세요.", "モデルをインストールするか、ローカルサービスの設定を確認して更新してください。")}</p>
              <a className="mw-action" href="#model-runtime">{ui("检查服务配置", "Check runtime settings", "檢查服務設定", "서비스 설정 확인", "サービス設定を確認")}</a>
            </>
          )}
        </div>
      )}
      {!error && matches.length > 0 && (
        <>
          <div className="mw-model-row mw-model-head" aria-hidden="true">
            <span>{ui("模型", "Model", "模型", "모델", "モデル")}</span><span>{ui("来源", "Source", "來源", "출처", "入手元")}</span><span>{ui("参数与量化", "Scale and quantization", "參數與量化", "규모 및 양자화", "規模と量子化")}</span><span>{ui("建议上下文", "Suggested context", "建議上下文", "권장 컨텍스트", "推奨コンテキスト")}</span><span>{ui("评测", "Evaluate", "評測", "평가", "評価")}</span>
          </div>
          <ul>{matches.map(target => <ModelRecord key={target.id} target={target} english={isEnglish} />)}</ul>
          <p className="mw-library-foot">
            <StudioIcon name="monitor" size={16} />
            <span>{configured ? ui("预设配置仅提供连接信息，评测前请确认模型文件和服务可用。", "Configured targets include connection settings. Verify the model files and service before evaluating.", "預設設定僅提供連線資訊，評測前請確認模型檔案和服務可用。", "기본 설정에는 연결 정보만 있습니다. 평가 전에 모델 파일과 서비스를 확인하세요.", "プリセットは接続情報のみです。評価前にモデルファイルとサービスを確認してください。") : ui("评测前请确认模型文件和服务可用。", "Check model files and services before evaluating.", "評測前請確認模型檔案和服務可用。", "평가 전에 모델 파일과 서비스를 확인하세요.", "評価前にモデルファイルとサービスを確認してください。")}</span>
            <a className="mw-text-link" href="#model-runtime">{ui("检查服务", "Check services", "檢查服務", "서비스 확인", "サービスを確認")} <StudioIcon name="right" size={14}/></a>
          </p>
        </>
      )}
    </section>
  );
}
