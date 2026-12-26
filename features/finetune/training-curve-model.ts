import type {
  AgentFineTuneCurvePoint,
  AgentFineTuneJob,
} from "@/lib/agent/types";
import type {
  TrainingChartPoint,
  TrainingChartRangePreset,
  TrainingChartSmoothingMode,
} from "./ui-cache-state";

type TrainingChartOverlaySeries = {
  jobId: string;
  label: string;
  status: AgentFineTuneJob["status"];
  latestStep?: number;
  trainPath: string;
  validPath: string;
  latestTrain?: TrainingChartPoint;
  latestValid?: TrainingChartPoint;
};

type TrainingChartMarker = {
  kind: "save" | "eval" | "best";
  step: number;
  x: number;
  y: number;
  label: string;
  value?: number | null;
  path?: string;
};

function getLossBaseline(loss?: number) {
  if (typeof loss === "number" && Number.isFinite(loss) && loss > 0) {
    return loss;
  }
  return 1;
}

function chartClamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

export function getFineTuneOverlayJobs(
  job: AgentFineTuneJob,
  jobs: AgentFineTuneJob[],
) {
  const adapterName = job.adapterName.trim();
  const recipeId = job.recipeId.trim();
  const datasetId = job.datasetId.trim();
  const baseModelRef = job.baseModelRef?.trim() || "";
  return jobs
    .filter((candidate) => {
      if (candidate.id === job.id || !candidate.curve?.length) return false;
      const sameAdapter = Boolean(
        adapterName && candidate.adapterName.trim() === adapterName,
      );
      const sameRecipeDataset = Boolean(
        !sameAdapter &&
        recipeId &&
        datasetId &&
        candidate.recipeId.trim() === recipeId &&
        candidate.datasetId.trim() === datasetId,
      );
      const sameBaseDataset = Boolean(
        !sameAdapter &&
        !sameRecipeDataset &&
        baseModelRef &&
        datasetId &&
        candidate.baseModelRef?.trim() === baseModelRef &&
        candidate.datasetId.trim() === datasetId,
      );
      return sameAdapter || sameRecipeDataset || sameBaseDataset;
    })
    .sort((left, right) => {
      const leftTime = new Date(
        left.completedAt || left.startedAt || 0,
      ).getTime();
      const rightTime = new Date(
        right.completedAt || right.startedAt || 0,
      ).getTime();
      return rightTime - leftTime;
    })
    .slice(0, 4);
}

function smoothTrainingPoints(points: TrainingChartPoint[], windowSize = 5) {
  if (points.length < windowSize) return points;
  const halfWindow = Math.floor(windowSize / 2);
  return points.map((point, index) => {
    const window = points.slice(
      Math.max(0, index - halfWindow),
      Math.min(points.length, index + halfWindow + 1),
    );
    const normalizedLoss =
      window.reduce((total, item) => total + item.normalizedLoss, 0) /
      Math.max(1, window.length);
    return {
      ...point,
      normalizedLoss,
    };
  });
}

