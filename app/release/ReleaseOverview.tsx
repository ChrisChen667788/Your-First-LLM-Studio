"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { useState } from "react";
import Link from "next/link";
import { StudioSurface } from "@/components/layout/StudioPageShell";
import type { PublicReleaseEvidenceResponse } from "@/features/experiments/contracts";
import release from "../../release-state.json";

type Archive = Pick<PublicReleaseEvidenceResponse, "docsFiles" | "totals" | "blockers" | "releaseNoteDraft"> & {
  captured: number;
  flowCount: number;
  operations: number;
  example?: Pick<
    PublicReleaseEvidenceResponse["demoCapture"]["flows"][number],
    "label" | "route" | "purpose" | "ok" | "screenshotPath"
  >;
};

const status: Record<string, Parameters<ReturnType<typeof useInterfaceText>>> = {
  hold: ["暂停发布", "On hold", "暫停發布", "출시 보류", "公開保留"],
  blocked: ["未通过", "Blocked", "未通過", "미통과", "未合格"],
  pass: ["已通过", "Passed", "已通過", "통과", "合格"],
  ready: ["准备就绪", "Ready", "準備就緒", "준비 완료", "準備完了"],
  complete: ["已完成", "Complete", "已完成", "완료", "完了"],
};

const reasons: Record<string, Parameters<ReturnType<typeof useInterfaceText>>> = {
  "Apple Developer ID notarization and staple evidence is missing.": ["核验 Apple 开发者签名、公证和公证票据。", "Apple Developer ID notarization and staple evidence is missing.", "核驗 Apple 開發者簽名、公證和公證票據。", "Apple 개발자 서명과 공증 티켓을 확인합니다.", "Apple 開発者署名、公証、チケットの添付を確認します。"],
  "An independently trusted clean-machine organization receipt is missing.": ["由独立机构在全新环境验证安装。", "An independently trusted clean-machine organization receipt is missing.", "由獨立機構在全新環境驗證安裝。", "독립 기관이 새 환경에서 설치를 검증합니다.", "独立機関が新しい環境でインストールを検証します。"],
  "Authenticated non-loopback workflow invocation evidence is missing.": ["验证其他设备通过身份认证调用工作流。", "Authenticated non-loopback workflow invocation evidence is missing.", "驗證其他設備通過身份認證呼叫工作流。", "다른 기기에서 인증 후 워크플로를 호출합니다.", "別のデバイスから認証付きのワークフロー呼び出しを検証します。"],
  "Distributed workflow worker recovery evidence is missing.": ["验证分布式工作流的故障恢复。", "Distributed workflow worker recovery evidence is missing.", "驗證分布式工作流的故障復原。", "분산 작업 복구를 검증합니다.", "分散ワーカーの復旧を検証します。"],
  "Real OIDC/SCIM lifecycle and trusted identity-proxy rotation evidence is missing.":
    ["验证 OIDC、SCIM 账号管理和身份代理轮换。", "Real OIDC/SCIM lifecycle and trusted identity-proxy rotation evidence is missing.", "驗證 OIDC、SCIM 賬號管理和身份代理輪換。", "OIDC, SCIM 계정 관리와 인증 프록시 교체를 검증합니다.", "OIDC、SCIM のアカウント管理と認証プロキシの切り替えを検証します。"],
  "Deployed-Postgres concurrent-user conflict, backup/restore, and externally retained audit evidence is missing.":
    ["验证 PostgreSQL 并发冲突、备份恢复和异地审计。", "Deployed-Postgres concurrent-user conflict, backup/restore, and externally retained audit evidence is missing.", "驗證 PostgreSQL 並行衝突、備份復原和異地審計。", "PostgreSQL 동시 충돌, 백업 복원과 외부 감사를 검증합니다.", "PostgreSQL の同時更新、バックアップ復元、外部監査を検証します。"],
  "Configured pgvector, embedding, cross-encoder reranker, and ACL acceptance evidence is missing.":
    ["验证向量检索、重排序和访问权限。", "Configured pgvector, embedding, cross-encoder reranker, and ACL acceptance evidence is missing.", "驗證向量檢索、重排序和訪問權限。", "벡터 검색과 재정렬, 접근 권한을 확인합니다.", "ベクトル検索、再ランキング、アクセス権を検証します。"],
  "No exported OpenTelemetry/Langfuse production trace receipt is available.": ["验证生产环境的调用记录可导出。", "No exported OpenTelemetry/Langfuse production trace receipt is available.", "驗證生產環境的呼叫記錄可匯出。", "운영 추적 내보내기를 검증합니다.", "本番トレースの書き出しを検証します。"],
  "The real adapter release candidate still requires an independent worker rerun and organization sign-off.":
    ["独立复测候选适配器并完成机构验收。", "The real adapter release candidate still requires an independent worker rerun and organization sign-off.", "獨立復測候選適配器並完成機構驗收。", "어댑터를 별도로 다시 테스트하고 외부 승인을 받습니다.", "候補アダプターを独立して再検証し組織の承認を受けます。"],
  "An organization-controlled remote artifact registry read-back receipt is missing.": ["验证组织能从远程仓库读回发布文件。", "An organization-controlled remote artifact registry read-back receipt is missing.", "驗證組織能從遠端儲存庫讀回發布檔案。", "조직의 원격 저장소에서 파일을 다시 읽을 수 있는지 확인합니다.", "組織のリモートリポジトリからの再取得を検証します。"],
  "Managed billing delivery and cross-region failover receipts are missing.": ["验证托管计费和跨区域故障切换。", "Managed billing delivery and cross-region failover receipts are missing.", "驗證托管計費和跨區域故障切換。", "요금 처리와 리전 간 장애 조치를 검증합니다.", "課金処理とリージョン間のフェイルオーバーを検証します。"],
  "AWS workload identity, KMS signing, and S3 Object Lock archive evidence is missing.":
    ["验证 AWS 工作负载身份、KMS 签名和 S3 归档保护。", "AWS workload identity, KMS signing, and S3 Object Lock archive evidence is missing.", "驗證 AWS 工作負載身份、KMS 簽名和 S3 歸檔保護。", "AWS 워크로드 ID, KMS 서명, S3 보관 보호를 검증합니다.", "AWS ワークロード ID、KMS 署名、S3 のアーカイブ保護を検証します。"],
};

