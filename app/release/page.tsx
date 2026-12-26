import type { Metadata } from "next";
import { readPublicReleaseEvidence } from "@/features/experiments/public-release-evidence";
import { ReleaseOverview } from "./ReleaseOverview";

export const metadata: Metadata = {
  title: "发布状态 · Release status",
  description: "查看源码版本、发行状态和历史发布资料。",
};

export default function ReleasePage() {
  const { docsFiles, demoCapture, distillation, totals, blockers, releaseNoteDraft } = readPublicReleaseEvidence();
  const flow = demoCapture.flows[0];
  // Send public summaries only. Local distillation paths and operation IDs stay on the server.
  return (
    <ReleaseOverview
      archive={{
        docsFiles,
        totals,
        blockers,
        releaseNoteDraft,
        captured: demoCapture.verifiedFlowCount,
        flowCount: demoCapture.flowCount,
        operations: distillation.completedOperationCount,
        example: flow && {
          label: flow.label,
          route: flow.route,
          purpose: flow.purpose,
          ok: flow.ok,
          screenshotPath: flow.screenshotPath,
        },
      }}
    />
  );
}
