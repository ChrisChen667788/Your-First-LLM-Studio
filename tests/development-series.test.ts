import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import state from "../release-state.json";
import { RELEASE_TRAIN_ACTIVE_VERSION } from "@/features/experiments/release-train";

test("development index uses ordered prerelease IDs with a unique behavior and existing implementation per entry", () => {
  const entries = new Set<string>();
  const index = readFileSync("docs/next-200.md", "utf8");
  for (const [group, name] of ["first-use", "return", "decision", "performance"].entries()) {
    const page = "next-" + name + ".md";
    assert.ok(index.includes("](./" + page + ")"));
    const lines = readFileSync("docs/" + page, "utf8")
      .split("\n")
      .filter((line) => line.startsWith("| v"));
    assert.equal(lines.length, 50);
    for (const [offset, line] of lines.entries()) {
      const cells = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replaceAll("`", ""));
      const [version, behavior, files, review] = cells;
      const major = group < 2 ? 1 : 2;
      const minor = (major === 1 ? 16 : 0) + (group % 2) * 10 + Math.floor(offset / 5);
      assert.equal(version, "v" + major + "." + minor + ".0-dev." + ((offset % 5) + 1));
      assert.equal(cells.length, 4, version);
      assert.ok(behavior.length && review.length && !entries.has(behavior), version);
      entries.add(behavior);
      for (const file of files.split("、")) {
        const path = file.includes("/") ? file : "features/benchmark/" + file;
        assert.match(path, /^features\/benchmark\/[a-zA-Z-]+\.tsx?$/);
        assert.ok(existsSync(path), version + " " + path);
      }
    }
  }
  assert.equal(RELEASE_TRAIN_ACTIVE_VERSION, state.activeMilestone);
  assert.equal("v" + readFileSync("VERSION", "utf8").trim(), state.activeMilestone);
  for (const tag of [state.latestPublicGitHubRelease, state.latestDesktopCandidate]) {
    assert.doesNotMatch(tag, /-dev\./);
  }
});
