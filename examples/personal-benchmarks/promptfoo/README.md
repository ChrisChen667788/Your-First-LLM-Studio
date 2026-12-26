# 用同一份采购任务核对 Promptfoo 与 Local LLM Lab

此例使用自拟的 79 元采购记录，只接受整段为 JSON 对象、唯一字段 amount 为数字 79 的回答。先运行 replay.yaml，可在两条本机归档原答、一条正例、两个反例上核对断言，无需启动模型。五条中应有一条通过；CLI 会以用例未全部通过结束。

```sh
promptfoo eval -c examples/personal-benchmarks/promptfoo/replay.yaml --no-cache -j 1
```

启动本机 Ollama，确认 qwen3:0.6b 可用后，用同一条中文任务真实调用一次该模型。配置连接 127.0.0.1 的兼容端口，比较可见回答，限制输出 768 tokens。

```sh
promptfoo eval -c examples/personal-benchmarks/promptfoo/promptfooconfig.yaml --no-cache -j 1
```

在 Local LLM Lab 将该 Ollama 端点加入 Models，打开 Benchmarks → 比较一次升级。任务包可导入同一问题和 JSON 字段规则。在报告中展开采购题，检查原答、失败字段和来源，收为旧错例后即可随新候选自动复测。Promptfoo 用例的运行与断言语法见[官方文档](https://www.promptfoo.dev/docs/configuration/test-cases/)。
