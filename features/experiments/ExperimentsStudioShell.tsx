"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import Link from "next/link";
import {
  StudioIdentityBand,
  StudioSurface,
} from "@/components/layout/StudioPageShell";
import { ExperimentTimelinePanel } from "@/features/experiments/ExperimentTimelinePanel";
import { DeferredSection } from "@/components/layout/DeferredSection";
import { PromotionGatePanel } from "@/features/experiments/PromotionGatePanel";
import { ReleaseEvidenceMatrixPanel } from "@/features/experiments/ReleaseEvidenceMatrixPanel";
import { ReleaseTrainPanel } from "@/features/experiments/ReleaseTrainPanel";
import { GaReleaseEvidenceBundlePanel } from "@/features/experiments/GaReleaseEvidenceBundlePanel";
import { RouteSmokeEvidencePanel } from "@/features/experiments/RouteSmokeEvidencePanel";
import { ReleaseSecurityEvidencePanel } from "@/features/experiments/ReleaseSecurityEvidencePanel";
import { PostV1FoundationPanel } from "@/features/experiments/PostV1FoundationPanel";
import { PostV1ClosurePanel } from "@/features/experiments/PostV1ClosurePanel";
import { PostV1HardeningPanel } from "@/features/experiments/PostV1HardeningPanel";
import { PostV1AcceptancePanel } from "@/features/experiments/PostV1AcceptancePanel";
import { PostV1LifecyclePanel } from "@/features/experiments/PostV1LifecyclePanel";
import { DesktopOnboardingReleasePanel } from "@/features/experiments/DesktopOnboardingReleasePanel";
import { PostV1PromotionGatePanel } from "@/features/experiments/PostV1PromotionGatePanel";
import { ExtensionEcosystemEvidencePanel } from "@/features/experiments/ExtensionEcosystemEvidencePanel";
import { V14AcceptancePanel } from "@/features/experiments/V14AcceptancePanel";
import { V15AcceptancePanel } from "@/features/experiments/V15AcceptancePanel";
import { V151ReleaseCandidatePanel } from "@/features/experiments/V151ReleaseCandidatePanel";
import { V16FeatureOwnershipPanel } from "@/features/experiments/V16FeatureOwnershipPanel";
import { V161ApplicationContractsPanel } from "@/features/experiments/V161ApplicationContractsPanel";
import { V163BenchmarkQualificationPanel } from "@/features/experiments/V163BenchmarkQualificationPanel";
import { V164OfficialEvaluatorsPanel } from "@/features/experiments/V164OfficialEvaluatorsPanel";
import { V165BenchmarkReproducibilityPanel } from "@/features/experiments/V165BenchmarkReproducibilityPanel";
import { V166BenchmarkDecisionPanel } from "@/features/experiments/V166BenchmarkDecisionPanel";
import { V167WorkflowExecutionPanel } from "@/features/experiments/V167WorkflowExecutionPanel";
import { V168FineTuneExecutionTruthPanel } from "@/features/experiments/V168FineTuneExecutionTruthPanel";
import { V169FineTuneQualityExportPanel } from "@/features/experiments/V169FineTuneQualityExportPanel";
import { V170BenchmarkCandidateMultimodalPanel } from "@/features/experiments/V170BenchmarkCandidateMultimodalPanel";
import { V171V190SourceTrainPanel } from "@/features/experiments/V171V190SourceTrainPanel";
import { V1102V1200SourceTrainPanel } from "@/features/experiments/V1102V1200SourceTrainPanel";
import { ArtifactFederationTrustPanel } from "@/features/experiments/ArtifactFederationTrustPanel";
import { QualityPolicySafetyReviewPanel } from "@/features/experiments/QualityPolicySafetyReviewPanel";
import { EnterpriseControlPlaneCandidatePanel } from "@/features/experiments/EnterpriseControlPlaneCandidatePanel";
import { EnterpriseProductionGaPanel } from "@/features/experiments/EnterpriseProductionGaPanel";
import { ProductionEvidenceAuthorityPanel } from "@/features/experiments/ProductionEvidenceAuthorityPanel";
import { ReleaseAuthorityDecisionLedgerPanel } from "@/features/experiments/ReleaseAuthorityDecisionLedgerPanel";
import { ProductionLifecycleClosurePanel } from "@/features/experiments/ProductionLifecycleClosurePanel";
import { PostGaOperationsTrainPanel } from "@/features/experiments/PostGaOperationsTrainPanel";
import { AssuranceContinuationPanel } from "@/features/experiments/AssuranceContinuationPanel";
import { OperationalLifecyclePanel } from "@/features/experiments/OperationalLifecyclePanel";
import { OperationalSustainabilityPanel } from "@/features/experiments/OperationalSustainabilityPanel";
import { OperationalClosurePanel } from "@/features/experiments/OperationalClosurePanel";
import { CompetitiveProductTrainPanel } from "@/features/experiments/CompetitiveProductTrainPanel";
import { EvidenceOperationsTrainPanel } from "@/features/experiments/EvidenceOperationsTrainPanel";
import { EvidenceCollectionTrainPanel } from "@/features/experiments/EvidenceCollectionTrainPanel";
import { EvidenceAdjudicationTrainPanel } from "@/features/experiments/EvidenceAdjudicationTrainPanel";
import { EvidenceAcceptanceTrainPanel } from "@/features/experiments/EvidenceAcceptanceTrainPanel";
import { EvidenceAuthorityCampaignTrainPanel } from "@/features/experiments/EvidenceAuthorityCampaignTrainPanel";
import { ExternalEvidenceHandoffTrainPanel } from "@/features/experiments/ExternalEvidenceHandoffTrainPanel";
import { ExternalEvidenceRelayTrainPanel } from "@/features/experiments/ExternalEvidenceRelayTrainPanel";
import { ExternalEvidenceActivationTrainPanel } from "@/features/experiments/ExternalEvidenceActivationTrainPanel";

