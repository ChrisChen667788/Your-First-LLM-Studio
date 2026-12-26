# 单一预览候选验收 · Preview candidate verification

本流程用于核对同一份网页预览。每次修补、换依赖或重建都生成新候选，旧记录分开保存。网页启动、桌面安装、真实推理和用户复访分别核实。此流程没有发布权限。

Use one web build per review. Start a new candidate after a patch, dependency change or rebuild. Web startup, desktop installation, real inference and voluntary return visits require separate evidence. These commands never authorize a release.

## 1. 冻结与封存 · Freeze and seal

在仓库根目录使用 Bash 和 Node 22.13 至 22.x。先检查复制范围，只带公开样例，排除本地配置、个人题包和密钥。为原数据与上一可用版本保留独立备份。以下目录由命令新建，后续保留当前终端变量。

Run from the repository root in Bash with Node 22.13–22.x. Review the copy list for private content first. Keep an independent backup of the previous build and its data. Continue in the same shell.

```bash
set -eu
B="$(mktemp -d "$HOME/first-llm-review.XXXXXXXX")"
D="$B/source"
A="$D/.next-build/standalone"
CLI="$PWD/scripts/verify-preview-candidate.mjs"
mkdir -p "$D/data" "$B/build-data" "$B/test-data"
cp -R app components features lib public scripts pages types "$D/"
cp -R data/fine-tune "$D/data/"
cp middleware.ts package.json package-lock.json tsconfig*.json next.config.mjs \
  tailwind.config.ts postcss.config.mjs release-state.json VERSION "$D/"
(cd "$D" && npm ci)
node "$CLI" freeze --root "$D" --out "$B/input.json"
(cd "$D" && NODE22_BIN="$(command -v node)" NEXT_DIST_DIR=.next-build \
  NEXT_TELEMETRY_DISABLED=1 LOCAL_AGENT_DATA_DIR="$B/build-data" npm run build)
mkdir -p "$A/.next-build/static" "$A/public"
cp -R "$D/.next-build/static/." "$A/.next-build/static/"
cp -R "$D/public/." "$A/public/"
node "$CLI" seal --root "$D" --input "$B/input.json" --artifact "$A" --out "$B/seal.json"
PIN="$(node -p 'require(process.argv[1]).candidateSha256' "$B/seal.json")"
printf 'Review directory %s\nCandidate SHA-256 %s\n' "$B" "$PIN"
```

独立验收人须通过另一渠道核对 `PIN`。拒绝符号链接、缺失静态资源和源码变化。Next 重写 `tsconfig.json` 时检查构建目录设置、重新冻结。自动生成的 `next-env.d.ts` 与外层构建缓存不参与源码核对。封存目录内的增删改都会影响核验。

Independent reviewers must obtain the candidate digest separately. Symlinks, incomplete assets and changed inputs block sealing. If Next edits `tsconfig.json`, check the output directory and freeze again. Generated `next-env.d.ts` and the outer build cache are outside the input list. Every file inside the sealed directory counts.

## 2. 核对副本与启动 · Check the copy and launch

使用副本运行，避免缓存写入封存目录。确认 35171 端口空闲。随后在浏览器打开 `http://127.0.0.1:35171/benchmarks/upgrade`。只在本次独立数据目录测试。

Use a fresh run copy so runtime caches cannot change the sealed files. Choose an unused loopback port. Open the URL above to review the UI. Keep test data separate.

```bash
cp -R "$A" "$B/run"
node "$CLI" verify --seal "$B/seal.json" --artifact "$B/run" --pin "$PIN"
(cd "$B/run" && exec env HOSTNAME=127.0.0.1 PORT=35171 NEXT_TELEMETRY_DISABLED=1 \
  LOCAL_AGENT_DATA_DIR="$B/test-data" node server.js) >"$B/server.log" 2>&1 &
PID=$!
curl --noproxy '*' --retry 10 --retry-connrefused --retry-delay 1 -fsS \
  http://127.0.0.1:35171/api/benchmarks/public-packs -o "$B/startup.json"
kill -0 "$PID"
```

## 3. 逐项记录 · Record each run