const docs: Record<string, Parameters<ReturnType<typeof useInterfaceText>>> = {
  "Release train": ["版本计划", "Release train", "版本計劃", "버전 계획", "バージョン計画"],
  "Open source backlog": ["开源任务", "Open source backlog", "開源任務", "오픈 소스 작업", "オープンソースのタスク"],
  "Launch kit": ["发布资料", "Launch kit", "發布資料", "출시 자료", "リリース資料"],
  "v0.4.2 release note": ["v0.4.2 更新说明", "v0.4.2 release note", "v0.4.2 更新說明", "v0.4.2 변경 내역", "v0.4.2 更新情報"],
};

export function ReleaseOverview({ archive }: { archive: Archive }) {
  const ui = useInterfaceText();
  const state = (key: string) => Object.hasOwn(status, key) ? ui(...status[key]) : key;
  const { totals, example } = archive;
  const versions = [
    [ui("源码版本", "Source", "源碼版本", "소스 버전", "ソース版"), "v" + release.sourceVersion],
    [ui("GitHub 公开版", "GitHub release", "GitHub 公開版", "GitHub 공개 버전", "GitHub 公開版"), release.latestPublicGitHubRelease],
    [ui("桌面候选版", "Desktop candidate", "桌面候選版", "데스크톱 후보 버전", "デスクトップ候補版"), release.latestDesktopCandidate],
  ];
  const [copied, setCopied] = useState("");
  async function copyVersions() {
    try {
      await navigator.clipboard.writeText(versions.map(pair=>pair.join(" · ")).join("\n"));
      setCopied(ui("已复制三个版本号", "Copied all three versions", "已複製三個版本號", "버전 번호 3개를 복사했습니다", "3 件のバージョン番号をコピーしました"));
    } catch {
      setCopied(ui("无法访问剪贴板。请直接选择版本号复制。", "Clipboard unavailable. Select the versions to copy them.", "無法訪問剪貼簿。請直接選擇版本號複製。", "클립보드에 접근할 수 없습니다. 버전 번호를 직접 선택해 복사하세요.", "クリップボードにアクセスできません。番号を選択してコピーしてください。"));
    }
  }
  const checks = [
    [ui("本机验收", "Local checks", "本機驗收", "로컬 검증", "ローカル検証"), release.localAcceptanceStatus],
    [ui("对外发行", "Distribution", "對外發行", "외부 배포", "一般配布"), release.distributionStatus],
    [ui("生产环境验收", "Production checks", "生產環境驗收", "운영 환경 검증", "本番環境の検証"), release.productionStatus],
  ];
  const panel = "rounded-xl border border-white/10 bg-slate-950/70 p-5";
  return (
    <StudioSurface>
      <div className="mx-auto max-w-5xl space-y-5 py-4 text-sm">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-white">{ui("发布状态", "Release status", "發布狀態", "출시 상태", "リリース状況")}</h1>
          <div className="flex flex-wrap items-center gap-4 text-cyan-300">
            <a href="https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases" className="studio-primary studio-link" target="_blank" rel="noreferrer">
              {ui("查看 GitHub 发行版", "View GitHub releases", "檢視 GitHub 發行版", "GitHub 릴리스 보기", "GitHub リリースを表示")} <StudioIcon name="open" size={15}/>
            </a>
            <Link className="hover:underline" href="/experiments">
              {ui("实验记录", "Experiments", "實驗記錄", "실험 기록", "実験履歴")}
            </Link>
            <Link className="hover:underline" href="/fine-tune">
              {ui("微调", "Fine-tune", "微調", "미세 조정", "ファインチューニング")}
            </Link>
          </div>
        </header>
        <section className={panel}>
          <dl className="version-grid grid gap-4 sm:grid-cols-3">
            {versions.map(([name, version],i) => (
              <div key={name}>
                <StudioIcon name={(["code","release","monitor"] as const)[i]} size={20}/>
                <dt className="text-slate-400">{name}</dt>
                <dd className="mt-1 text-xl font-medium tabular-nums text-white">{version}</dd>
              </div>
            ))}
          </dl>
          <div className="version-note">
          <p className="text-xs leading-5 text-slate-400">
            {ui("版本号来自当前构建的发布记录。公开版和候选版未联网更新。", "Versions reflect this build’s release record. Online releases are not checked.", "版本號來自當前構建的發布記錄。公開版和候選版未聯網更新。", "이 빌드에 기록된 버전입니다. 공개 버전과 후보 버전은 온라인에서 갱신하지 않습니다.", "このビルドに記録されたバージョンです。公開版と候補版のオンライン更新は行いません。")}
          </p>
          <button type="button" onClick={copyVersions}><StudioIcon name="copy" size={15}/>{ui("复制版本信息", "Copy versions", "複製版本資訊", "버전 정보 복사", "バージョン情報をコピー")}</button>
          </div>
          <p role="status" className="version-feedback">{copied}</p>
        </section>
        <section className={panel}>
          <h2 className="font-semibold text-white">{ui("发布检查", "Release checks", "發布檢查", "출시 점검", "リリースチェック")}</h2>
          <dl className="release-checks mt-2">
            {checks.map(([label, value]) => (
              <div className="flex items-center justify-between py-3" key={label}>
                <dt className="text-slate-300">{label}</dt>
                <dd className={value === "pass" || value === "ready" ? "text-emerald-300" : "text-amber-200"}>
                  <StudioIcon name={value==="pass" || value==="ready" ? "check" : value==="blocked" ? "alert" : "clock"} size={14}/>{state(value)}
                </dd>
              </div>
            ))}
          </dl>
          {!!release.blockers.length && (
            <details className="border-t border-white/10 pt-3">
              <summary className="cursor-pointer font-medium text-slate-200">
                {ui("待验证项目", "Pending checks", "待驗證項目", "검증 대기 항목", "要検証の項目")} · {release.blockers.length}
              </summary>
              <ol className="release-gaps mt-3 leading-6 text-slate-300">
                {release.blockers.map((line) => (
                  <li key={line}><StudioIcon name="clock" size={15}/>{Object.hasOwn(reasons, line) ? ui(...reasons[line]) : line}</li>
                ))}
              </ol>
            </details>
          )}
        </section>
        <details className={panel}>
          <summary className="cursor-pointer font-medium text-white">{ui("历史发布资料", "Release archive", "歷程發布資料", "이전 릴리스 자료", "過去のリリース資料")}</summary>
          <p className="mt-3 text-slate-400">
            {ui("以下结果仅统计文档、演示截图和蒸馏记录。", "These checks cover documentation, screenshots and distillation records only.", "以下結果僅統計文件、演示截圖和蒸餾記錄。", "문서, 데모 화면 및 증류 기록만 집계합니다.", "対象は文書、デモ画面、蒸留記録に限ります。")}
          </p>
          <div className="archive-summary mt-3 flex flex-wrap gap-x-6 gap-y-2 tabular-nums text-slate-200">
            <span>
              {ui("资料检查", "Archive checks", "資料檢查", "자료 점검", "資料の確認")} {totals.passingCheckCount}/{totals.checkCount} ({totals.completionPct}%)
            </span>
            <span>
              {ui("演示截图", "Screenshots", "演示截圖", "데모 화면", "デモ画面")} {archive.captured}/{archive.flowCount}
            </span>
            <span>
              {ui("已完成蒸馏", "Completed distillations", "已完成蒸餾", "증류 완료", "蒸留済み")} {archive.operations}
            </span>
          </div>
          <ul className="mt-3 divide-y divide-white/10">
            {archive.docsFiles.map((file) => (
              <li className="flex items-center justify-between gap-2 py-2" key={file.relativePath}>
                <span title={file.relativePath}>{Object.hasOwn(docs, file.label) ? ui(...docs[file.label]) : file.label}</span>
                <span className="text-slate-400">{file.ok ? state("pass") : ui("待检查", "Check file", "待檢查", "점검 대기", "未確認")}</span>
              </li>
            ))}
          </ul>
          {example && (
            <p className="mt-3 break-all text-xs leading-5 text-slate-400">
              {ui("示例截图", example.label, "範例截圖", "예시 화면", "画面例")} · {example.route} · {example.ok ? state("pass") : ui("待检查", "Check file", "待檢查", "점검 대기", "未確認")}
              <br />
              {example.screenshotPath}
            </p>
          )}
          <details className="mt-4 text-xs text-slate-400">
            <summary className="cursor-pointer">{ui("查看原始资料说明", "Original archive notes", "檢視原始資料說明", "원본 자료 설명 보기", "元の資料の説明を表示")}</summary>
            {archive.releaseNoteDraft.map((line) => (
              <p className="mt-2" key={line}>
                {line}
              </p>
            ))}
            {archive.blockers.map((line) => (
              <p className="mt-2" key={line}>
                {line}
              </p>
            ))}
            {example && <p className="mt-2">{example.purpose}</p>}
          </details>
        </details>
      </div>
    </StudioSurface>
  );
}
