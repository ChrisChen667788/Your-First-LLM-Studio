# 模型与 API 接入指南 / Model and API support

[中文使用说明](../README.zh-CN.md) · [Quick start](../README.md#quick-start) · [实机图集 / Local results](./local-evaluation-2026-12-26.md)

**先看模型在哪里运行。** 网关加载权重、本机服务提供接口、远端账号授权是三种不同的接入方式。下表按当前源码入口划分。预设数固定，实际可选模型随安装、服务和账号变化。

**Start with where inference runs.** Studio can load compatible weights through MLX, evaluate a local server you run or use configured provider accounts. The preset count is fixed in source. The number of models you can actually use varies by installation, service and account.

## 选入口 / Choose a workflow

| 接入方式 / Source | 换模评测 / Upgrade | 并排对比 / Compare | 常规评测 / Benchmark | Agent 对话 / Chat | 本地训练 / Train |
| --- | --- | --- | --- | --- | --- |
| MLX 网关可见的基座 / MLX base | ✓ | ✓ | ✓ | ✓ | 兼容基座 / Eligible bases |
| 已挂载的 MLX LoRA / Mounted adapter | ✓ | ✓ | ✓ | ✓ | 回到基座 / Use the base |
| 本机服务 / Ollama, LM Studio, compatible | 文本 / Text | 文本 / Text | 显式选中 / Explicit selection | — | — |
| 配置好的远端预设 / Remote presets | — | 按协议 / By protocol | Chat Completions¹ | 按协议 / By protocol | — |

✓ 表示有对应代码路径。运行前还需核对模型、资源、推理参数和权限。并排对比只要有一侧选了自管服务，系统就会自动关闭整组的工具。换模评测只允许本地目标。常规评测可以单独选择远端，涉及费用和数据发送。

✓ means the workflow has an implementation. Check readiness before using it. Studio disables tools for the whole comparison if any lane uses a user-managed service. Upgrade evaluations accept local targets only. General benchmarks can send data to a remote account and incur charges.

¹ 远端常规评测和快速连接检查走 Chat Completions，不能据此验证 Claude 原生 Messages。聊天中的生命周期与能力检查并未全部复用于常规评测。首次检查请使用无敏感信息的短题。热身、重试和连接测试也可能产生费用。

¹ Remote benchmark and connection-check paths use Chat Completions. An Anthropic Messages chat can work while these paths fail. Benchmark dispatch does not share every lifecycle check used by chat. Use a short, non-sensitive prompt and budget for probes, warm-ups and retries.

## 本机服务 / Use an existing server

在 [换模评测](http://127.0.0.1:3011/benchmarks/upgrade) 连接已有服务，选择对应类型并刷新。先在原应用中准备模型。下列地址是示例，可按实际端口调整。

Start your server and make the models available there. Connect from [Evaluate an upgrade](http://127.0.0.1:3011/benchmarks/upgrade) and refresh. Adjust the example ports to match your installation.

| 模式 / Mode | 示例 / Example | 发现条件 / Catalog checks |
| --- | --- | --- |
| Ollama | `http://127.0.0.1:11434/v1` | `GET /v1/models` 与 / and [`GET /api/tags`](https://docs.ollama.com/api/tags) |
| LM Studio | `http://127.0.0.1:1234/v1` | [`GET /v1/models`](https://lmstudio.ai/docs/developer/openai-compat) 与 / and [`GET /api/v1/models`](https://lmstudio.ai/docs/developer/rest/list) |
| OpenAI-compatible | `http://127.0.0.1:8080/v1` | `GET /v1/models` 返回 `data[].id` / returns model IDs |

- 三种模式都请求 `POST /v1/chat/completions`，发送文本消息、`max_tokens`、`stream: true` 和用量选项。原生目录模式会核对模型 ID 和可取得的变体信息，排除可识别的云端或嵌入项。若加载的变体已变，请刷新并重选。通用模式可见的元数据可能更少。
- 只接受 HTTP(S) 回环地址，路径为空或 `/v1`，不接受内嵌凭据、查询参数或片段。此连接器不发送服务密钥。需要鉴权、只支持 Responses、只提供嵌入或缺少模型列表的服务无法原样接入。请保留服务访问控制。
- llama.cpp、LocalAI、vLLM、SGLang 满足该接口时可尝试通用模式。运行时诊断里的适配器用于探测，不能证明任意模型可跑、可训练或可由 Studio 管理。其他机器的局域网地址不能直接填入这个本机入口。回环服务本身仍可能转发请求，处理私题前先核对其配置。

All modes request streaming text from `POST /v1/chat/completions` with `max_tokens` and usage options. Native discovery cross-checks available metadata and filters identifiable hosted or embedding entries. Refresh after changing a loaded variant. Generic mode may provide less metadata.

The connector accepts HTTP(S) loopback only, with an optional `/v1` path and no embedded credentials, query or fragment. It sends no service key. A server requiring authentication, exposing only Responses or lacking a model list cannot be used directly here. Keep access controls in place. A local proxy may still forward your prompts.

Try llama.cpp, LocalAI, vLLM or SGLang in compatible mode when the server meets these requirements. A runtime probe alone cannot establish inference quality, training support or lifecycle control.

## MLX 权重 / Load weights on Apple Silicon

| 内置 ID / Preset | 默认仓库 / Default repository | 网关配置 / Gateway override |
| --- | --- | --- |
| `local-qwen35-0.8b-4bit` | `mlx-community/Qwen3.5-0.8B-4bit` | `LOCAL_QWEN35_0_8B_4BIT_REPO` |
| `local-qwen35-4b-4bit` | `mlx-community/Qwen3.5-4B-4bit` | `LOCAL_QWEN35_4B_4BIT_REPO` |

两条预设可以在权重下载前出现，首次加载可能访问模型仓库。Both presets may appear before installation. First use can trigger a download.

1. 网关扫描 Hugging Face 缓存、LM Studio 模型目录和 `LOCAL_AGENT_MODEL_SCAN_DIRS`。在 Mac 上用冒号分隔多个父目录。额外目录向下检查一至两层。网关还会登记已挂载的适配器。模型页可从 Hugging Face 或 ModelScope 下载快照，后者需额外安装 Python 包 `modelscope`。GitHub 安装只尝试浅克隆，需自行核对实际权重。
2. 自动扫描检查 `config.json`、`tokenizer.json`、safetensors 权重或分片索引，并结合模板、生成配置或命名筛选。比如兼容的 Gemma 可以出现在列表里。是否能运行取决于 [MLX LM](https://github.com/ml-explore/mlx-lm) 版本、架构、量化、模板和内存。GGUF 请通过能加载它的本机服务评测。
3. 在「微调」选择兼容的项目基座。训练由 `mlx_lm.lora` 执行。内置三态复测需要 Studio 已完成的训练作业、原始检查点、基座与训练资料。建议用相同留出材料比较基座、挂载及卸载后结果。服务里能聊天的模型不会自动成为训练基座。

The gateway scans Hugging Face caches, LM Studio model directories and one or two levels below each extra parent in `LOCAL_AGENT_MODEL_SCAN_DIRS` (colon-separated on macOS). It also registers mounted adapters. An MLX candidate needs configuration, tokenizer, weights or an index, and a matching generation hint. A compatible Gemma installation is one example. Model discovery and download alone do not establish loadability. Serve GGUF through a runtime that supports it. ModelScope snapshots require the Python package `modelscope`. Check weights after a GitHub shallow clone. Local LoRA uses `mlx_lm.lora` on eligible project bases. The three-state retest requires a completed Studio job, its original checkpoint, base and training material.

```bash
# Optional extra parent, set in the shell that starts the gateway
export LOCAL_AGENT_MODEL_SCAN_DIRS="/Volumes/External/Models"
python scripts/local_model_gateway_supervisor.py
```

## 远端配置 / Provider presets

这些是项目内的固定 ID。使用服务端环境变量或本机 `.env.local` 配置，重启后检查实际模型名。表中列出两种模式的配置字段。DeepSeek 聊天在两种模式下都读取 `DEEPSEEK_MODEL`，通过请求中的 `thinking` 切换思考。表中只列字段名，示例文件里的模型值可能与源码回退值不同。

These are Studio IDs. Set the variables on the server or in `.env.local`, restart and check the resolved model. For DeepSeek chat, both modes use `DEEPSEEK_MODEL` with a request-level `thinking` switch. The example file and source fallbacks can differ.

| 预设 / Target ID | 地址 / Base URL | 密钥 / Key | 标准 / Model | 思考 / Thinking |
| --- | --- | --- | --- | --- |
| OpenAI Codex · `openai-codex` | `OPENAI_BASE_URL` | `OPENAI_API_KEY` | `OPENAI_CODEX_MODEL` | `OPENAI_CODEX_THINKING_MODEL` |
| OpenAI GPT · `openai-gpt54` | `OPENAI_BASE_URL` | `OPENAI_API_KEY` | `OPENAI_GPT54_MODEL` | `OPENAI_GPT54_THINKING_MODEL` |
| Claude · `anthropic-claude` | `ANTHROPIC_BASE_URL` | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODEL` | `ANTHROPIC_THINKING_MODEL` |
| DeepSeek · `deepseek-api` | `DEEPSEEK_BASE_URL` | `DEEPSEEK_API_KEY` | `DEEPSEEK_MODEL` | `DEEPSEEK_THINKING_MODEL` |
| MiniMax · `minimax-m3` | `MINIMAX_BASE_URL` | `MINIMAX_API_KEY` | `MINIMAX_MODEL` | `MINIMAX_THINKING_MODEL` |
| Kimi · `kimi-api` | `KIMI_BASE_URL` | `KIMI_API_KEY` | `KIMI_MODEL` | `KIMI_THINKING_MODEL` |
| GLM · `glm-api` | `GLM_BASE_URL` | `GLM_API_KEY` | `GLM_MODEL` | `GLM_THINKING_MODEL` |
| Qwen · `qwen-api` | `DASHSCOPE_BASE_URL` | `DASHSCOPE_API_KEY` | `DASHSCOPE_MODEL` | `DASHSCOPE_THINKING_MODEL` |

- `openai-gpt54` 是保留的配置名。请看实际请求与响应的模型名。两条 OpenAI 预设共享地址和密钥。变更地址前要确认密钥发送给谁。
- Claude 默认地址是占位符。聊天与并排对比识别官方 Anthropic 地址并使用 Messages，兼容网关走 Chat Completions。Kimi 的两个旧默认型号在本项目聊天策略中已停用，请显式指定账号可用且符合项目策略的型号。
- 自定义地址只会改变对应预设的路由。账号目录里出现新型号不会注册新的服务商，也不会自动开放工具、视觉、托管搜索或推理模式。连接远端、评估私题或启用检索前先确认允许发送的内容，命中的知识片段也可能随请求发出。

`openai-gpt54` is a stable configuration key. Check the actual model sent and returned. Both OpenAI presets share credentials and an endpoint. Check the destination before changing it. Claude ships with a placeholder address. Chat and Compare recognize the official Anthropic host for Messages. Compatible gateways use Chat Completions. Both legacy Kimi defaults are blocked by Studio's chat policy. Set explicit permitted models.

Changing a preset's endpoint does not register a new provider. Account catalogs do not grant tool, vision, search or thinking support. Remote prompts can include retrieved text. Confirm what may leave the device first.

## 接口方向与验证 / API direction and verification

| 端口 / Default | 用途 / Role |
| --- | --- |
| `3011` | Studio 向客户端提供 `GET /v1/models` 和 `POST /v1/chat/completions`，列出项目目标。用目标 ID 发请求。自管评测服务不会自动转发到这里。 / Studio exposes project targets to clients. Use the target ID. User-managed evaluation endpoints are excluded. |
| `4000` | Python MLX 网关，提供 `/health` 和模型目录。 / MLX gateway health and catalog. |
| `11434`、`1234` | Studio 主动连接的本机服务示例。 / Examples of services Studio calls. |

```bash
# Run each applicable check from the repository with Node 22.13+ (22.x).
npm run doctor:local
npm run doctor:local -- --endpoint http://127.0.0.1:11434/v1
npm run doctor:local -- --mlx
# After launching Studio, inspect IDs locally. Do not share raw target lists.
curl -fsS http://127.0.0.1:3011/v1/models
```

**如何判断已跑通**　启动工作台之前运行自检。`--endpoint` 或 `--mlx` 检查的是单个目录中不同 ID 的数量。只有一个时可以再从另一服务选择对照项。先用一条无敏感内容的题检查是否有完整可见回答，再核对返回模型、截断原因、等待和字段值。最后换成独立的真实任务。自检成功不能证明这些步骤已经通过。

**What counts as working**　Run the doctor before starting Studio. It counts distinct IDs in one selected catalog. You can choose a second configuration from another service. Run a harmless task, check visible output, served model, finish reason, wait time and required fields. Then test fresh work. A successful discovery check covers none of those quality checks.

**大模型与 MoE**　20B–35B 或不同量化可通过满足条件的后端尝试。权重驻留、上下文缓存和并发都占内存，不能只按每次激活的参数量估算。缺少实际量化、版本或窗口时保留未知，避免单变量归因。先试短题、单请求，再用长题观察内存压力和按时答对数。网页设备检查默认不允许直接开测。启动前在环境中设置 `FIRST_LLM_DEVICE_CHECK=1`，使用本机 `127.0.0.1` 同源页面并确认内存压力正常。[网页试跑](./trial-profile.md)从本机 Ollama 目录中选模型，预热后串行测 4 次。其他后端或逐档测试请看 [CLI 参数](../scripts/local-device-check.mjs)。

**Larger models and MoE**　Try a compatible server with short, single requests first. Consider resident weights, KV cache and concurrency alongside active parameters. Missing revision, quantization or context metadata limits attribution. The opt-in device check requires `FIRST_LLM_DEVICE_CHECK=1`, a same-origin page on `127.0.0.1` and normal memory pressure. [Choose a local Ollama model](./trial-profile.md) for one warmup and four serial requests. Use the CLI for other backends and controlled load steps. Independent hardware validation is still open.

### 本机实测 / Local checks

2026-12-26 · Apple M1 Max · 32 GiB · 两道短题。复测时请保留题面与输出上限。下表用于排查接入问题，不能用来给模型排名。

Two short prompts on one Mac. Keep the original prompts and budget for a comparable check. The results below describe individual calls, not a model ranking.

1. 只回答一个数字。3 加 4 等于几？
2. 组内通知：周会从周三改到周四，地点不变。请只输出调整后的星期几。

**从同一个目录读到权重，走的是不同推理路径 / Same files, different runtimes**

| 路径 / Path | 模型 / Model | 算术 / Sum | 改期 / New day |
| --- | --- | --- | --- |
| MLX 网关 / gateway | Qwen3.5 0.8B 4-bit | `7` | `三` |
| MLX 网关 / gateway | Qwen3.5 4B 4-bit | `7` | `周四` |
| MLX 网关 / gateway | Gemma 4 E4B IT QAT 4-bit | `7` | `周四` |
| LM Studio 原生目录 / native catalog | 同一份 / same Gemma | `7` | `周四` |
| 通用模式连接同一 LM Studio / generic catalog | 同一份 / same Gemma | `7` | `周四` |

- **MLX**　`mlx-lm 0.31.3` 离线运行，网关从缓存发现两份 Qwen，从 LM Studio 目录发现 Gemma。对每份权重用 `chat_completions` 各跑两题，输出上限 192 tokens。0.8B 返回了可见答案，但把会议日期答错了。
- **LM Studio**　应用 `0.4.9+1`，复测时 MLX 引擎 `1.16.1`。在本机加载 `gemma-4-e4b-it-qat`，上下文 4096，`--parallel 1`。分别用原生和通用目录发现，再经[并排对比](../features/compare/user-managed-lane.ts)与[常规评测](../features/benchmark/local-sample-runner.ts)各跑两题，8 次都返回了表中答案。对比按 balanced 配置选择预算，评测明确给 192 tokens。两条路径用的是同一服务。这里验证到请求和原答，尚未验证跨设备完整换模流程。
- **为什么优先选原生目录**　该服务有一个文本模型、一个嵌入模型。原生目录筛后只剩一个候选，通用目录显示两个 ID。嵌入模型没有参与答题。一次重新加载 Gemma 时，LM Studio 报 `Missing 54 parameters`。改用单并发后成功，期间运行时也有变化，无法把恢复归因给单个选项。
- **llama.cpp**　另用 `llama-server` build 8680 加载 Ollama 的 Qwen3.5 0.8B GGUF，启动时遇到 `GGML_ASSERT(K >= 1)`。服务未就绪，未进入 Studio 请求阶段。先在运行时验证权重可正常推理，再接入兼容模式。

The offline MLX gateway ran each model with a 192-token cap. The 0.8B model produced text but missed the new date. LM Studio served the same Gemma files via HTTP at context 4096 and parallelism 1. We tested native and generic discovery against that **one** server. Both Compare (balanced) and Benchmark (192 tokens) returned the expected answers for both prompts, eight requests in total. Native discovery filtered the embedding entry. Generic discovery listed both IDs.

One LM Studio reload failed with `Missing 54 parameters`. A serial run succeeded after a runtime change, so the cause remains open. Separately, llama.cpp build 8680 stopped while loading the Ollama Qwen3.5 0.8B GGUF, before any Studio request. Independent machines, full upgrade workflows and larger MoE models need separate verification.

**模型可见，为什么没有答案？ / Listed model, empty answer**

Ollama 0.31.1 列出了 `qwen3.5:0.8b`。项目的流式调用没有得到可见答案，于是直接对同一服务做了以下对照。

After Studio received no visible answer from Ollama, we sent the same short question directly to that server, with a 192-token output limit.

第 1 题 / Prompt 1

| 直接调用 / Direct probe | 次数 / Runs | 可见结果 / Visible answer |
| --- | ---: | --- |
| `/v1/chat/completions` · 流式，沿用项目字段 / streaming with Studio request fields | 2 | 两次均为空 / both empty · `length` · 192 tokens |
| 同上，另加 / same plus `reasoning_effort: "none"` | 2 | 均为 / both `7` · `stop` · 2 tokens |
| `/api/chat` · 非流式 / non-streaming · `think: false` | 1 | `7` · `stop` |

HTTP 200 也可能只产生思考内容。遇到空答先核对停止原因、输出上限和服务的思考设置。后两项是独立诊断，当前连接器不发送这两个开关。请按[服务版本](https://docs.ollama.com/api/openai-compatibility)和具体模型复核，勿将这个单题结果用作速度或质量排名。

An HTTP 200 can still leave the visible answer empty. Check the finish reason, output budget and server reasoning settings. The user-managed evaluation connector sends neither diagnostic switch. This one question measures neither model quality nor capacity.

### 核对实现 / Implementation references

- [内置目录 / Presets](../lib/agent/catalog.ts) · [动态目录 / MLX discovery](../scripts/local_model_gateway.py) · [网关登记 / Registry](../lib/agent/server-targets.ts) · [训练基座 / Training targets](../lib/finetune/target-service.ts)
- [回环校验 / Endpoints](../features/runtime/user-managed-endpoints.ts) · [服务目录 / Catalogs](../features/runtime/user-managed-catalog.ts) · [流式文本 / Inference](../features/runtime/user-managed-chat.ts) · [换模筛选 / Upgrade](../features/benchmark/upgrade-store.ts) · [后端探测 / Runtime probes](../features/runtime/runtime-fabric-adapters.ts)
- [聊天协议 / Chat](../lib/agent/providers.ts) · [派发策略 / Policy](../lib/agent/provider-request-policy.ts) · [模型状态 / Lifecycle](../lib/agent/provider-model-lifecycle.ts) · [远端评测 / Benchmark](../features/benchmark/remote-sample-runner.ts) · [对外 API / Client API](../features/providers/openai-compatible-application.ts)