下例仅在上述请求成功且新服务仍运行时记录网页启动。失败时另存诊断输出，把对应项改为 `fail`。未测、结果待核或缺少执行位置信息时保留 `unknown`。后续测试使用新的输出文件名和对应原始记录。

The example records only a successful startup. On failure save the diagnostic output and set the affected check to `fail`. Use `unknown` or omit unchecked items. Give each run its own evidence file and receipt name.

```bash
cat > "$B/checks.json" <<'JSON'
{"mode":"developer","surface":"web","environment":"native","backend":"none","execution":"none","checks":{"start":"pass"}}
JSON
node "$CLI" record --seal "$B/seal.json" --artifact "$A" --pin "$PIN" \
  --checks "$B/checks.json" --evidence "$B/startup.json" --out "$B/receipts/start.json"
node "$CLI" report --seal "$B/seal.json" --pin "$PIN" \
  --receipts "$B/receipts" --out "$B/report.md"
node "$CLI" --help
```

| 记录范围 · Scope | 如何判断 · Interpretation |
|---|---|
| `fixture` / `developer` | 模拟只验软件分支，开发机结果限本机配置。Simulations cover control flow. A developer run covers only the tested setup. |
| `external` | 未签名为用户自述，保留失败和未验项。Unsigned external reports remain self-reported. Keep failures and unknowns visible. |
| `strict` | 通过需要新推理、实际执行位置和配方、判分器、模型制品三项摘要。A strict pass requires fresh inference, the execution location and all three digests. |
| 独立复跑 · Independent replay | 签署人分别声明 `differentDevice` 与 `independentOperator`。同一入口、后端和三项摘要与开发机对齐，独立完成推理、选型与同题复测。Device and operator independence are separate claims. Match the surface, backend and digests, then rerun inference, selection and retest independently. |

三项字段为 `recipeSha256`、`scorerSha256`、`modelSha256`，填在 `checks` 外。外部操作者在自己的机器上生成回执，设为 `mode=external` 并分别声明设备和操作者关系。经同意只交接脱敏后的回执与签名。核对系统版本和摘要的可识别性。原始输出、路径、提示词、私题、私钥和构建输入清单留在本地。

Put the three digest fields above at the top level of the checks file. External reviewers run `record` on their machine with mode `external`. Review OS details and hashes before sharing. With consent, exchange only the reviewed receipt and signature. Keep raw evidence, local paths, prompts, private tasks, private keys and input inventories local.

## 4. 独立回读与回退 · Independent review and rollback

独立操作者在本地对原样回执签名。复核人通过另一渠道确认公钥文件的 SHA-256，核实签署者身份，将回执和同名签名放入记录目录。每份报告使用一个核实过的公钥。保留对应的开发机参考记录。

The reviewer must verify the signer's identity and the SHA-256 of the public key file out of band. Keep the signed receipt byte-for-byte intact beside its signature and the developer reference. Use one verified signing key per report.

```bash
# Independent operator, using their own RSA key
openssl dgst -sha256 -sign "$PRIVATE_KEY" -out replay.json.sig replay.json

# Reviewer, after placing replay.json and replay.json.sig in B/receipts
node "$CLI" report --seal "$B/seal.json" --pin "$PIN" --receipts "$B/receipts" \
  --key "$PUBLIC_KEY" --key-sha256 "$VERIFIED_KEY_SHA256" --out "$B/review.md"
```

签名只确认签署来源。独立复核仍需核对实际运行与差异。未签收、候选不符或调用状态未知时，停止切换，检查原进程与历史，避免重复派发。结束测试后在原终端核对进程，再用 `kill "$PID"` 停止本次服务。保留本次目录，使用上一可用版本和对应数据备份的副本回退。误删本地目录时先停写，检查挂载、废纸篓和备份，在新位置恢复并确认历史后再启用。校验摘要无法恢复已删资料。

A signature identifies the signer. Review actual results and differences separately. With missing sign-off, a digest mismatch or an unresolved request, pause the switch and inspect history before retrying. Confirm the test process before stopping it with `kill "$PID"`. Preserve this review and roll back with the previous build and a copy of its matching data backup. After accidental deletion, stop writes, check mounts, trash and backups, then restore to a new location and verify history. A digest cannot recover deleted data.
