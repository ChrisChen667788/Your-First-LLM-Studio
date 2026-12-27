#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
# Only the release metadata belongs here. Personal benchmark history may contain
# private prompts and can describe a different revision or machine.
VERSION="$(node - <<'NODE'
const fs = require("node:fs");
const version = fs.readFileSync("VERSION", "utf8").trim();
const state = require("./release-state.json");
if (/-dev\.\d+$/.test(version)) {
  console.error("Development builds are not release candidates. See docs/release-process.md before preparing an RC.");
  process.exit(1);
}
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-rc\.[1-9]\d*)?$/.test(version)) {
  console.error("Expected X.Y.Z or X.Y.Z-rc.N in VERSION.");
  process.exit(1);
}
const lock = require("./package-lock.json");
if ([require("./package.json").version, state.sourceVersion, lock.version, lock.packages?.[""]?.version]
    .some(value => value !== version)) {
  console.error("VERSION, package.json, package-lock.json and release-state.json must identify the same source.");
  process.exit(1);
}
process.stdout.write(version);
NODE
)"
mkdir -p docs/releases
for existing in "docs/releases/v${VERSION}_"*.md; do
  if [[ -e "$existing" ]]; then
    echo "Existing release note preserved: $existing"
    exit 0
  fi
done
DATE_STAMP="$(date +%F)"
RELEASE_FILE="docs/releases/v${VERSION}_${DATE_STAMP}.md"
GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
set -o noclobber
cat > "$RELEASE_FILE" <<EOF_NOTE
# v${VERSION} · ${DATE_STAMP} · [用户能完成的关键任务]

<!-- Draft only. Replace prompts, verify the final commit and remove unused sections before publishing. -->
[用一句话说明谁值得升级、为何升级。注明源码、候选包或正式版，以及适用平台。]

## 是否需要重新评测 / Do I need to rerun?

[哪些旧报告受影响？选择重开、用原答重判或重新调用。写明判分器、题单版本、调用预算及无需重测的情况。]

## 重要变化 / Highlights

- **[主要功能]** [入口、能解决的问题和可见结果。]

## 关键修复 / Fixes

- **[受影响的场景]** [原来的错误、现在的行为，以及旧结果是否需要重测。]

## 升级与兼容性 / Upgrade

[升级步骤、数据格式变化、迁移与回退方法。若无需迁移，请明确说明。]

## 验证与限制 / Verification

- 草稿基线 \`${GIT_SHA}\`。发布前核对最终提交、测试结果和可下载文件。
- [仅列可公开的实测条件和结果。说明仍未验证的设备，附已脱敏的复测步骤或截图。]
- [发行包名、架构、SHA-256、签名和公证状态。仅发源码时注明没有安装包。]

[贡献者及完整变更链接。发布前移除占位文字，核对前一个公开标签与当前提交。]
EOF_NOTE
echo "Created draft: $RELEASE_FILE"
