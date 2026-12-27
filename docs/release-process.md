# 发布说明怎么写

读者打开首页时，先回答「这次更新会改变我选模型的决定吗？」。维护者在准备正式发布时，再回答「我的旧数据还能用吗？应该安装哪一个文件？」。

[版本选择表](../CHANGELOG.md#downloads) · [发布存档](./releases/README.md) · [页面及镜像检查](./github-repository-setup-checklist.md)

## 版本号

- 项目沿用 [SemVer](https://semver.org/lang/zh-CN/)。公开约定包括已记录的 API、命令行选项和可导入的评测格式。无法兼容地变更这些约定时升主版本，兼容地新增功能升次版本，向后兼容的错误修复升修订号。
- 集成开发采用 `X.Y.Z-dev.N`，其中 N 为正整数。开发明细记录行为和复核方法，只有实际构建才有对应的源码或产物。开发标识不创建公开标签。[复访统计](./next-200.md)变更既有指标含义，跨入 2.x。[设备观测](./continuation-300.md)默认格式与完成语义变更，跨入 3.x。[原始收据 v2](./receipt-migration.md) 成为设备 CLI 默认输出，旧版严格读取器需要显式选择 v1，因此进入 4.x。分享摘要与原始收据是两套独立格式。[网页试跑协议 2](./trial-profile.md)要求先选择模型再申请票据，旧客户端需升级，因此进入 5.x。[并发报告 v2](./cycle-capacity.md) 将 CLI 默认输出改为逐请求结果与指标分列，旧读取器需使用 `--format v1`，因此进入 6.x。[响应诊断 v3](./cycle-response-diagnostics.md) 增加逐次观测并改变并发 CLI 默认输出，旧读取器需选择 `--format v2`，因此进入 7.x。[同题与票据复测 v2](./structured-observations.md) 改变了两条测试命令的默认 JSON 包装，7.x 严格读取器需显式选择 `--format v1`，因此进入 8.x。[单份 JSONL 摘要 v2](./batch-history.md) 默认分开核对期望分母和额外答卷，增加试算规则，旧版接收程序需选择 v1 导出，因此进入 9.x。发行前统一更新四处源码标识并从目标提交重新测试。
- 候选包使用目标版本加 `-rc.1`、`-rc.2`，在 GitHub 勾选预发布。相同发布号不替换内容。发布后发现问题时发新修订版。
- 主分支的日常变化合并到 [CHANGELOG](../CHANGELOG.md) 的「尚未发布」，需要精确复现时附提交号。历史研发批次保留在开发档案中。它们不决定下一次公开版本号。源码基线、候选包和已发布版本可以暂时不同。
- `VERSION`、`package.json`、锁文件根包及 `release-state.json` 的源码标识随同一次集成或正式版本准备更新。公开版本和候选包字段只在对应发布可访问后更新。不要为一次开发进度更新创建标签。

## 写给谁看

| 位置 | 写什么 |
| --- | --- |
| README | 最多三条近日变化。保留影响选择结果、升级安全或常用操作的内容。有重要兼容性风险时放在第一条。 |
| CHANGELOG | 按发布日期倒序合并同类项。写清新增能力、关键错误、受影响人群、是否需要重测与迁移。旧版的代表性变化只写一次。 |
| GitHub Release | 绑定标签与最终提交，写出支持平台、获取方式、升级和回退方法、已知限制。若有二进制包，标明签名状态、校验和及验证环境。 |
| 开发档案 | 保存测试细节、截图与复跑步骤。代码整理、文案小改与内部任务编号留在提交记录。 |

例如，「修复超时统计」可以改成「之前只看到答对的那一题。现在另一题的 9 秒超时也会显示，两道任务严格通过 1/2。请用保留的原答复核旧报告。」只有在适用版本和历史行为都核实后才写入正式说明。

## 发布前核对

1. 从未发布条目选出本次变化，检查破坏性修改、用户需要采取的行动、旧档和回退。用 `./scripts/prepare-release.sh` 生成草稿，已有同版本记录会保留。脚本不读取个人答卷，不打标签，也不上传。
2. 运行 `npm run validate:release-truth`、`./node_modules/.bin/tsc --noEmit`、`npm run typecheck:changed`、`npm run lint`、`npm test` 和 `npm run build`。用生产构建运行 `npm run smoke:ci-routes` 和对应截图检查。按改动复核 Agent、Compare、Fine-tune、Models、Benchmarks、Retrieval、Experiments 和 Admin。检查检索权限、实验保留策略和运行时切换等受影响的流程。
3. 评测变化须复核同一条失败样本在页面、导出文件和自动检查中的结果。性能变化注明设备、模型、量化、运行时、负载和基准。区分协议测试、开发机实测、用户自测与独立复现。仅发布已检查的公开数据。对远端、第三方服务或其他设备未验证的部分写明限制。
4. 更新日志和下载说明，去掉所有占位文案。确认版本、产物、校验和及分发状态后，再按授权创建发布提交与标签。发布后检查 GitHub 与各镜像的默认分支、下载链接、图片及文件摘要。签名和外部验收仍以 [release-state.json](../release-state.json) 为准。

[历次说明](./releases/) · [早期发布节奏](./v0.2.x-cadence.md) · [v0.3 设计记录](./v0.3.0-preread.md)

## 与判分有关的变更

| 变更范围 | 发布说明必须回答 | 用户应保留什么 |
|---|---|---|
| 展示、筛选、历史读取 | 原始分数和分母是否变了，重开报告能否核对？ | 原报告及应用提交号 |
| 判分器或规则 | 哪些题受影响？原答可否重判？已有汇总是否需要重算？ | 原答、旧规则与新版判分配置 |
| 请求派发、模型或采样 | 哪些题必须重新调用？预算和失败恢复有何变化？ | 冻结题单、模型修订、运行设置和环境 |
| 导入导出、桌面包 | 是否向后兼容？如何回滚？下载附件是否与验收的文件一致？ | 原始导出副本、平台、完整校验值 |

自动生成说明由 [GitHub 分类](../.github/release.yml) 汇集已合并 PR。没有标签的 PR 会落入其他改动。整理时先说明是否有判分或兼容性影响，合并同类修复，在末尾附贡献者及完整比较链接。直接提交的变化还要核对 Git 历史。检查安装包时对最终下载字节计算 SHA-256。候选文件若重打包，按新制品复验。版本号相同不能代替校验。

**For release editors.** Record the source revision, runtime and scoring rules separately. Tell users when they can reopen an existing report, when to rescore saved answers and when new inference is necessary. Verify the final download and its hash before naming a package. Preserve the original notes, dates and assets when adding navigation to older releases.
