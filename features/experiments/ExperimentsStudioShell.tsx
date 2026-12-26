"use client";

import Link from "next/link";
import { useLocale } from "@/components/layout/LocaleProvider";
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
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  return (
    <StudioSurface accent="amber" className="flex flex-col gap-4">
      <StudioIdentityBand
        accent="amber"
        className="mb-0"
        eyebrow=""
        title={en ? "Experiment history" : "实验记录"}
        description={en ? "Review recent runs, outputs and related tasks." : "按类型和状态查找记录，查看结果和关联任务。"}
        side={
          <div className="flex flex-wrap gap-2">
            <Link href="/compare" className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {en ? "Compare models" : "对比模型"}
            </Link>
            <Link href="/fine-tune" className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {en ? "Fine-tune" : "微调"}
            </Link>
            <Link href="/benchmarks" className="rounded-lg border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm text-cyan-50 hover:bg-cyan-400/20">
              {en ? "Run evaluation" : "开始评测"}
            </Link>
          </div>
        }
      />
      <ExperimentTimelinePanel locale={locale} showRetention />
      <h2 className="mt-2 text-base font-semibold text-white">{en ? "Diagnostics and releases" : "诊断与发布记录"}</h2>
      <DeferredSection title={en ? "Desktop app and extensions" : "桌面应用与扩展"} anchors="extension-ecosystem-acceptance">
        <ExtensionEcosystemEvidencePanel locale={locale} />
        <DesktopOnboardingReleasePanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Evaluation and fine-tuning checks" : "评测与微调验证"}>
        <V163BenchmarkQualificationPanel locale={locale} />
        <V164OfficialEvaluatorsPanel locale={locale} />
        <V165BenchmarkReproducibilityPanel locale={locale} />
        <V166BenchmarkDecisionPanel locale={locale} />
        <V167WorkflowExecutionPanel locale={locale} />
        <V168FineTuneExecutionTruthPanel locale={locale} />
        <V169FineTuneQualityExportPanel locale={locale} />
        <V170BenchmarkCandidateMultimodalPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Release checks and security" : "发布检查与安全"} anchors="post-v1-promotion-gate">
        <ArtifactFederationTrustPanel locale={locale} />
        <PostV1PromotionGatePanel locale={locale} />
        <PromotionGatePanel locale={locale} />
        <GaReleaseEvidenceBundlePanel locale={locale} />
        <RouteSmokeEvidencePanel locale={locale} />
        <ReleaseSecurityEvidencePanel locale={locale} />
        <ReleaseEvidenceMatrixPanel locale={locale} />
        <ReleaseTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "External reviews and activation" : "外部验收与激活"} anchors="activation-intake activation-operations">
        <ExternalEvidenceHandoffTrainPanel locale={locale} />
        <ExternalEvidenceRelayTrainPanel locale={locale} />
        <ExternalEvidenceActivationTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Evidence collection and review" : "审核记录与材料"} anchors="evidence-collection">
        <EvidenceOperationsTrainPanel locale={locale} />
        <EvidenceCollectionTrainPanel locale={locale} />
        <EvidenceAdjudicationTrainPanel locale={locale} />
        <EvidenceAcceptanceTrainPanel locale={locale} />
        <EvidenceAuthorityCampaignTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Production readiness" : "生产环境检查"}>
        <QualityPolicySafetyReviewPanel locale={locale} />
        <EnterpriseControlPlaneCandidatePanel locale={locale} />
        <EnterpriseProductionGaPanel locale={locale} />
        <ProductionEvidenceAuthorityPanel locale={locale} />
        <ReleaseAuthorityDecisionLedgerPanel locale={locale} />
        <ProductionLifecycleClosurePanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Operations and recovery" : "运维与恢复"} anchors="operational-remediation-readiness">
        <PostGaOperationsTrainPanel locale={locale} />
        <AssuranceContinuationPanel locale={locale} />
        <OperationalLifecyclePanel locale={locale} />
        <OperationalSustainabilityPanel locale={locale} />
        <OperationalClosurePanel locale={locale} />
        <CompetitiveProductTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Version history and compatibility" : "历史版本与兼容性"}>
        <V14AcceptancePanel locale={locale} />
        <V15AcceptancePanel locale={locale} />
        <V151ReleaseCandidatePanel locale={locale} />
        <V16FeatureOwnershipPanel locale={locale} />
        <V161ApplicationContractsPanel locale={locale} />
        <V171V190SourceTrainPanel locale={locale} />
        <V1102V1200SourceTrainPanel locale={locale} />
      </DeferredSection>
      <DeferredSection title={en ? "Early release checks" : "早期版本验收"}>
        <PostV1FoundationPanel locale={locale} />
        <PostV1ClosurePanel locale={locale} />
        <PostV1HardeningPanel locale={locale} />
        <PostV1AcceptancePanel locale={locale} />
        <PostV1LifecyclePanel locale={locale} />
      </DeferredSection>
    </StudioSurface>
  );
}
