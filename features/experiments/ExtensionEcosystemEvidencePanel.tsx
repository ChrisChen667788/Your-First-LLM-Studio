"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";

type AcceptanceReceipt = {
  status: "pass" | "hold";
  checks: Record<string, boolean>;
  lifecycle: {
    extensionId: string;
    installedVersion: string;
    updatedVersion: string;
    rollbackVersion: string;
  };
  security: {
    sandbox: string;
    osEnforced: boolean;
    maliciousPackageQuarantined: boolean;
    traversalBundleRejected: boolean;
    dependencyConflictBlocked: boolean;
  };
  mcp: {
    serverId: string;
    packageName: string;
    packageVersion: string;
    tools: number;
    readOnlyTools: number;
    destructiveTools: number;
    transport: "stdio";
  };
  blockers: string[];
  evidenceDigest: string;
};

type AcceptancePayload = {
  ok: true;
  latest: AcceptanceReceipt | null;
  latestPassing: AcceptanceReceipt | null;
};

type PromotionPayload = {
  ok: true;
  localStatus: "pass" | "evidence-needed";
  productionStatus: "hold";
  localChecks: Record<string, boolean>;
  localBlockers: string[];
  productionBlockers: string[];
  evidenceDigest: string;
};

type RegistryPayload = {
  ok: true;
  totals: {
    registered: number;
    enabled: number;
    passing: number;
    stdio: number;
  };
};

function statusTone(passing: boolean) {
  return passing
    ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100"
    : "border-amber-300/30 bg-amber-400/10 text-amber-100";
}

