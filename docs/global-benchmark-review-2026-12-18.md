# First LLM Studio 的全球用户评测体验

2026-12-18 · 产品与技术评审 · [逐版计划](./iteration-design-2026-12-18.md) · [资源清点和九份数据文件的实际校验结果](./multilingual-audit-2026-12-18.json)

**用户要做的决定是，在这台电脑上，换用某个模型、量化或 LoRA 后，我平时使用的语言和任务会改善吗？** 把本机实际结果、公开能力参考和个人任务分开放。下次换模型，原先失败的题自动入选，用户确认后再开始推理。

举例来说，墨西哥的开发者可能习惯英文界面，处理西班牙语工单，要求最终输出固定的英文 JSON 字段。他需要同时知道拉美西语知识题表现、墨西哥当地语境是否适用、旧订单是否仍会读错。即使前者提高了，也不能抵消金额错误。类似地，在新加坡用中文界面测试中英混输，不能因所在国家默认一种语言。

## 1. 竞品怎么做

核对了官方文档、上游资源目录与代码。下表为当日可复核的项目或文件数，地区、书写系统、试验条目均可能单列。目录存在不保证每个界面已翻译或经过母语者验收。未对竞品做同机计时，不能据此推断速度排名。

| 参考产品 | 核对到的事实 | 具体借鉴 |
|---|---|---|
| [LM Studio 语言设置](https://lmstudio.ai/docs/app/user-interface/languages)与[本地化仓库](https://github.com/lmstudio-ai/localization/tree/c6f5e3a99a53a4f32679cd4ea9a0fd66d79972a8) | 文档列举英、中、西、法、德、韩、俄等，另有 26+。仓库有 39 个带 chat.json 的目录，含简繁、香港和两种葡语。社区用 PR 补语言资源。 | 把[发现与下载模型](https://lmstudio.ai/docs/app/basics/download-model)里的关键词、仓库名、链接搜索移植到题库。默认给最小匹配分片。下载前显示许可和大小。 |
| [Open WebUI](https://github.com/open-webui/open-webui/blob/e18db2e4badac10eb50c219483694b6cccf1faea/src/lib/i18n/locales/languages.json) | 64 个选项，含美英、英英、加拿大法语、阿拉伯语、希伯来语、印地语、乌兹别克文两种文字和 Doge 趣味项。[实现](https://github.com/open-webui/open-webui/blob/e18db2e4badac10eb50c219483694b6cccf1faea/src/lib/i18n/index.ts)有多级检测、动态加载、默认英语回退。 | 支持浏览器偏好列表和显式选择。用户手选优先，禁止下载时由链接覆盖授权语言。 |
| [Cherry Studio](https://github.com/CherryHQ/cherry-studio/tree/63c76c84aef7aed0be4e2b614dc453232521eab7/src/renderer/i18n/locales)与[Jan](https://github.com/janhq/jan/tree/49a84bdeaebdfc0f36c00f252eb638f516a48432/web-app/src/locales) | 前者渲染层 18 份语言 JSON。后者 17 个语言目录，含印地语和印尼语，[按功能命名空间组织，缺失时回退英语](https://github.com/janhq/jan/blob/49a84bdeaebdfc0f36c00f252eb638f516a48432/web-app/src/i18n/setup.ts)。 | 让贡献者按页面交付翻译。检查插值、复数、长文、错误与确认弹窗。界面覆盖率与题库数量分报。 |
| [EvalScope 可视化](https://evalscope.readthedocs.io/en/latest/get_started/visualization.html) | 中英 UI，可从网页发起评测和压测、筛选同题差异、比较两三份报告。[MMMLU](https://evalscope.readthedocs.io/en/latest/benchmarks/mmmlu.html)按 14 个语言子集选择，[MGSM](https://evalscope.readthedocs.io/en/latest/benchmarks/mgsm.html)有 11 种。 | 这是最直接的功能竞争。选语种、子集、同题对照和图形化压测属于基础能力。将研发重点放在用户哪条底线被触发、下次省下什么工作。 |
| [OpenCompass](https://opencompass.readthedocs.io/en/latest/user_guides/datasets.html)和 [lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/docs/task_guide.md) | 配置同时定义加载、提示构造和评估方法。后者已有 [Belebele 任务](https://github.com/EleutherAI/lm-evaluation-harness/tree/main/lm_eval/tasks/belebele)。 | 每次引用版本化配方。生成选项字母与按选项对数概率计分必须分栏。缺接口时保留生成式本地测试，禁止贴官方等价分数。 |
| [Promptfoo](https://www.promptfoo.dev/docs/configuration/huggingface-datasets/)与 [Hugging Face](https://huggingface.co/docs/huggingface_hub/main/package_reference/hf_api) | 前者从 HF 数据查看器按配置和切分分页读取，允许限制条数。HF 提供仓库搜索、标签和[数据卡](https://huggingface.co/docs/hub/en/datasets-cards)。 | 本地目录立即检索，在线目录需主动启用。跨库搜索只发明示查询。展示可下载、可预览、可判分三种不同能力。 |
| [Ollama](https://docs.ollama.com/api/tags)、[LM Studio API](https://lmstudio.ai/docs/developer/rest/list) | Ollama 可读 digest、量化，LM Studio 可读加载实例、上下文等。通用接口未必提供这些字段。[LM Studio 平台覆盖](https://lmstudio.ai/docs/app/system-requirements)含 Windows、Linux、Apple Silicon Mac。 | 复用用户已有后端，不再要求一路安装 Python。优先补本机返回的制品信息。未核实的配置只作组合比较。 |
| [vLLM bench serve](https://docs.vllm.ai/en/latest/cli/bench/serve/) | 分开控制到达速率和最大并发，可用 TTFT、TPOT、端到端时限定义 goodput。 | 单列“按时返回”和“按时答对”。前者用于服务诊断，后者决定用户能否承受并发。 |
| [LLaMA-Factory](https://llamafactory.readthedocs.io/en/latest/getting_started/webui.html) | 图形界面覆盖训练、评估预测、聊天和导出。 | 保留 MLX 轻量验证，优先检查适配器真实挂载、旧错是否消失、其他语言有没有退步。暂不扩充训练器。 |

一个值得吸取的失败案例是 [LM Studio 用户报告的土耳其语授权界面回退](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2550)。这是用户报告，不能据此判断当前版本仍有同样故障。授权、外发、清除数据、失败恢复必须随主流程一起验收。

## 2. 数据集选择和实测

本机通过 Hugging Face 公共 API 解析仓库提交，再从该提交读取 9 个文件。逐个计算 SHA-256、行数、标签域与候选配对键，第二次读取核对相同摘要。只保留[聚合结果与版本定位](./multilingual-audit-2026-12-18.json)。下表 34,384 行用于格式和配对检查，没有跑模型。

| 数据源及参考版本 | 实读内容 | 设计影响 |
|---|---|---|
| [Belebele 原始分片](https://huggingface.co/datasets/facebook/belebele/tree/c8e56b6fb6e58e7000e648ffb8828375ac7c059b/data) | 英、简中、繁中、日、韩、西、标准阿语共 7 份。每份 900 题、488 段不同文本，每份约 0.84–2.85 MB。 | 选择一个语言分片即可。按材料分组，1–4 为字符串标签。阅读材料及选项要用原文。 |
| [MMMLU 原始分片](https://huggingface.co/datasets/openai/MMMLU/tree/325a01dc3e173cac1578df94120499aaca2e2504/test) | 日语 8,019,567 字节，拉美西语 7,638,282 字节，均为 14,042 行。首列无表头名，答案为 A–D。 | 采用支持引号、嵌入换行和 BOM 的 CSV 解析器。以学科和首列题号组成候选键，不能把首列单独当 ID。 |

**实测一，平行题按行号比较会得出错误结论。** 英语对照繁中、韩语，每份的 900 题按行号对应均为 0，取前 100 行的键交集也均为 0。改用 link 与 question_number 的组合键，七份各有 900 个唯一键，与英语共同键均为 900。基准答案编号也全部匹配。一次 20 题快测必须先建立共同材料池，再用固定种子抽样。共享材料的多语译文只算一个来源。

**实测二，键一致仍可能有标注差异。** 日语与拉美西语 MMMLU 按 Subject 与首列题号组合可对齐 14,042 对。其中 professional_law 的 1225 号记录，日语标 A、西语标 B。仅据此无法判定谁错或选项是否被重排。保留各自原标签和单语评测，跨语言严格同题对照先隔离这一对，报告排除数与原因，待复核选项语义后再启用。

### 按任务选库

| 顺序 | 语种、来源与限制 | 准入要求 |
|---|---|---|
| 第一批，阅读 | [Belebele](https://github.com/facebookresearch/belebele)有 122 种语言变体，按上游统计为 115 种语言。评测集 CC BY-SA 4.0，训练数据另有条款。 | 显式选择脚本和变体。先验收上述七份。只开放核对过的评测分片，保留引用与授权说明。 |
| 第一批，知识 | [MMMLU](https://huggingface.co/datasets/openai/MMMLU) 数据卡标 MIT，14 份为阿拉伯、孟加拉、德、西、法、印地、印尼、意、日、韩、葡、斯瓦希里、约鲁巴和中文。 | 先用已解析的日语、西语，再扩其余 12 份。没有英语分片，英语用独立适配的 MMLU。ES-LA 指拉美西语，AR-XY 不指定真实国家。 |
| 第二批，当地语境 | [INCLUDE-2.0 论文](https://aclanthology.org/2026.emnlp-main.1344/)和[数据卡](https://huggingface.co/datasets/epfl-nlp/include-2.0)，91 种语言、86 国、127 个语言与国家组合，含本地原生资料。 | 接入 Parquet 才开放。按行过滤地区，未知单列。先做西语与阿语，选择拉美西语不能自动声称验证墨西哥法规。不同地区题池不做同题差值。 |
| 第二批，数值 | [MGSM 社区封装](https://huggingface.co/datasets/juletxara/mgsm)为英、西、法、德、俄、中、日、泰、斯瓦希里、孟加拉、泰卢固共 11 种。 | 每个版本单独记录封装和原作者。样例与测试隔离。明确整数提取，涵盖当地数字与小数逗号，不能用宽松数值纠正严格 JSON 错误。 |
| 后续，指令与文化 | [M-IFEval](https://github.com/lightblue-tech/M-IFEval)与 [Global-MMLU](https://huggingface.co/datasets/CohereLabs/Global-MMLU) | 前者先验证语种专用依赖，后者与 MMMLU 按原始题源去重。不能为增加覆盖数重复采信。 |
| 暂缓自动获取 | [FLORES+](https://huggingface.co/datasets/openlanguagedata/flores_plus) 有 242 个语言变体，需先同意访问条件。[Multi-IF](https://huggingface.co/datasets/facebook/Multi-IF) 标注 CC BY-NC 2.0。 | 前者走上游授权和独立翻译评分。后者不进入面向商业工作室的默认推荐。未核实授权时仅留来源。 |

许可栏记录上游卡片与仓库标注。下载到个人电脑、改编文本、商业使用、随应用再分发、导出题目全文应分别判断。默认不在安装包内捆绑第三方题文，也不执行数据仓库提供的任意代码。

## 3. 当前工作区的优势和短板

参考点为 12 月 16 日构建 72b56fc4746ad032 和 12 月 18 日本地源码。GitHub HEAD 在核查时为 [bb61c46](https://github.com/ChrisChen667788/Your-First-LLM-Studio/commit/bb61c463ba54dc6cc1ce0d9951d978d0c35acbac)。新源码未随此前安装包发布。以下本机跑分仅为 M1 Max 32 GiB 历史观察。

| 用户环节 | 实际问题或保留价值 | 本轮行动与后续 |
|---|---|---|
| 安装与首次打开 | 有本地预览、Ollama 和兼容服务入口，但签名为 ad hoc。只有作者设备验证。首页已有入口和最近结果，重复做首页收益低。 | 首屏区分 0、1、2+ 配置，保留先看样例和先写任务。下一步在干净克隆验证，建立无 MLX 启动路径。 |
| 语言与任务 | [五个基础界面选项](../lib/i18n.ts)不等于全站支持。此前未向换模规划器传入英语，繁体脚本标签可能回落简中，外语粘贴仍被叫作中文任务。 | 修复语言匹配与偏好保存，改进英文首用、TSV 必过标记、双向文字和判定摘要。盲评、错误、历史详情、设备等仍需完整抽取。 |
| 搜索与安装 | [社区检索](../lib/community/dataset-discovery.ts)用于微调。[标准目录](../features/benchmark/standards-catalog.ts)的 11 项含 4 个仅登记、4 个协议、2 个样例和 1 个原生适配。7 项非登记记录不能当 7 个可直接开跑的完整测试集。 | 复用来源连接，评测另设准入状态、固定评测切分、标签域与本地评分。避免把训练搜索结果直接给评测。 |
| 评分可信度 | 旧示例会把 Answer: unknown 的首字母当 A，也接受 B or C。格式题曾只看关键词。 | 新版 8 道选择题和 3 道格式题改用四种带版本的规则，未版本化的旧快照保留旧判。仅本地样例规则，分句策略不能推广到所有语言。 |
| 运行与性能 | [规划器](../features/benchmark/upgrade-planner.ts)私题最多 1 MiB、256 题，部分单语文件已达 8 MB。完整计划有重复内容，[持久化](../features/benchmark/upgrade-store.ts)仍会读取整个历史库。短题试跑只含一道中文问题。 | 折叠时不挂载 256 行编辑器与执行列表，隐藏页面停止后续进度轮询。下一步按题索引读取和摘要分页，按任务语言与输入长度校准。 |
| 看懂结果 | 12 道自拟中文任务，0.8B 严格通过 0 题，4B 通过 5 题。4B 剩余 7 题首个错误分为 2 个字段名、5 个值，不能都解释为不会推理。 | 将场景结论置于性能卡之前。下一步按判分明细展示格式和事实两类失败。支持点开改变判断的原答，保留匿名阶段。 |
| 负载与 LoRA | 原混合收据 96 次按时返回，短 48/48、长 0/48。适配器前后均为 1/9，9 对原答相同。 | 保留这两个反例，避免以吞吐提升掩盖质量退步，以成功加载冒充训练有收益。 |
| 再次使用 | 旧错可自动选入、留出与已见可分。原报告在第三款模型复测后未改变。 | [公开招募](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)截至核查无评论，已知确认机会 0/5。至少五位不同参与者有真实机会后，再报告主动复用人数和分母。 |

## 4. 下一步取舍

先交付一条可以重复使用的路径。在自己的电脑上选两款模型，用自己读得懂的题，看是哪一道影响了决定，然后把它留下。公开题库解决用户没有起步材料的问题，私题承担最后的选择。用户如果习惯直接问两次聊天客户端，产品必须实际减少选题、比答案和复测的工作量。

衡量成效时，第一周看独立安装到原答的用时和求助点，下一次看是否主动回来、复用了多少旧错、有没有改变选择。可在两种方法间轮换顺序，让同一参与者用两组等难任务分别试手动聊天与本工具。记录完成时间、漏查错误和最终理由，样本小则逐人列出。若新用户只拿产品跑分一次，优先打磨题包复用和解释成本。若工作室愿意携带第二批材料要求复核，再投资协作和授权工作流。

## 5. 本轮验证范围

- 在 Node 22 下执行仓库测试，804 项通过，1 项因无 .dockerignore 按原条件跳过。Python 29 项通过。独立目录生产构建生成 58 页，针对本轮源码及依赖做类型检查，改动的 TypeScript 与测试文件通过 ESLint。
- 生产构建上 16 项浏览器用例通过。包括[无模型与单模型入口](../tests/desktop-local-picker.browser.ts)、[布局和双向文本](../tests/upgrade-planner-layout.browser.ts)、[失败恢复与历史结果](../tests/benchmark-upgrade-recovery.browser.ts)。另以本机 MLX 网关未连接的隔离环境实查七组练习预览、中英文切换和输入保留。
- [练习题测试](../tests/multilingual-task-pack.test.ts)核对数据来源和判分边界，[样例判分测试](../tests/benchmark-strict-starters.test.ts)核对歧义答案和格式。九份上游文件只校验内容与映射。本轮没有新增模型推理成绩、桌面安装包、异机结果或用户复用记录。
