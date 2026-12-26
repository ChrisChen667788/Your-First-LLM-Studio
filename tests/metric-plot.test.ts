import assert from "node:assert/strict";
import test from "node:test";
import { metricPlot, nearestMetricIndex, type PlotSeries } from "@/features/admin/metric-plot";

function series(...samples: [number, number | null][]): PlotSeries {
  return {
    label: "GPU",
    tone: "cyan",
    values: samples.map(([sec, value]) => ({ timestamp: new Date(sec * 1000).toISOString(), value })),
  };
}

test("aligns traces by time and draws zero without treating missing observations as zero", () => {
  const plot = metricPlot([series([10, 80], [0, 0]), series([2, 50], [10, null])], true);
  assert.deepEqual(plot.x, [0, 20, 100]);
  assert.deepEqual(plot.tracks[0].heights, [100, null, 20]);
  assert.deepEqual(plot.tracks[1].values, [null, 50, null]);
  assert.equal(plot.tracks[0].path.split("M").length - 1, 2);
  assert.equal(plot.hasData, true);
});

test("skips invalid timestamps and distinguishes sensor absence from an idle device", () => {
  const line = series([0, NaN], [0, null]);
  line.values.push({ timestamp: "invalid", value: 33 });
  assert.equal(metricPlot([line], false).hasData, false);
  assert.equal(metricPlot([], false).hasData, false);
  const plot = metricPlot([series([1, 0])], false);
  assert.deepEqual(plot.x, [50]);
  assert.equal(plot.hasData, true);
  assert.equal(plot.max, 1);
});

test("an interrupted connection does not draw a continuous activity line", () => {
  const plot = metricPlot([series([0, 200], [60, 300], [121, 150])], false);
  assert.equal(plot.max, 300);
  assert.deepEqual(plot.tracks[0].path.match(/[ML]/g), ["M", "L", "M"]);
});

test("pointer inspection chooses the nearest timestamp on an irregular time axis", () => {
  const x = [0, 2, 4, 7, 100];
  assert.deepEqual([-1, 3.2, 11, 55, 101].map((at) => nearestMetricIndex(x, at)), [0, 2, 3, 4, 4]);
  assert.equal(nearestMetricIndex([50], 99), 0);
});

test("area shading follows the line segments and never fills an interruption", () => {
  const { tracks } = metricPlot([series([0, 4], [1, 2], [2, null], [3, 3], [4, 4])], false);
  assert.equal(tracks[0].area.match(/Z/g)?.length, 2);
  assert.match(tracks[0].area, /V100H0Z M75,/);
  assert.equal(metricPlot([series([0, 1], [61, 1])], false).tracks[0].area, "");
});