export function ExperimentsStudioShell() {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  return (
    <StudioSurface accent="amber" className="flex flex-col gap-4">
      <StudioIdentityBand
        accent="amber"
        className="mb-0"
        eyebrow=""
        title={ui("实验记录", "Experiment history", "實驗記錄", "실험 기록", "実験履歴")}
        description={ui("按类型和状态查找记录，查看结果和关联任务。", "Review recent runs, outputs and related tasks.", "按類型和狀態查找記錄，檢視結果和關聯任務。", "유형과 상태로 기록을 찾아 결과와 관련 작업을 확인합니다.", "種類と状態で絞り込み、結果と関連タスクを確認できます。")}
        side={
          <div className="flex flex-wrap gap-2">
            <Link href="/compare" className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {ui("对比模型", "Compare models", "對比模型", "모델 비교", "モデルを比較")}
            </Link>
            <Link href="/fine-tune" className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {ui("微调", "Fine-tune", "微調", "미세 조정", "ファインチューニング")}
            </Link>
            <Link href="/benchmarks" className="studio-primary">
              {ui("开始评测", "Run evaluation", "開始評測", "평가 시작", "評価を開始")}
            </Link>
          </div>
        }
      />
      <ExperimentTimelinePanel locale={locale} showRetention />
      <DeferredSection title={ui("诊断与发布记录", "Diagnostics and release history", "診斷與發布記錄", "진단 및 출시 기록", "診断とリリース履歴")}
        anchors="extension-ecosystem-acceptance post-v1-promotion-gate activation-intake activation-operations evidence-collection operational-remediation-readiness">
      <DeferredSection title={ui("桌面应用与扩展", "Desktop app and extensions", "桌面應用與擴展", "데스크톱 앱 및 확장", "デスクトップアプリと拡張機能")} anchors="extension-ecosystem-acceptance">
        <ExtensionEcosystemEvidencePanel locale={locale} />
        <DesktopOnboardingReleasePanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("评测与微调验证", "Evaluation and fine-tuning checks", "評測與微調驗證", "평가 및 미세 조정 검증", "評価とファインチューニングの検証")}>
        <V163BenchmarkQualificationPanel locale={locale} />
        <V164OfficialEvaluatorsPanel locale={locale} />
        <V165BenchmarkReproducibilityPanel locale={locale} />
        <V166BenchmarkDecisionPanel locale={locale} />
        <V167WorkflowExecutionPanel locale={locale} />
        <V168FineTuneExecutionTruthPanel locale={locale} />
        <V169FineTuneQualityExportPanel locale={locale} />
        <V170BenchmarkCandidateMultimodalPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("发布检查与安全", "Release checks and security", "發布檢查與安全", "출시 점검 및 보안", "リリース確認とセキュリティ")} anchors="post-v1-promotion-gate">
        <ArtifactFederationTrustPanel locale={locale} />
        <PostV1PromotionGatePanel locale={locale} />
        <PromotionGatePanel locale={locale} />
        <GaReleaseEvidenceBundlePanel locale={locale} />
        <RouteSmokeEvidencePanel locale={locale} />
        <ReleaseSecurityEvidencePanel locale={locale} />
        <ReleaseEvidenceMatrixPanel locale={locale} />
        <ReleaseTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("外部验收与激活", "External reviews and activation", "外部驗收與啟用", "외부 검증 및 활성화", "外部検証と有効化")} anchors="activation-intake activation-operations">
        <ExternalEvidenceHandoffTrainPanel locale={locale} />
        <ExternalEvidenceRelayTrainPanel locale={locale} />
        <ExternalEvidenceActivationTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("审核记录与材料", "Evidence collection and review", "審核記錄與材料", "검토 기록 및 자료", "審査履歴と資料")} anchors="evidence-collection">
        <EvidenceOperationsTrainPanel locale={locale} />
        <EvidenceCollectionTrainPanel locale={locale} />
        <EvidenceAdjudicationTrainPanel locale={locale} />
        <EvidenceAcceptanceTrainPanel locale={locale} />
        <EvidenceAuthorityCampaignTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("生产环境检查", "Production readiness", "生產環境檢查", "운영 환경 점검", "本番環境の確認")}>
        <QualityPolicySafetyReviewPanel locale={locale} />
        <EnterpriseControlPlaneCandidatePanel locale={locale} />
        <EnterpriseProductionGaPanel locale={locale} />
        <ProductionEvidenceAuthorityPanel locale={locale} />
        <ReleaseAuthorityDecisionLedgerPanel locale={locale} />
        <ProductionLifecycleClosurePanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("运维与恢复", "Operations and recovery", "運維與復原", "운영 및 복구", "運用と復旧")} anchors="operational-remediation-readiness">
        <PostGaOperationsTrainPanel locale={locale} />
        <AssuranceContinuationPanel locale={locale} />
        <OperationalLifecyclePanel locale={locale} />
        <OperationalSustainabilityPanel locale={locale} />
        <OperationalClosurePanel locale={locale} />
        <CompetitiveProductTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("历史版本与兼容性", "Version history and compatibility", "歷程版本與兼容性", "이전 버전 및 호환성", "過去のバージョンと互換性")}>
        <V14AcceptancePanel locale={locale} />
        <V15AcceptancePanel locale={locale} />
        <V151ReleaseCandidatePanel locale={locale} />
        <V16FeatureOwnershipPanel locale={locale} />
        <V161ApplicationContractsPanel locale={locale} />
        <V171V190SourceTrainPanel locale={locale} />
        <V1102V1200SourceTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={ui("早期版本验收", "Early release checks", "早期版本驗收", "초기 버전 검증", "初期版の検証")}>
        <PostV1FoundationPanel locale={locale} />
        <PostV1ClosurePanel locale={locale} />
        <PostV1HardeningPanel locale={locale} />
        <PostV1AcceptancePanel locale={locale} />
        <PostV1LifecyclePanel locale={locale} />
      </DeferredSection>
      </DeferredSection>
    </StudioSurface>
  );
}
