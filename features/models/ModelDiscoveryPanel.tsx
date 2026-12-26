"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { ModelMark } from "./ModelMark";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CommunityModelCandidate,
  CommunityModelInstallCheck,
  CommunityModelDiscoverySummary,
  CommunityModelInstallJob
} from "@/lib/community/types";

type ModelDiscoveryPanelProps = {
  locale: string;
};

type ModelDiscoveryResponse = {
  ok?: boolean;
  error?: string;
  summary?: CommunityModelDiscoverySummary;
  job?: CommunityModelInstallJob;
  opened?: {
    jobId: string;
    installDir: string;
    opened: boolean;
  };
};

const MODEL_DISCOVERY_API_PATH = "/api/models/discovery";

function formatDateTime(value?: string) {
  if (!value) return "--";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function formatFootprintGb(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "—";
  if (value < 0.1) return "< 0.1 GB";
  return `${value.toFixed(value < 10 ? 1 : 0)} GB`;
}

function formatBytes(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "--";
  const gb = value / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(gb < 10 ? 1 : 0)} GB`;
  const mb = value / 1024 ** 2;
  return `${mb.toFixed(mb < 100 ? 1 : 0)} MB`;
}

function recommendationClass(recommendation: CommunityModelCandidate["recommendation"]) {
  if (recommendation === "recommended") {
    return "border-emerald-400/30 bg-emerald-400/12 text-emerald-100";
  }
  if (recommendation === "risky") {
    return "border-amber-300/30 bg-amber-300/12 text-amber-100";
  }
  return "border-rose-300/30 bg-rose-400/12 text-rose-100";
}

function jobStatusClass(status: CommunityModelInstallJob["status"]) {
  if (status === "completed") return "border-emerald-400/30 bg-emerald-400/12 text-emerald-100";
  if (status === "running" || status === "queued") return "border-cyan-300/30 bg-cyan-400/12 text-cyan-100";
  if (status === "cancelled") return "border-amber-300/30 bg-amber-300/12 text-amber-100";
  return "border-rose-300/30 bg-rose-400/12 text-rose-100";
}

function checkStatusClass(status: "pass" | "warn" | "fail") {
  if (status === "pass") return "border-emerald-400/20 bg-emerald-400/10 text-emerald-100";
  if (status === "warn") return "border-amber-300/20 bg-amber-300/10 text-amber-100";
  return "border-rose-300/20 bg-rose-400/10 text-rose-100";
}

function preflightStatusClass(status?: CommunityModelCandidate["preflight"]["status"]) {
  if (status === "ready") return "border-emerald-400/30 bg-emerald-400/12 text-emerald-100";
  if (status === "risky") return "border-amber-300/30 bg-amber-300/12 text-amber-100";
  return "border-rose-300/30 bg-rose-400/12 text-rose-100";
}

function verificationStatusClass(status?: "verified" | "partial" | "missing") {
  if (status === "verified") return "border-emerald-400/30 bg-emerald-400/12 text-emerald-100";
  if (status === "partial") return "border-amber-300/30 bg-amber-300/12 text-amber-100";
  return "border-slate-300/20 bg-white/5 text-slate-200";
}

function artifactKindClass(kind: CommunityModelCandidate["artifactKind"]) {
  if (kind === "weights") return "border-cyan-300/20 bg-cyan-400/10 text-cyan-100";
  if (kind === "code") return "border-violet-300/20 bg-violet-400/10 text-violet-100";
  return "border-amber-300/20 bg-amber-300/10 text-amber-100";
}

function formatSourceLabel(source: CommunityModelCandidate["source"], isEnglish: boolean) {
  if (source === "huggingface") return "Hugging Face";
  if (source === "github") return "GitHub";
  return isEnglish ? "ModelScope" : "魔搭";
}

function formatInstallSupportLabel(
  candidate: CommunityModelCandidate,
  isEnglish: boolean
) {
  const { artifactKind, installSupport: support } = candidate;
  if (artifactKind !== "weights" && support !== "source-only") {
    return isEnglish ? "Repository files only" : "仅下载仓库文件";
  }
  if (isEnglish) {
    if (support === "direct") return "One-click install";
    if (support === "best-effort") return "Best-effort install";
    return "Source page only";
  }
  if (support === "direct") return "支持安装";
  if (support === "best-effort") return "可尝试安装";
  return "仅来源页";
}

function formatPreflightSummary(
  preflight: CommunityModelCandidate["preflight"] | CommunityModelInstallJob["preflight"],
  isEnglish: boolean
) {
  if (!preflight) return "--";
  if (isEnglish) return preflight.summary;
  if (preflight.status === "ready") return "预检通过，当前机器和安装目录都适合直接安装。";
  if (preflight.status === "risky") return "可以继续安装，但有检查项需要先确认，建议新手先阅读下方提示。";
  return "当前不建议安装，请先处理阻塞项，再重新校验或清理安装目录。";
}

function formatCheckLabel(check: CommunityModelInstallCheck, isEnglish: boolean) {
  if (isEnglish) return check.label;
  if (check.key === "install-support") return "安装方式";
  if (check.key === "install-dir") return "安装目录";
  if (check.key === "memory-fit") return "内存匹配";
  if (check.key === "disk-budget") return "磁盘预算";
  return check.label;
}

function formatCheckSummary(input: {
  check: CommunityModelInstallCheck;
  candidate: CommunityModelCandidate;
  hardware?: CommunityModelDiscoverySummary["hardware"];
  isEnglish: boolean;
}) {
  const { check, candidate, hardware, isEnglish } = input;
  if (candidate.artifactKind !== "weights") {
    if (check.key === "install-support") return formatInstallSupportLabel(candidate, isEnglish);
    if (check.key === "memory-fit") return isEnglish
      ? "This estimate cannot predict whether a model will run. Check the weights separately."
      : "此估算无法判断模型能否运行。请另外核对权重文件。";
  }
  if (isEnglish) return check.summary;
  if (check.key === "install-support") {
    if (candidate.installSupport === "direct") return "已有可靠的一键安装路径，适合直接添加到本地模型库。";
    if (candidate.installSupport === "best-effort") {
      return "可以拉取仓库，但本地权重文件是否完整仍需安装后校验。";
    }
    return "当前只有来源页，建议先打开原仓库确认安装说明。";
  }
  if (check.key === "install-dir") {
    if (check.status === "pass") return `目标目录可用：${candidate.installDir}`;
    return `目标目录已有文件：${candidate.installDir}。如需重装，请先清理安装目录。`;
  }
  if (check.key === "memory-fit") {
    const memory = hardware?.totalMemoryGb ? `${hardware.totalMemoryGb.toFixed(1)} GB` : "当前机器";
    if (check.status === "pass") return `符合 ${memory} 内存预算，适合本机尝试加载。`;
    if (check.status === "warn") return `接近 ${memory} 内存预算，建议降低上下文或优先选择量化版本。`;
    return `超过 ${memory} 内存预算，不建议在本机直接加载。`;
  }
  if (check.key === "disk-budget") {
    return `预计占用 ${formatBytes(candidate.preflight.requiredDiskBytes)}，当前可用 ${formatBytes(candidate.preflight.availableDiskBytes)}。`;
  }
  return check.summary;
}

function formatJobStatusLabel(status: CommunityModelInstallJob["status"], isEnglish: boolean) {
  if (isEnglish) return status;
  if (status === "queued") return "排队中";
  if (status === "running") return "安装中";
  if (status === "completed") return "已完成";
  if (status === "cancelled") return "已取消";
  return "失败";
}

export function ModelDiscoveryPanel({ locale }: ModelDiscoveryPanelProps) {
  const ui = useInterfaceText();
  const english = locale.startsWith("en");
  const text = useMemo(() => ({
    eyebrow: ui("社区模型雷达", "Community model radar", "社區模型雷達", "커뮤니티 모델", "コミュニティモデル"),
    title: ui("搜索社区模型", "Search community models", "搜尋社區模型", "커뮤니티 모델 검색", "コミュニティモデルを検索"),
    subtitle: ui("搜索会连接 Hugging Face、GitHub 和魔搭。安装前请核对来源、内存和磁盘空间。", "Search connects to Hugging Face, GitHub and ModelScope. Check the source, memory and disk space before you install.", "搜尋會連線 Hugging Face、GitHub 和魔搭。安裝前請核對來源、記憶體和磁碟空間。", "검색하면 Hugging Face, GitHub, ModelScope에 연결합니다. 설치 전에 출처, 메모리, 디스크 여유 공간을 확인하세요.", "検索時に Hugging Face、GitHub、ModelScope に接続します。インストール前に配布元、メモリ、空き容量を確認してください。"),
    refresh: ui("刷新", "Refresh", "重新整理", "새로고침", "更新"),
    scanning: ui("扫描中...", "Scanning...", "掃描中…", "검색 중…", "検索中…"),
    installing: ui("安装中...", "Installing...", "安裝中…", "설치 중…", "インストール中…"),
    queryLabel: ui("模型名称或关键词", "Search keyword", "模型名稱或關鍵詞", "모델 이름 또는 키워드", "モデル名またはキーワード"),
    queryPlaceholder: ui("mlx / qwen / gemma / coder", "mlx / qwen / gemma / coder", "mlx / qwen / gemma / coder", "mlx / qwen / gemma / coder", "mlx / qwen / gemma / coder"),
    scan: ui("搜索", "Search", "搜尋", "검색", "検索"),
    hardware: ui("本机配置", "Hardware fit", "本機設定", "기기 사양", "デバイス構成"),
    installRoot: ui("安装目录", "Install root", "安裝目錄", "설치 폴더", "インストール先"),
    memoryBudget: ui("总内存", "Memory", "總記憶體", "총 메모리", "メモリ容量"),
    arch: ui("架构", "Architecture", "架構", "아키텍처", "アーキテクチャ"),
    candidates: ui("搜索结果", "Candidates", "搜尋結果", "검색 결과", "検索結果"),
    installJobs: ui("安装任务", "Install jobs", "安裝任務", "설치 작업", "インストール履歴"),
    source: ui("来源", "Source", "來源", "출처", "入手元"),
    repoType: ui("仓库类型", "Repo type", "儲存庫類型", "저장소 유형", "リポジトリの種類"),
    updatedAt: ui("更新时间", "Updated", "更新時間", "업데이트", "更新日時"),
    installSupport: ui("安装支持", "Install support", "安裝支持", "설치 지원", "インストール対応"),
    installDir: ui("安装目录", "Install dir", "安裝目錄", "설치 폴더", "インストール先"),
    footprint: ui("预估占用", "Estimated footprint", "預估佔用", "예상 사용량", "推定使用量"),
    context: ui("建议上下文", "Recommended context", "建議上下文", "권장 컨텍스트", "推奨コンテキスト"),
    noCandidates: ui("暂无结果，请输入模型名或更换关键词。", "No candidates yet. Run a scan first.", "暫無結果，請輸入模型名或更換關鍵詞。", "결과가 없습니다. 모델 이름이나 다른 키워드를 입력하세요.", "結果がありません。モデル名または別のキーワードを入力してください。"),
    noJobs: ui("暂无安装记录。", "No install jobs yet.", "暫無安裝記錄。", "설치 기록 없음", "インストール履歴なし"),
    install: ui("安装", "Install", "安裝", "설치", "インストール"),
    verifyInstall: ui("校验安装", "Verify install", "驗證安裝", "설치 검증", "インストールを確認"),
    verifying: ui("校验中...", "Verifying...", "驗證中…", "검증 중…", "確認中…"),
    retryInstall: ui("重试安装", "Retry install", "重試安裝", "설치 재시도", "再試行"),
    retrying: ui("重试中...", "Retrying...", "重試中…", "다시 시도 중…", "再試行中…"),
    cleanInstallDir: ui("清理安装目录", "Clean install dir", "清理安裝目錄", "설치 폴더 정리", "インストール先を整理"),
    cleaning: ui("清理中...", "Cleaning...", "清理中…", "정리 중…", "整理中…"),
    openInstallDir: ui("打开安装目录", "Open install dir", "打開安裝目錄", "설치 폴더 열기", "インストール先を開く"),
    opening: ui("打开中...", "Opening...", "打開中…", "여는 중…", "開いています…"),
    openSource: ui("来源页", "Source page", "來源頁", "원본 페이지", "配布元"),
    openDocs: ui("说明页", "Docs", "說明頁", "문서", "ドキュメント"),
    openPaper: ui("论文", "Paper", "論文", "논문", "論文"),
    discoveredTargets: ui("已识别的模型", "Discovered local targets", "已識別的模型", "확인된 모델", "検出されたモデル"),
    latestMessage: ui("最新状态", "Latest message", "最新狀態", "최근 상태", "最新の状態"),
    preflight: ui("安装预检", "Preflight", "安裝預檢", "설치 전 점검", "インストール前の確認"),
    verification: ui("安装校验", "Verification", "安裝驗證", "설치 검증", "インストールの検証"),
    checks: ui("检查项", "Checks", "檢查項", "확인 항목", "確認項目"),
    requiredDisk: ui("所需磁盘", "Required disk", "所需磁碟", "필요한 공간", "必要な容量"),
    availableDisk: ui("可用磁盘", "Available disk", "可用磁碟", "사용 가능 공간", "空き容量"),
    rollback: ui("回滚", "Rollback", "回復", "되돌리기", "元に戻す"),
    rollbackDone: ui("失败后已自动回滚安装目录。", "Rollback completed after failure.", "失敗後已自動回復安裝目錄。", "실패하여 설치 폴더를 복원했습니다.", "失敗したためインストール先を復元しました。"),
    preflightReady: ui("可直接安装", "Ready", "可直接安裝", "설치 가능", "インストール可能"),
    preflightRisky: ui("需人工确认", "Needs review", "需人工確認", "확인 필요", "要確認"),
    preflightBlocked: ui("无法安装", "Blocked", "無法安裝", "설치 불가", "インストール不可"),
    verificationVerified: ui("已验证", "Verified", "已驗證", "확인됨", "確認済み"),
    verificationPartial: ui("文件已保存，尚未完整验证", "Files only", "檔案已儲存，尚未完整驗證", "파일 저장됨, 일부 확인 필요", "ファイル保存済み、一部未確認"),
    verificationMissing: ui("未找到", "Missing", "未找到", "찾을 수 없음", "見つかりません"),
    artifactWeights: ui("模型权重", "Weight repo", "模型權重", "모델 가중치", "モデルの重み"),
    artifactCode: ui("代码仓库", "Code repo", "代碼儲存庫", "코드 저장소", "コードリポジトリ"),
    artifactDataset: ui("数据集", "Dataset repo", "資料集", "데이터 세트", "データセット"),
    files: ui("文件", "Files", "檔案", "파일", "ファイル"),
    dir: ui("目录", "Dir", "目錄", "폴더", "フォルダ"),
    present: ui("存在", "present", "存在", "있음", "あり"),
    missing: ui("缺失", "missing", "缺失", "없음", "なし"),
    recommendationRecommended: ui("推荐安装", "Recommended", "推薦安裝", "권장", "推奨"),
    recommendationRisky: ui("有风险", "Risky", "有風險", "주의 필요", "要注意"),
    recommendationNotRecommended: ui("不推荐", "Not recommended", "不推薦", "권장 안 함", "非推奨"),
  }), [ui]);

  const [summary, setSummary] = useState<CommunityModelDiscoverySummary | null>(null);
  const [pending, setPending] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [weightsOnly, setWeightsOnly] = useState(false);
  const candidates = summary?.candidates.filter(candidate => !weightsOnly || candidate.artifactKind === "weights") || [];
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "error">("success");
  const [query, setQuery] = useState("mlx");
  const [installingId, setInstallingId] = useState("");
  const [verifyingId, setVerifyingId] = useState("");
  const [retryingId, setRetryingId] = useState("");
  const [cleaningId, setCleaningId] = useState("");
  const [openingId, setOpeningId] = useState("");

  const loadSummary = useCallback(async () => {
    setPending(true);
    try {
      const response = await fetch(MODEL_DISCOVERY_API_PATH, { cache: "no-store" });
      const payload = (await response.json()) as ModelDiscoveryResponse;
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Failed to load model discovery summary.");
      }
      setSummary(payload.summary);
      setQuery((current) => current || payload.summary?.query || "mlx");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to load model discovery summary.");
      setMessageTone("error");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (pending || scanning || !summary?.jobs.some((job) => job.status === "queued" || job.status === "running")) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadSummary();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadSummary, pending, scanning, summary?.jobs]);

  async function runScan() {
    if (!query.trim() || pending || scanning) return;
    setScanning(true);
    setMessage("");
    try {
      const response = await fetch(MODEL_DISCOVERY_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "scan",
          query: query.trim()
        })
      });
      const payload = (await response.json()) as ModelDiscoveryResponse;
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Failed to scan community models.");
      }
      setSummary(payload.summary);
      setMessageTone("success");
      setMessage(ui("社区扫描完成。", "Community scan complete.", "社區掃描完成。", "커뮤니티 검색 완료", "コミュニティのスキャンが完了しました。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to scan community models.");
      setMessageTone("error");
    } finally {
      setScanning(false);
    }
  }

  async function installCandidate(candidateId: string) {
    setInstallingId(candidateId);
    setMessage("");
    try {
      const response = await fetch(MODEL_DISCOVERY_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "install",
          candidateId
        })
      });
      const payload = (await response.json()) as ModelDiscoveryResponse;
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Failed to start model install.");
      }
      setSummary(payload.summary);
      setMessageTone("success");
      setMessage(ui("安装任务已启动。", "Install job started.", "安裝任務已啓動。", "설치가 시작되었습니다.", "インストールを開始しました。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to start model install.");
      setMessageTone("error");
    } finally {
      setInstallingId("");
    }
  }

  async function verifyInstall(jobId: string) {
    setVerifyingId(jobId);
    setMessage("");
    try {
      const response = await fetch(MODEL_DISCOVERY_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify-install",
          jobId
        })
      });
      const payload = (await response.json()) as ModelDiscoveryResponse;
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Failed to verify model install.");
      }
      setSummary(payload.summary);
      setMessageTone("success");
      setMessage(ui("安装校验完成。", "Install verification complete.", "安裝驗證完成。", "설치 확인 완료", "インストールを確認しました。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to verify model install.");
      setMessageTone("error");
    } finally {
      setVerifyingId("");
    }
  }

  async function runJobAction(
    action: "retry-install" | "clean-install-dir" | "open-install-dir",
    jobId: string
  ) {
    if (action === "retry-install") setRetryingId(jobId);
    if (action === "clean-install-dir") setCleaningId(jobId);
    if (action === "open-install-dir") setOpeningId(jobId);
    setMessage("");
    try {
      const response = await fetch(MODEL_DISCOVERY_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId })
      });
      const payload = (await response.json()) as ModelDiscoveryResponse;
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Failed to run install job action.");
      }
      setSummary(payload.summary);
      setMessageTone("success");
      setMessage(
        action === "retry-install"
          ? ui("已重新发起安装。", "Install retried.", "已重新啟動安裝。", "설치를 다시 시작했습니다.", "インストールを再開しました。")
          : action === "clean-install-dir"
            ? ui("安装目录已清理。", "Install directory cleaned.", "安裝目錄已清理。", "설치 폴더를 정리했습니다.", "インストール先を整理しました。")
            : ui("已打开安装目录。", "Install directory opened.", "已打開安裝目錄。", "설치 폴더를 열었습니다.", "インストール先を開きました。")
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to run install job action.");
      setMessageTone("error");
    } finally {
      setRetryingId("");
      setCleaningId("");
      setOpeningId("");
    }
  }

  function installStatus(candidate: CommunityModelCandidate) {
    if (candidate.installSupport === "source-only") {
      return { label: ui("仅供查看", "Source only", "僅供檢視", "보기 전용", "表示のみ"), style: "border-white/10 text-slate-400" };
    }
    const status = candidate.preflight.status;
    if (status !== "ready" || candidate.artifactKind !== "weights") {
      const label = status === "blocked" ? text.preflightBlocked : status === "risky"
        ? text.preflightRisky : (ui("可下载", "Ready for download", "可下載", "다운로드 가능", "ダウンロード可"));
      return { label, style: preflightStatusClass(status) };
    }
    const recommendation = candidate.recommendation;
    const label = recommendation === "recommended" ? text.recommendationRecommended
      : recommendation === "risky" ? text.recommendationRisky : text.recommendationNotRecommended;
    return { label, style: recommendationClass(recommendation) };
  }

  return (
    <section className="mw-discovery rounded-[32px] border border-white/10 bg-slate-950/70 p-5 shadow-[0_24px_80px_rgba(2,8,23,0.45)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-lg font-semibold text-white">{text.title}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-300">{text.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => { setMessage(""); void loadSummary(); }}
          disabled={pending || scanning}
          className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {text.refresh}
        </button>
      </div>

      <form className="mw-search" role="search" onSubmit={event => { event.preventDefault(); void runScan(); }}>
        <label htmlFor="mw-search-query">{text.queryLabel}</label>
        <input
          type="search"
          id="mw-search-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={text.queryPlaceholder}
        />
        <button type="submit" disabled={pending || scanning || !query.trim()} className="mw-primary">
          <StudioIcon name="search" size={16}/>
          {scanning ? text.scanning : text.scan}
        </button>
      </form>
      {message && <p className="mw-feedback" role={messageTone === "error" ? "alert" : "status"}>{message}</p>}
      {summary && (
        <details className="mw-disclosure">
          <summary>
            {text.hardware} · {summary.hardware.platform} / {summary.hardware.arch} · CPU × {summary.hardware.cpuCount}
            {summary.hardware.totalMemoryGb ? " · " + summary.hardware.totalMemoryGb.toFixed(1) + " GB" : ""}
          </summary>
          <p>{text.installRoot} · <code>{summary.installRoot}</code></p>
        </details>
      )}
      {!summary && pending && <p role="status" className="mw-empty">{ui("正在读取目录…", "Loading catalog…", "正在讀取目錄…", "목록을 읽는 중…", "一覧を読み込み中…")}</p>}
      {summary && <div className="mw-discovery-grid mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white" role="status">
              {text.candidates}{summary.query && " · " + summary.query} ({candidates.length})
            </p>
            <label className="mw-weights">
              <input type="checkbox" checked={weightsOnly} onChange={event => setWeightsOnly(event.target.checked)} />
              {ui("只看模型权重", "Model weights only", "只看模型權重", "모델 가중치만", "モデルの重みのみ")}
            </label>
          </div>
          {candidates.length ? (
            <div className="mt-4 grid grid-cols-1 gap-3">
              {candidates.map((candidate) => (
                <article
                  key={candidate.id}
                  className="mw-result group rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.82),rgba(2,6,23,0.9))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] transition hover:border-cyan-300/20 hover:bg-slate-950/85"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    {candidate.artifactKind === "weights" && <ModelMark />}
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-base font-semibold leading-6 text-white">{candidate.label}</p>
                      <p className="mt-1 truncate text-xs leading-5 text-slate-400">{candidate.repoId}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] ${artifactKindClass(candidate.artifactKind)}`}>
                          {candidate.artifactKind === "weights"
                            ? text.artifactWeights
                            : candidate.artifactKind === "code"
                              ? text.artifactCode
                              : text.artifactDataset}
                        </span>
                      </div>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${installStatus(candidate).style}`}>
                      {installStatus(candidate).label}
                    </span>
                  </div>

                  <p className="mw-facts">
                    <span>{formatSourceLabel(candidate.source, english)}</span>
                    {candidate.artifactKind === "weights" && (
                      <>
                        {candidate.parameterScale && <span>{candidate.parameterScale}</span>}
                        {candidate.quantizationLabel && <span>{candidate.quantizationLabel}</span>}
                        <span>{text.footprint} · {formatFootprintGb(candidate.estimatedFootprintGb)}</span>
                      </>
                    )}
                    <span>{formatInstallSupportLabel(candidate, english)}</span>
                  </p>
                  {candidate.artifactKind !== "weights" && (
                    <p className="tune-help">
                      {candidate.artifactKind === "code"
                        ? (ui("这是代码仓库，运行模型可能还需单独下载权重。", "This repository contains code. You may need to download model weights separately.", "這是代碼儲存庫，執行模型可能還需單獨下載權重。", "코드 저장소입니다. 모델 가중치가 추가로 필요할 수 있습니다.", "コード用です。モデルの重みが別途必要な場合があります。"))
                        : (ui("这是数据集，无法直接加载为模型。", "This dataset cannot be loaded as a model.", "這是資料集，無法直接載入為模型。", "데이터 세트는 모델로 로드할 수 없습니다.", "データセットはモデルとして読み込めません。"))}
                    </p>
                  )}
                  <details className="mw-candidate">
                    <summary>
                      {ui("查看安装预检与文件详情", "Preflight and file details", "檢視安裝預檢與檔案詳情", "설치 전 점검 및 파일 정보", "インストール前の確認とファイル情報")}
                    </summary>
                  <div className="mt-4 grid gap-2 text-[11px] text-slate-300 sm:grid-cols-2">
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                      <p className="uppercase tracking-[0.16em] text-slate-500">{text.source}</p>
                      <p className="mt-1 font-medium text-white">
                        {formatSourceLabel(candidate.source, locale.startsWith("en"))}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                      <p className="uppercase tracking-[0.16em] text-slate-500">{text.repoType}</p>
                      <p className="mt-1 font-medium text-white">
                        {candidate.artifactKind === "weights"
                          ? text.artifactWeights
                          : candidate.artifactKind === "code"
                            ? text.artifactCode
                            : text.artifactDataset}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                      <p className="uppercase tracking-[0.16em] text-slate-500">{text.updatedAt}</p>
                      <p className="mt-1 font-medium text-white">{formatDateTime(candidate.updatedAt)}</p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                      <p className="uppercase tracking-[0.16em] text-slate-500">{candidate.artifactKind === "weights" ? text.installSupport : (ui("下载方式", "Download", "下載方式", "다운로드 방식", "ダウンロード方法"))}</p>
                      <p className="mt-1 font-medium text-white">
                        {formatInstallSupportLabel(candidate, locale.startsWith("en"))}
                      </p>
                    </div>
                    {candidate.artifactKind === "weights" && (
                      <>
                        <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                          <p className="uppercase tracking-[0.16em] text-slate-500">{text.footprint}</p>
                          <p className="mt-1 font-medium text-white">{formatFootprintGb(candidate.estimatedFootprintGb)}</p>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                          <p className="uppercase tracking-[0.16em] text-slate-500">{text.context}</p>
                          <p className="mt-1 font-medium text-white">
                            {typeof candidate.recommendedContextWindow === "number"
                              ? `${Math.round(candidate.recommendedContextWindow / 1024)}K`
                              : "--"}
                          </p>
                        </div>
                      </>
                    )}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 sm:col-span-2">
                      <p className="uppercase tracking-[0.16em] text-slate-500">{text.installDir}</p>
                      <p className="mt-1 break-all font-medium text-white">{candidate.installDir}</p>
                    </div>
                  </div>

                  <p className="mt-4 text-sm leading-6 text-slate-200">{candidate.summary}</p>
                  {candidate.artifactKind === "weights" && <p className="tune-help">{candidate.recommendationReason}</p>}


                  <div className="mt-4 rounded-3xl border border-white/10 bg-black/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                        {text.preflight}
                      </p>
                      <span
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${preflightStatusClass(candidate.preflight.status)}`}
                      >
                        {candidate.preflight.status === "ready"
                          ? (candidate.artifactKind === "weights" ? text.preflightReady : (ui("可下载", "Ready for download", "可下載", "다운로드 가능", "ダウンロード可")))
                          : candidate.preflight.status === "risky"
                            ? text.preflightRisky
                            : text.preflightBlocked}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-6 text-slate-300">
                      {candidate.artifactKind === "weights"
                        ? formatPreflightSummary(candidate.preflight, english)
                        : ui("以下检查仅适用于仓库下载。", "These checks cover the repository download only.", "以下檢查僅適用於儲存庫下載。", "저장소 다운로드에만 적용됩니다.", "リポジトリのダウンロードのみが対象です。")}
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {candidate.preflight.checks.map((check) => (
                        <div
                          key={check.key}
                          className={`min-h-[92px] rounded-2xl border px-3 py-2 text-xs ${checkStatusClass(check.status)}`}
                        >
                          <p className="font-semibold">{formatCheckLabel(check, locale.startsWith("en"))}</p>
                          <p className="mt-1 leading-5 opacity-90">
                            {formatCheckSummary({
                              check,
                              candidate,
                              hardware: summary?.hardware,
                              isEnglish: locale.startsWith("en")
                            })}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-300">
                      <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                        {text.requiredDisk} · {formatBytes(candidate.preflight.requiredDiskBytes)}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                        {text.availableDisk} · {formatBytes(candidate.preflight.availableDiskBytes)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    {candidate.artifactKind === "weights" && candidate.parameterScale ? (
                      <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-cyan-100">
                        Scale · {candidate.parameterScale}
                      </span>
                    ) : null}
                    {candidate.artifactKind === "weights" && candidate.quantizationLabel ? (
                      <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-emerald-100">
                        {candidate.quantizationLabel}
                      </span>
                    ) : null}
                    {candidate.tags.slice(0, 5).map((tag) => (
                      <span key={tag} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-300">
                        {tag}
                      </span>
                    ))}
                  </div>

                  </details>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void installCandidate(candidate.id)}
                      disabled={
                        Boolean(installingId) ||
                        candidate.installSupport === "source-only" ||
                        candidate.preflight.status === "blocked"
                      }
                      className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-50 transition hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {installingId === candidate.id ? text.installing : candidate.installSupport === "source-only"
                        ? (ui("仅供查看", "Source only", "僅供檢視", "보기 전용", "表示のみ"))
                        : candidate.preflight.status === "blocked" ? text.preflightBlocked
                        : candidate.artifactKind === "code" ? (ui("下载代码", "Download code", "下載代碼", "코드 다운로드", "コードをダウンロード"))
                        : candidate.artifactKind === "dataset" ? (ui("下载数据集", "Download dataset", "下載資料集", "데이터 세트 다운로드", "データセットをダウンロード"))
                        : text.install}
                    </button>
                    <a
                      href={candidate.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                    >
                      {text.openSource}
                    </a>
                    {candidate.docsUrl ? (
                      <a
                        href={candidate.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                      >
                        {text.openDocs}
                      </a>
                    ) : null}
                    {candidate.paperUrl ? (
                      <a
                        href={candidate.paperUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                      >
                        {text.openPaper}
                      </a>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mw-empty">
              <StudioIcon name="search" size={24} />
              {weightsOnly && summary.candidates.length ? (
                <>
                  <p>{ui("本次搜索没有找到独立模型权重。", "No standalone model weights in these results.", "本次搜尋沒有找到獨立模型權重。", "독립 모델 가중치를 찾지 못했습니다.", "単独のモデルの重みが見つかりません。")}</p>
                  <button type="button" className="mw-action" onClick={() => setWeightsOnly(false)}>
                    {ui("查看全部结果", "Show all results", "檢視全部結果", "모든 결과 보기", "結果をすべて表示")}
                  </button>
                </>
              ) : <p>{text.noCandidates}</p>}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white">{text.installJobs}</p>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300">
              {summary?.jobs.length || 0}
            </span>
          </div>
          {summary?.jobs.length ? (
            <div className="mt-4 space-y-3">
              {summary.jobs.map((job) => (
                <article key={job.id} className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{job.label}</p>
                      <p className="mt-1 break-all text-xs text-slate-400">{job.repoId}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] ${artifactKindClass(job.artifactKind)}`}>
                          {job.artifactKind === "weights"
                            ? text.artifactWeights
                            : job.artifactKind === "code"
                              ? text.artifactCode
                              : text.artifactDataset}
                        </span>
                      </div>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${jobStatusClass(job.status)}`}>
                      {formatJobStatusLabel(job.status, locale.startsWith("en"))}
                    </span>
                  </div>
                  <div className="mt-3 space-y-2 text-xs leading-6 text-slate-300">
                    <p>
                      <span className="text-slate-500">{text.updatedAt}</span>
                      <span className="ml-2 text-white">{formatDateTime(job.updatedAt)}</span>
                    </p>
                    <p>
                      <span className="text-slate-500">{text.installDir}</span>
                      <span className="ml-2 break-all text-white">{job.installDir}</span>
                    </p>
                    <p>
                      <span className="text-slate-500">{text.latestMessage}</span>
                      <span className="ml-2 text-white">{job.errorMessage || job.latestMessage || "--"}</span>
                    </p>
                    {job.preflight ? (
                      <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                            {text.preflight}
                          </p>
                          <span
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${preflightStatusClass(job.preflight.status)}`}
                          >
                            {job.preflight.status === "ready"
                              ? text.preflightReady
                              : job.preflight.status === "risky"
                                ? text.preflightRisky
                                : text.preflightBlocked}
                          </span>
                        </div>
                        <p className="mt-2 leading-6 text-slate-300">
                          {formatPreflightSummary(job.preflight, locale.startsWith("en"))}
                        </p>
                      </div>
                    ) : null}
                    {job.verification ? (
                      <div className="rounded-2xl border border-white/10 bg-black/20 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                            {text.verification}
                          </p>
                          <span
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] ${verificationStatusClass(job.verification.status)}`}
                          >
                            {job.verification.status === "verified"
                              ? text.verificationVerified
                              : job.verification.status === "partial"
                                ? text.verificationPartial
                                : text.verificationMissing}
                          </span>
                        </div>
                        <p className="mt-2 leading-6 text-slate-300">{job.verification.summary}</p>
                        <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-300">
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                            {text.files} · {job.verification.installedFileCount}
                          </span>
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                            {text.dir} · {job.verification.installDirExists ? text.present : text.missing}
                          </span>
                        </div>
                      </div>
                    ) : null}
                    {job.rollbackPerformed ? (
                      <p className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-amber-100">
                        {text.rollback} · {text.rollbackDone}
                      </p>
                    ) : null}
                    {job.discoveredTargetIds?.length ? (
                      <div>
                        <p className="text-slate-500">{text.discoveredTargets}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {job.discoveredTargetIds.map((targetId) => (
                            <span key={targetId} className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-emerald-100">
                              {targetId}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void runJobAction("open-install-dir", job.id)}
                      disabled={openingId === job.id}
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {openingId === job.id ? text.opening : text.openInstallDir}
                    </button>
                    <a
                      href={job.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10"
                    >
                      {text.openSource}
                    </a>
                    <button
                      type="button"
                      onClick={() => void verifyInstall(job.id)}
                      disabled={
                        verifyingId === job.id ||
                        (job.status !== "completed" && job.status !== "failed" && job.status !== "cancelled")
                      }
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {verifyingId === job.id ? text.verifying : text.verifyInstall}
                    </button>
                    <button
                      type="button"
                      onClick={() => void runJobAction("retry-install", job.id)}
                      disabled={retryingId === job.id || job.status === "queued" || job.status === "running"}
                      className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-50 transition hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {retryingId === job.id ? text.retrying : text.retryInstall}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const warning = locale.startsWith("en")
                          ? `Delete the installation files for “${job.label}”? This cannot be undone.\n${job.installDir}`
                          : `删除“${job.label}”的安装文件？此操作无法撤销。\n${job.installDir}`;
                        if (window.confirm(warning)) void runJobAction("clean-install-dir", job.id);
                      }}
                      disabled={cleaningId === job.id || job.status === "queued" || job.status === "running"}
                      className="rounded-full border border-amber-300/20 bg-amber-300/10 px-3 py-1.5 text-[11px] font-semibold text-amber-100 transition hover:bg-amber-300/15 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {cleaningId === job.id ? text.cleaning : text.cleanInstallDir}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mw-empty">
              <StudioIcon name="models" size={26} />
              <strong>{text.noJobs}</strong>
              <p>{ui("开始安装后，可在这里查看下载进度和校验结果。", "Install a model to track its download and verification here.", "開始安裝後，可在這裡檢視下載進度和驗證結果。", "설치를 시작하면 다운로드와 검증 상황이 표시됩니다.", "インストール開始後にダウンロードと検証の状況を表示します。")}</p>
            </div>
          )}
        </div>
      </div>}
    </section>
  );
}
