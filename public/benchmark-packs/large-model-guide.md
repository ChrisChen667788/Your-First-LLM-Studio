# 在自己的设备上比较两份模型配置

从 Benchmarks → 比较一次升级 → 恢复评测归档 下载 [六份中文材料](./chinese-device-comparison.json)。题包含两份更正、两份缺失和两份日常收据。同一文件可以送入两个模型；题目要求返回一个只有 amount 字段的 JSON 对象。

## 两个可复用的设置

| 想回答的问题 | 基线 | 候选 | 比较类型 |
|---|---|---|---|
| 同一 MoE 的 Q5 是否值得多占空间 | Qwen3-30B-A3B 的 Q4_K_M GGUF | 同一上游模型、同一修订的 Q5_K_M GGUF | 量化 |
| 相近总参数下，哪种模型适合这台机器 | Qwen3-32B 的 Q4_K_M GGUF | Qwen3-30B-A3B 的 Q4_K_M GGUF | 模型 |

Qwen 公布的 30B-A3B 总参数为 30.5B，每次激活 3.3B；32B 为 32.8B。两者原生上下文均为 32,768。实际可用窗口由本机推理设置决定。[MoE 模型卡](https://huggingface.co/Qwen/Qwen3-30B-A3B) · [32B 模型卡](https://huggingface.co/Qwen/Qwen3-32B)

Unsloth 发布的 GGUF 目录列出了对应文件。30B-A3B 的 Q4_K_M 文件约 18.6 GB，Q5_K_M 约 21.7 GB；32B 的 Q4_K_M 约 19.8 GB。以上为磁盘文件大小，运行时的 KV 缓存与内存分配需要设备实测。[MoE GGUF 文件](https://huggingface.co/unsloth/Qwen3-30B-A3B-GGUF/tree/main) · [32B GGUF 文件](https://huggingface.co/unsloth/Qwen3-32B-GGUF/tree/main)

1. 在运行模型的机器上打开工作台。使用已安装的 GGUF 或其他文本权重，在现用的 LM Studio、Ollama 或 llama.cpp 服务中为两个配置设置可区分的模型 ID。使用按需加载时，先确认服务能串行切换配置。记录上游修订、量化、实际本地权重校验值、运行时版本和上下文设置。
2. 在 Models 的「连接本机推理服务」中登记当前服务的 OpenAI 兼容地址。若接口运行于 1234，地址为 `http://127.0.0.1:1234/v1`。确认「刷新」后能看到两个 ID。若使用两个端口，在两者上分别登记。同一地址、同一别名无法代表两个候选。
3. 在「比较一次升级」选择基线和候选，导入六题 JSON，选「分层确认」、全部材料、一轮、12 次调用，留出比例可设为 100% 作为首次对照。固定请求窗口（例如 4096）和输出上限（例如 128）。六条材料都用于这个首次确认时，请另存新材料供下一轮。校准短题会额外使用两次生成。
4. 两个配置串行完成后，分场景查看原答、严格格式、字段值、缺测项和耗时。如果实际窗口、思考与量化未回传，报告会列出这些缺口。名称里写着 Q4 或 Q5 不能证明实际执行了相应制品。
5. 在「导出本次比较」先预览可分享摘要。需要比较逐题结果时，主动改选「脱敏逐项记录」并填写运行设备类别。数据文件由本人决定是否传给他人。接收方在「恢复评测归档」选取文件。文件包含用例、规则和配置指纹、轮次、哪一侧、有效配置、性能和错误类别。接收方可检查结构和计数，原文规则复判需要另行取得私有包。
6. 如仅自己迁移，在导出类型中选择「私有复跑包」并确认包含原文。进入设置了空 LOCAL_AGENT_DATA_DIR 的工作台，打开「恢复评测归档」并导入文件，可离线重新检查规则、对照原判、读取决定行和下载原题包。加载导入页无需注册模型；再次启动新推理需要可用的本机配置。

## 可选端点测量

Local LLM Lab 使用普通的 `GET /v1/models` 与流式 `POST /v1/chat/completions`。目录可附加 `base_repository`、`artifact_revision`、`quantization`。生成流可回传实测的 `artifact_revision`、`quantization`、`effective_context_window`、`effective_thinking_mode`；`measurement` 可提供 `total_parameters`、`active_parameters`、`submitted_input_tokens` 和 `input_truncated`。普通兼容服务通常仅返回模型 ID、用量和停止原因，其他字段保留未知。同一回答里出现冲突的实际身份会使该次调用失败。

逐项文件的 SHA-256 检查内容完整性；没有签名或硬件证明。持有同一原材料或制品的人可以对照指纹。外部回传的设备类别由提交人声明。本机已验证小模型完整链路，20–39B 的真实加载、内存、速度和质量需要在持有对应设备的机器上测量。