export function buildTrainingChart(
  job: AgentFineTuneJob,
  range: TrainingChartRangePreset = "all",
  overlayJobs: AgentFineTuneJob[] = [],
  smoothingMode: TrainingChartSmoothingMode = "raw",
) {
  const width = 360;
  const height = 180;
  const plot = { left: 42, right: 14, top: 18, bottom: 34 };
  const points = (job.curve || []).filter(
    (point): point is AgentFineTuneCurvePoint =>
      (point.split === "train" || point.split === "valid") &&
      Number.isFinite(point.step) &&
      Number.isFinite(point.loss),
  );

  if (points.length < 2) return null;

  const sortedPoints = [...points].sort(
    (left, right) => left.step - right.step,
  );
  const minStep = sortedPoints[0]?.step ?? 0;
  const maxStep = sortedPoints.at(-1)?.step ?? 0;
  const stepWindow = (() => {
    if (range === "first-300") {
      return {
        visibleStartStep: minStep,
        visibleEndStep: Math.min(maxStep, minStep + 300),
      };
    }
    if (range === "last-300") {
      return {
        visibleStartStep: Math.max(minStep, maxStep - 300),
        visibleEndStep: maxStep,
      };
    }
    if (range === "last-100") {
      return {
        visibleStartStep: Math.max(minStep, maxStep - 100),
        visibleEndStep: maxStep,
      };
    }
    return { visibleStartStep: minStep, visibleEndStep: maxStep };
  })();
  const visiblePoints = sortedPoints.filter(
    (point) =>
      point.step >= stepWindow.visibleStartStep &&
      point.step <= stepWindow.visibleEndStep,
  );
  const effectivePoints =
    visiblePoints.length >= 2 ? visiblePoints : sortedPoints;
  const effectiveMinStep = effectivePoints[0]?.step ?? minStep;
  const effectiveMaxStep = effectivePoints.at(-1)?.step ?? maxStep;
  const domainMinStep = Math.floor(effectiveMinStep / 100) * 100;
  const domainMaxStep = Math.max(
    domainMinStep + 100,
    Math.ceil(effectiveMaxStep / 100) * 100,
  );
  const buildBaseline = (chartPoints: AgentFineTuneCurvePoint[]) => {
    const train = getLossBaseline(
      chartPoints.find((point) => point.split === "train")?.loss ??
        chartPoints[0]?.loss,
    );
    const valid = getLossBaseline(
      chartPoints.find((point) => point.split === "valid")?.loss ?? train,
    );
    return { train, valid };
  };
  const baselineBySplit = buildBaseline(sortedPoints);
  const overlayInputs = overlayJobs
    .map((overlayJob) => {
      const overlayPoints = (overlayJob.curve || [])
        .filter(
          (point): point is AgentFineTuneCurvePoint =>
            (point.split === "train" || point.split === "valid") &&
            Number.isFinite(point.step) &&
            Number.isFinite(point.loss),
        )
        .sort((left, right) => left.step - right.step);
      if (overlayPoints.length < 2) return null;
      return {
        job: overlayJob,
        points: overlayPoints,
        baselineBySplit: buildBaseline(overlayPoints),
      };
    })
    .filter(
      (
        entry,
      ): entry is {
        job: AgentFineTuneJob;
        points: AgentFineTuneCurvePoint[];
        baselineBySplit: { train: number; valid: number };
      } => Boolean(entry),
    );
  const normalizeLoss = (
    point: AgentFineTuneCurvePoint,
    baseline: { train: number; valid: number },
  ) => point.loss / baseline[point.split];
  const normalizedValues = [
    ...effectivePoints.map((point) => normalizeLoss(point, baselineBySplit)),
    ...overlayInputs.flatMap((overlay) =>
      overlay.points
        .filter(
          (point) => point.step >= domainMinStep && point.step <= domainMaxStep,
        )
        .map((point) => normalizeLoss(point, overlay.baselineBySplit)),
    ),
  ];
  const minNormalizedLoss = Math.min(...normalizedValues);
  const maxNormalizedLoss = Math.max(
    ...normalizedValues,
    minNormalizedLoss + 0.001,
  );
  // Zoom into later steps without changing the normalization baseline.
  const zoomed = effectivePoints.length !== sortedPoints.length;
  const padding = Math.max(
    zoomed ? 0.001 : 0.04,
    (maxNormalizedLoss - minNormalizedLoss) * 0.12,
  );
  const minLoss = Math.max(0, minNormalizedLoss - padding);
  const maxLoss = Math.max(zoomed ? 0 : 1, maxNormalizedLoss + padding);
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const stepDomainSpan = Math.max(100, domainMaxStep - domainMinStep);
  const toX = (step: number) =>
    plot.left +
    ((Math.max(domainMinStep, Math.min(step, domainMaxStep)) - domainMinStep) /
      stepDomainSpan) *
      plotWidth;
  const toY = (normalizedLoss: number) =>
    plot.top +
    (1 - (normalizedLoss - minLoss) / Math.max(0.001, maxLoss - minLoss)) *
      plotHeight;
  const toChartPoint = (
    point: AgentFineTuneCurvePoint,
    baseline: { train: number; valid: number } = baselineBySplit,
  ): TrainingChartPoint => ({
    ...point,
    rawLoss: point.loss,
    normalizedLoss: normalizeLoss(point, baseline),
    x: toX(point.step),
    y: toY(normalizeLoss(point, baseline)),
  });
  const toSmoothedChartPoints = (chartPoints: TrainingChartPoint[]) =>
    smoothingMode === "smooth-5"
      ? smoothTrainingPoints(chartPoints).map((point) => ({
          ...point,
          y: toY(point.normalizedLoss),
        }))
      : chartPoints;
  const trainPoints = effectivePoints
    .filter((point) => point.split === "train")
    .map((point) => toChartPoint(point));
  const validPoints = effectivePoints
    .filter((point) => point.split === "valid")
    .map((point) => toChartPoint(point));
  const trainPathPoints = toSmoothedChartPoints(trainPoints);
  const validPathPoints = toSmoothedChartPoints(validPoints);
  const toPath = (chartPoints: TrainingChartPoint[]) =>
    chartPoints
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`,
      )
      .join(" ");
  const overlaySeries: TrainingChartOverlaySeries[] = overlayInputs
    .map((overlay) => {
      const overlayEffectivePoints = overlay.points.filter(
        (point) => point.step >= domainMinStep && point.step <= domainMaxStep,
      );
      const trainOverlayPoints = overlayEffectivePoints
        .filter((point) => point.split === "train")
        .map((point) => toChartPoint(point, overlay.baselineBySplit));
      const validOverlayPoints = overlayEffectivePoints
        .filter((point) => point.split === "valid")
        .map((point) => toChartPoint(point, overlay.baselineBySplit));
      const trainOverlayPathPoints = toSmoothedChartPoints(trainOverlayPoints);
      const validOverlayPathPoints = toSmoothedChartPoints(validOverlayPoints);
      return {
        jobId: overlay.job.id,
        label: overlay.job.adapterName || overlay.job.id,
        status: overlay.job.status,
        latestStep: overlayEffectivePoints.at(-1)?.step,
        trainPath: toPath(trainOverlayPathPoints),
        validPath: toPath(validOverlayPathPoints),
        latestTrain: trainOverlayPoints.at(-1),
        latestValid: validOverlayPoints.at(-1),
      };
    })
    .filter((series) => series.trainPath || series.validPath);
  const yTicks = Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    const value = maxLoss - (maxLoss - minLoss) * ratio;
    return { value, y: plot.top + plotHeight * ratio };
  });
  const intervals = Math.min(10, stepDomainSpan / 100);
  const xTicks = Array.from(
    { length: intervals + 1 },
    (_, index) => Math.round(domainMinStep + (index * stepDomainSpan) / intervals),
  ).map((step) => ({ step, x: toX(step) }));
  const saveMarkers = (job.checkpointEvents || [])
    .filter(
      (event) => event.step >= domainMinStep && event.step <= domainMaxStep,
    )
    .map((event): TrainingChartMarker => ({
      kind: "save",
      step: event.step,
      x: toX(event.step),
      y: plot.top + 12,
      label: `save ${event.step}`,
      value: event.value,
      path: event.path,
    }));
  const evalMarkers = validPoints.map((point): TrainingChartMarker => ({
    kind: "eval",
    step: point.step,
    x: point.x,
    y: chartClamp(point.y - 10, plot.top + 8, plot.top + plotHeight - 8),
    label: `eval ${point.step}`,
    value: point.rawLoss,
  }));
  const bestPoint =
    job.bestCheckpoint &&
    job.bestCheckpoint.step >= domainMinStep &&
    job.bestCheckpoint.step <= domainMaxStep
      ? validPoints.find((point) => point.step === job.bestCheckpoint?.step) ||
        trainPoints.find((point) => point.step === job.bestCheckpoint?.step)
      : undefined;
  const bestMarker =
    job.bestCheckpoint &&
    job.bestCheckpoint.step >= domainMinStep &&
    job.bestCheckpoint.step <= domainMaxStep
      ? ({
          kind: "best",
          step: job.bestCheckpoint.step,
          x: toX(job.bestCheckpoint.step),
          y: bestPoint?.y ?? plot.top + 20,
          label: `best ${job.bestCheckpoint.step}`,
          value: job.bestCheckpoint.value,
          path: job.bestCheckpoint.path,
        } satisfies TrainingChartMarker)
      : null;

  return {
    width,
    height,
    plot,
    plotWidth,
    plotHeight,
    visibleStartStep: effectiveMinStep,
    visibleEndStep: effectiveMaxStep,
    trainPath: toPath(trainPathPoints),
    validPath: toPath(validPathPoints),
    overlaySeries,
    trainPoints,
    validPoints,
    trainPathPoints,
    validPathPoints,
    saveMarkers,
    evalMarkers,
    bestMarker,
    yTicks,
    xTicks,
    latestTrain: trainPoints.at(-1),
    latestValid: validPoints.at(-1),
    firstTrain: trainPoints[0],
    firstValid: validPoints[0],
  };
}
