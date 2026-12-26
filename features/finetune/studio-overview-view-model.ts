"use client";

import { useCallback, useMemo } from "react";
import type { AgentFineTuneJob, AgentFineTuneSummary } from "@/lib/agent/types";
import type { FineTuneJobGroupKey, FineTuneWorkspaceTab } from "./state";
import type { TrainingChartRangePreset } from "./ui-cache-state";
import type { getFineTuneStudioCopy } from "./studio-copy";

type FineTuneStudioCopy = ReturnType<typeof getFineTuneStudioCopy>;
type FineTuneJobGroup = {
  key: FineTuneJobGroupKey;
  label: string;
  jobs: AgentFineTuneJob[];
};
type FineTuneWorkspaceTabItem = {
  key: FineTuneWorkspaceTab;
  label: string;
  count: number;
};

export function useFineTuneStudioOverviewViewModel(input: {
  summary: AgentFineTuneSummary | null;
  activeWorkspaceTab: FineTuneWorkspaceTab;
  text: FineTuneStudioCopy;
}) {
  const getChartRangeLabel = useCallback(
    (range: TrainingChartRangePreset) => {
      switch (range) {
        case "first-300":
          return input.text.chartRangeFirst300;
        case "last-300":
          return input.text.chartRangeLast300;
        case "last-100":
          return input.text.chartRangeLast100;
        default:
          return input.text.chartRangeAll;
      }
    },
    [
      input.text.chartRangeAll,
      input.text.chartRangeFirst300,
      input.text.chartRangeLast100,
      input.text.chartRangeLast300,
    ],
  );

  const jobGroups = useMemo<FineTuneJobGroup[]>(() => {
    const jobs = input.summary?.jobs || [];
    return [
      {
        key: "active",
        label: input.text.jobGroupActive,
        jobs: jobs.filter(
          (job) => job.status === "queued" || job.status === "running",
        ),
      },
      {
        key: "needs-review",
        label: input.text.jobGroupNeedsReview,
        jobs: jobs.filter(
          (job) => job.status === "failed" || job.status === "cancelled",
        ),
      },
      {
        key: "completed",
        label: input.text.jobGroupCompleted,
        jobs: jobs.filter((job) => job.status === "completed"),
      },
      {
        key: "staged",
        label: input.text.jobGroupStaged,
        jobs: jobs.filter(
          (job) => job.status === "staged" || job.status === "draft",
        ),
      },
    ];
  }, [
    input.summary?.jobs,
    input.text.jobGroupActive,
    input.text.jobGroupCompleted,
    input.text.jobGroupNeedsReview,
    input.text.jobGroupStaged,
  ]);

  const jobs = input.summary?.jobs || [];
  const activeJobCount = jobs.filter(
    (job) => job.status === "queued" || job.status === "running",
  ).length;
  const completedJobCount =
    jobs.filter((job) => job.status === "completed").length;
  const failedJobCount = jobs.filter(
    (job) => job.status === "failed" || job.status === "cancelled",
  ).length;
  const readyAdapterCount =
    input.summary?.adapters.filter((adapter) => adapter.status === "ready")
      .length || 0;
  const activeWorkspaceSummary =
    input.activeWorkspaceTab === "setup"
      ? input.text.setupSummary
      : input.activeWorkspaceTab === "runs"
        ? input.text.runsSummary
        : input.text.assetsSummary;
  const workspaceTabs = useMemo(
    () =>
      [
        {
          key: "setup" as const,
          label: input.text.tabSetup,
          count:
            (input.summary?.datasets?.length || 0) +
            (input.summary?.recipes?.length || 0),
        },
        {
          key: "runs" as const,
          label: input.text.tabRuns,
          count: input.summary?.jobs?.length || 0,
        },
        {
          key: "assets" as const,
          label: input.text.tabAssets,
          count:
            (input.summary?.localTargets?.length || 0) +
            (input.summary?.adapters?.length || 0),
        },
      ] satisfies FineTuneWorkspaceTabItem[],
    [
      input.summary?.adapters?.length,
      input.summary?.datasets?.length,
      input.summary?.jobs?.length,
      input.summary?.localTargets?.length,
      input.summary?.recipes?.length,
      input.text.tabAssets,
      input.text.tabRuns,
      input.text.tabSetup,
    ],
  );

  return {
    activeJobCount,
    activeWorkspaceSummary,
    completedJobCount,
    failedJobCount,
    getChartRangeLabel,
    jobGroups,
    readyAdapterCount,
    workspaceTabs,
  };
}