export function ExtensionEcosystemEvidencePanel({
  locale,
}: {
  locale: string;
}) {
  const ui = interfaceText(preferredLocale(locale, []));
  const pending = ui("待验证","Unverified","待驗證","검증 대기","未確認");
  const passed = ui("通过","Passed","通過","통과","合格");
  const blocked = ui("未放行","Blocked","尚未核准","차단","未承認");
  const status=(value?:string)=>(!value||value==="evidence-needed")?pending:value==="pass"?passed:value==="hold"?ui("暂停","On hold","暫停","보류","保留"):value==="blocked"?blocked:value;
  const original = ui("原始记录","Original record","原始記錄","원본 기록","元の記録");
  const [acceptance, setAcceptance] =
    useState<AcceptancePayload | null>(null);
  const [promotion, setPromotion] =
    useState<PromotionPayload | null>(null);
  const [registry, setRegistry] = useState<RegistryPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [acceptanceResponse, promotionResponse, registryResponse] =
      await Promise.all([
        fetch("/api/extensions/acceptance", { cache: "no-store" }),
        fetch("/api/extensions/promotion", { cache: "no-store" }),
        fetch("/api/extensions/mcp-servers", { cache: "no-store" }),
      ]);
    if (
      !acceptanceResponse.ok ||
      !promotionResponse.ok ||
      !registryResponse.ok
    ) {
      throw new Error("Failed to load extension ecosystem evidence.");
    }
    const [acceptanceBody, promotionBody, registryBody] =
      (await Promise.all([
        acceptanceResponse.json(),
        promotionResponse.json(),
        registryResponse.json(),
      ])) as [AcceptancePayload, PromotionPayload, RegistryPayload];
    setAcceptance(acceptanceBody);
    setPromotion(promotionBody);
    setRegistry(registryBody);
  }, []);

  useEffect(() => {
    void load().catch((caught) =>
      setError(
        caught instanceof Error
          ? caught.message
          : "Failed to load extension ecosystem evidence.",
      ),
    );
  }, [load]);

  const runAcceptance = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/extensions/acceptance", {
        method: "POST",
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(body.error || "Extension acceptance failed.");
      }
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Extension acceptance failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const receipt = acceptance?.latestPassing || acceptance?.latest;
  const passedChecks = receipt
    ? Object.values(receipt.checks).filter(Boolean).length
    : 0;
  const totalChecks = receipt ? Object.keys(receipt.checks).length : 0;
  const localPass = promotion?.localStatus === "pass";

  return (
    <section
      id="extension-ecosystem-acceptance"
      data-evidence-ready={Boolean(receipt && promotion && registry)}
      className="border border-cyan-300/20 bg-slate-950/75 p-5 backdrop-blur"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-4xl">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            v1.3.0 · MCP
          </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {ui("MCP 权限与签名扩展","MCP permissions and signed extensions","MCP 權限與簽署擴充套件","MCP 권한과 서명된 확장","MCP 権限と署名付き拡張機能")}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {ui("通过 stdio 验证固定版本的 MCP 服务、扩展签名、更新和回退。高风险操作需另查权限和系统隔离。","Check a pinned MCP server over stdio, signed installs, updates and rollback. Verify permissions and OS isolation for destructive actions.","透過 stdio 驗證固定版本的 MCP 服務、簽署、更新與回復。高風險操作另需檢查權限及系統隔離。","stdio로 고정 버전의 MCP 서버와 서명 설치, 업데이트, 롤백을 검사합니다. 위험한 작업은 권한과 시스템 격리를 확인하세요.","stdio で固定版の MCP サーバーと署名、更新、復元を確認します。破壊的な操作には権限と OS の隔離を確認してください。")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-3 py-2 text-xs font-semibold uppercase ${statusTone(localPass)}`}
          >
            {ui("本机","Local","本機","로컬","ローカル")} · {status(promotion?.localStatus)}
          </span>
          <span className="border border-amber-300/30 bg-amber-400/10 px-3 py-2 text-xs font-semibold uppercase text-amber-100">
            {ui("生产环境","Production","正式環境","운영","本番")} · {status(promotion?.productionStatus)}
          </span>
          <button
            type="button"
            onClick={() => void runAcceptance()}
            disabled={busy}
            className="border border-cyan-300/25 bg-cyan-400/10 px-3 py-2 text-xs font-semibold text-cyan-50 hover:bg-cyan-400/20 disabled:opacity-50"
          >
            {busy?ui("运行中…","Running…","執行中…","실행 중…","実行中…"):ui("运行验收","Run acceptance","執行驗收","검수 실행","検証を実行")}</button>
          <button
            type="button"
            onClick={() =>
              void load().catch((caught) =>
                setError(
                  caught instanceof Error
                    ? caught.message
                    : "Refresh failed.",
                ),
              )
            }
            className="border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            {ui("刷新","Refresh","重新整理","새로 고침","更新")}
          </button>
        </div>
      </div>

      {error ? (
        <p className="mt-4 border border-rose-300/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
          <span role="alert">{ui("检查失败。请确认本机服务后重试。","Check failed. Verify the local service and try again.","檢查失敗。請確認本機服務後再試。","검사에 실패했습니다. 로컬 서비스를 확인하고 다시 시도하세요.","確認できません。ローカルサービスを確認して再試行してください。")}</span>
          <details><summary>{original}</summary><p dir="auto">{error}</p></details>
        </p>
      ) : null}

      <div className="mt-5 grid gap-px border border-white/10 bg-white/10 sm:grid-cols-2 xl:grid-cols-6">
        {[
          [ui("MCP 服务", "MCP servers", "MCP 服務", "MCP 서버", "MCP サーバー"), `${registry?.totals.passing || 0}/${registry?.totals.registered || 0}`],
          [ui("工具", "Tools", "工具", "도구", "ツール"), String(receipt?.mcp.tools || 0)],
          [ui("只读", "Read only", "唯讀", "읽기 전용", "読み取り専用"), String(receipt?.mcp.readOnlyTools || 0)],
          [ui("破坏性操作", "Destructive", "破壞性操作", "파괴적 작업", "破壊的操作"), String(receipt?.mcp.destructiveTools || 0)],
          [ui("安全检查", "Security checks", "安全檢查", "보안 검사", "安全性の確認"), `${passedChecks}/${totalChecks}`],
          [ui("沙箱", "Sandbox", "沙箱", "샌드박스", "サンドボックス"), receipt?.security.sandbox || "—"],
        ].map(([label, value]) => (
          <div key={label} className="bg-slate-950 px-3 py-3">
            <p className="text-[10px] uppercase text-slate-500">{label}</p>
            <p className="mt-1 break-words text-sm font-semibold text-white">
              {value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-4">
        <article className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">
            {ui("安装、更新与回退", "Install, update and rollback", "安裝、更新與回復", "설치, 업데이트 및 롤백", "インストール、更新、復元")}
          </p>
          <p className="mt-2 text-sm font-semibold text-white">
            {receipt
              ? `${receipt.lifecycle.installedVersion} → ${receipt.lifecycle.updatedVersion} → ${receipt.lifecycle.rollbackVersion}`
              : "—"}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {ui("验证 Ed25519 签名、原子切换与回退。", "Check Ed25519 signatures, atomic activation and rollback.", "驗證 Ed25519 簽章、原子切換與回復。", "Ed25519 서명, 원자적 전환 및 롤백을 확인합니다.", "Ed25519 署名、一括切替、復元を確認します。")}
          </p>
        </article>
        <article className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">
            {ui("安装包安全", "Package safety", "安裝套件安全", "패키지 보안", "パッケージの安全性")}
          </p>
          <p className="mt-2 text-sm font-semibold text-emerald-100">
            {receipt?.security.maliciousPackageQuarantined &&
            receipt.security.traversalBundleRejected
              ? ui("已拒绝篡改与路径越界", "Tampering and traversal blocked", "已拒絕竄改與路徑越界", "변조 및 경로 이탈 차단", "改ざんとパス逸脱を拒否")
              : pending}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {ui("隔离摘要不符的文件，在启用前拒绝路径越界。", "Isolate digest mismatches and reject unsafe paths before activation.", "隔離摘要不符的檔案，啟用前拒絕路徑越界。", "해시가 다른 파일을 격리하고 활성화 전에 잘못된 경로를 차단합니다.", "ダイジェストが異なるファイルを隔離し、危険なパスを有効化前に拒否します。")}
          </p>
        </article>
        <article className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{ui("MCP 软件包", "MCP package", "MCP 套件", "MCP 패키지", "MCP パッケージ")}</p>
          <p className="mt-2 break-words text-sm font-semibold text-white">
            {receipt
              ? `${receipt.mcp.packageName}@${receipt.mcp.packageVersion}`
              : "—"}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {ui("核对 npm 完整性、stdio 初始化和 MCP 工具声明。", "Check npm integrity, stdio initialization and MCP annotations.", "核對 npm 完整性、stdio 初始化和 MCP 工具宣告。", "npm 무결성, stdio 초기화와 MCP 도구 선언을 확인합니다.", "npm の整合性、stdio 初期化、MCP ツールの宣言を確認します。")}
          </p>
        </article>
        <article className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">
            {ui("系统隔离", "OS isolation", "系統隔離", "시스템 격리", "OS の隔離")}
          </p>
          <p className="mt-2 text-sm font-semibold text-emerald-100">
            {receipt?.security.osEnforced
              ? ui("已禁止写入与联网", "Write and network denied", "已禁止寫入與連網", "쓰기와 네트워크 차단", "書き込みと通信を拒否")
              : pending}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-400">
            {ui("在 macOS 沙箱中只读访问 MCP 根目录，扩展凭据由代理保管。", "Read-only MCP root in the macOS sandbox. Only the broker holds extension secrets.", "在 macOS 沙箱中唯讀存取 MCP 根目錄，擴充憑證由代理保管。", "macOS 샌드박스에서 MCP 루트는 읽기 전용이며 자격 증명은 브로커만 보관합니다.", "macOS のサンドボックスで MCP ルートは読み取り専用です。認証情報はブローカーが保持します。")}
          </p>
        </article>
      </div>

      <details className="mt-4"><summary>{original}</summary>
      <div className="mt-4 flex flex-wrap gap-2">
        {receipt
          ? Object.entries(receipt.checks).map(([check, passed]) => (
              <span
                key={check}
                className={`border px-2 py-1 text-[10px] ${statusTone(passed)}`}
              >
                {passed ? ui("通过","Passed","通過","통과","合格") : blocked} · {check}
              </span>
            ))
          : null}
      </div>

      <div className="mt-4 border-t border-white/10 pt-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-200">
          {ui("生产环境放行条件", "Production checks", "正式環境核准條件", "운영 승인 조건", "本番の承認条件")}
        </p>
        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          {promotion?.productionBlockers.map((blocker) => (
            <p
              key={blocker}
              className="border border-amber-300/15 bg-amber-400/5 px-3 py-2 text-xs leading-5 text-amber-100"
            >
              {blocker}
            </p>
          ))}
        </div>
        <p className="mt-3 break-all text-[10px] text-slate-600">
          SHA-256 · {promotion?.evidenceDigest || "—"}
        </p>
      </div>
      </details>
    </section>
  );
}
