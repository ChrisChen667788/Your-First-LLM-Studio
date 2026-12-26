import type { AgentTarget, AgentToolSpec } from "@/lib/agent/types";

export const agentTargets: AgentTarget[] = [
  {
    id: "local-qwen35-0.8b-4bit",
    label: "Local Qwen3.5 0.8B 4-bit",
    providerLabel: "Local MLX Gateway",
    transport: "openai-compatible",
    execution: "local",
    description:
      "Local MLX preset for short questions and summaries. Check that the gateway lists the model before testing.",
    modelEnv: "LOCAL_QWEN35_0_8B_4BIT_MODEL",
    modelDefault: "local-qwen35-0.8b-4bit",
    baseUrlEnv: "LOCAL_AGENT_BASE_URL",
    baseUrlDefault: "http://127.0.0.1:4000/v1",
    supportsTools: true,
    recommendedContext: "4K-8K",
    recommendedContextWindow: 8192,
    memoryProfile: "Start with a 4K context and check memory use on your device.",
    parameterScale: "0.8B",
    quantizationLabel: "4-bit",
    sourceKind: "configured",
    sourceLabel: "Configured gateway target",
    sourceRepoId: "mlx-community/Qwen3.5-0.8B-4bit",
    notes: [
      "Use a short task from your own work as a baseline.",
      "Save missed details as test cases and rerun them when you try another model."
    ],
    launchHints: [
      "python3.12 -m venv .venv",
      ".venv/bin/python -m pip install mlx mlx-lm",
      ".venv/bin/python scripts/local_model_gateway_supervisor.py"
    ]
  },
  {
    id: "local-qwen35-4b-4bit",
    label: "Local Qwen3.5 4B 4-bit",
    providerLabel: "Local MLX Gateway",
    transport: "openai-compatible",
    execution: "local",
    description:
      "Local MLX preset for code review and document questions. Compare it with your current model on the same tasks.",
    modelEnv: "LOCAL_QWEN35_4B_4BIT_MODEL",
    modelDefault: "local-qwen35-4b-4bit",
    baseUrlEnv: "LOCAL_AGENT_BASE_URL",
    baseUrlDefault: "http://127.0.0.1:4000/v1",
    supportsTools: true,
    recommendedContext: "8K-16K",
    recommendedContextWindow: 16384,
    memoryProfile: "Start at 8K. If memory pressure rises, shorten the context or unload unused models.",
    parameterScale: "4B",
    quantizationLabel: "4-bit",
    sourceKind: "configured",
    sourceLabel: "Configured gateway target",
    sourceRepoId: "mlx-community/Qwen3.5-4B-4bit",
    notes: [
      "Use the same private test cases and context length for both models.",
      "Check which model answered each request before comparing quality or latency."
    ],
    launchHints: [
      "python3.12 -m venv .venv",
      ".venv/bin/python -m pip install mlx mlx-lm",
      ".venv/bin/python scripts/local_model_gateway_supervisor.py"
    ]
  },
  {
    id: "openai-codex",
    label: "OpenAI Codex",
    providerLabel: "OpenAI",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Remote coding preset. Check that your endpoint supports Chat Completions for the selected model.",
    modelEnv: "OPENAI_CODEX_MODEL",
    modelDefault: "gpt-5.3-codex",
    thinkingModelEnv: "OPENAI_CODEX_THINKING_MODEL",
    thinkingModelDefault: "gpt-5.3-codex",
    baseUrlEnv: "OPENAI_BASE_URL",
    baseUrlDefault: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Set OPENAI_CODEX_MODEL to a model your account can access.",
      "Tool results can include workspace content. Use a non-sensitive example to test tool calls."
    ]
  },
  {
    id: "openai-gpt54",
    label: "OpenAI GPT-5.5",
    providerLabel: "OpenAI",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Remote GPT preset for general tasks. Check the configured model ID before comparing answers.",
    modelEnv: "OPENAI_GPT54_MODEL",
    modelDefault: "gpt-5.5",
    thinkingModelEnv: "OPENAI_GPT54_THINKING_MODEL",
    thinkingModelDefault: "gpt-5.5",
    baseUrlEnv: "OPENAI_BASE_URL",
    baseUrlDefault: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Set OPENAI_GPT54_MODEL and OPENAI_GPT54_THINKING_MODEL separately in .env.local.",
      "Use a redacted example when comparing a remote answer with a local one."
    ]
  },
  {
    id: "anthropic-claude",
    label: "Claude API",
    providerLabel: "Claude-compatible endpoint",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Replace the placeholder URL. Claude chat uses Messages at the official API and Chat Completions at compatible gateways.",
    modelEnv: "ANTHROPIC_MODEL",
    modelDefault: "claude-opus-4-7",
    thinkingModelEnv: "ANTHROPIC_THINKING_MODEL",
    thinkingModelDefault: "claude-opus-4-6-thinking",
    baseUrlEnv: "ANTHROPIC_BASE_URL",
    baseUrlDefault: "https://your-compatible-claude-endpoint.example/v1",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Set ANTHROPIC_BASE_URL to https://api.anthropic.com for native Messages or to an OpenAI-compatible gateway.",
      "Choose model IDs available to your account for each mode.",
      "The connection test and remote benchmarks require Chat Completions."
    ]
  },
  {
    id: "deepseek-api",
    label: "DeepSeek API",
    providerLabel: "DeepSeek",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "DeepSeek chat uses Chat Completions. Hosted search uses a separate Responses request.",
    modelEnv: "DEEPSEEK_MODEL",
    modelDefault: "deepseek-v4-pro",
    thinkingModelEnv: "DEEPSEEK_THINKING_MODEL",
    thinkingModelDefault: "deepseek-v4-pro",
    baseUrlEnv: "DEEPSEEK_BASE_URL",
    baseUrlDefault: "https://api.deepseek.com/v1",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Thinking mode uses the model set in DEEPSEEK_MODEL.",
      "A different fallback model must be explicitly configured and listed by the account.",
      "Turn off workspace tools and local retrieval before using hosted search."
    ]
  },
  {
    id: "minimax-m3",
    label: "MiniMax M3",
    providerLabel: "MiniMax",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "MiniMax text chat with optional adaptive thinking. Benchmarks currently accept text only.",
    modelEnv: "MINIMAX_MODEL",
    modelDefault: "MiniMax-M3",
    thinkingModelEnv: "MINIMAX_THINKING_MODEL",
    thinkingModelDefault: "MiniMax-M3",
    baseUrlEnv: "MINIMAX_BASE_URL",
    baseUrlDefault: "https://api.minimaxi.com/v1",
    apiKeyEnv: "MINIMAX_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Check model availability and context limits for your account.",
      "Test tool calls separately from plain text replies."
    ]
  },
  {
    id: "kimi-api",
    label: "Kimi API",
    providerLabel: "Moonshot",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Studio blocks both default Kimi models in chat. Configure supported model IDs for your account first.",
    modelEnv: "KIMI_MODEL",
    modelDefault: "kimi-k2.5",
    thinkingModelEnv: "KIMI_THINKING_MODEL",
    thinkingModelDefault: "kimi-k2-thinking",
    baseUrlEnv: "KIMI_BASE_URL",
    baseUrlDefault: "https://api.moonshot.cn/v1",
    apiKeyEnv: "KIMI_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Set KIMI_MODEL and KIMI_THINKING_MODEL in .env.local.",
      "Some models require an exact match in the current account catalog. Studio keeps your selection when checking access."
    ]
  },
  {
    id: "glm-api",
    label: "GLM API",
    providerLabel: "Zhipu",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Remote GLM chat. Match the endpoint and model ID to your subscription.",
    modelEnv: "GLM_MODEL",
    modelDefault: "glm-5",
    thinkingModelEnv: "GLM_THINKING_MODEL",
    thinkingModelDefault: "glm-5",
    baseUrlEnv: "GLM_BASE_URL",
    baseUrlDefault: "https://open.bigmodel.cn/api/paas/v4",
    apiKeyEnv: "GLM_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Verify GLM_BASE_URL and GLM_MODEL together before testing.",
      "The connection test sends a short chat request that may incur charges."
    ]
  },
  {
    id: "qwen-api",
    label: "Qwen API",
    providerLabel: "DashScope",
    transport: "openai-compatible",
    execution: "remote",
    description:
      "Remote Qwen chat through DashScope. Use a redacted sample for comparisons with local models.",
    modelEnv: "DASHSCOPE_MODEL",
    modelDefault: "qwen3-max",
    thinkingModelEnv: "DASHSCOPE_THINKING_MODEL",
    thinkingModelDefault: "qwen3-max-preview",
    baseUrlEnv: "DASHSCOPE_BASE_URL",
    baseUrlDefault: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    supportsTools: true,
    recommendedContext: "Server-side",
    memoryProfile: "The API provider runs the model.",
    notes: [
      "Check DASHSCOPE_MODEL and DASHSCOPE_THINKING_MODEL separately.",
      "When retrieval is enabled, matching local document excerpts may be sent to the endpoint."
    ]
  }
];

export const agentToolSpecs: AgentToolSpec[] = [
  {
    name: "list_files",
    description: "List files inside the current workspace. Use this before reading or planning edits.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Relative directory path inside the workspace. Defaults to the workspace root."
        },
        limit: {
          type: "integer",
          description: "Maximum number of files to return. Keep it small when exploring.",
          minimum: 1,
          maximum: 200
        }
      }
    }
  },
  {
    name: "read_file",
    description: "Read a UTF-8 text file from the current workspace with optional line slicing.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Relative file path inside the workspace."
        },
        startLine: {
          type: "integer",
          description: "1-based start line.",
          minimum: 1
        },
        endLine: {
          type: "integer",
          description: "1-based end line. The tool clamps large ranges.",
          minimum: 1,
          maximum: 400
        }
      },
      required: ["path"]
    }
  },
  {
    name: "execute_command",
    description:
      "Run an allowlisted non-interactive shell command inside the workspace. Commands are classified as read, build, formatter, patcher, package-manager, misc-write, or privileged. Workspace-changing classes require an explicit confirmation step.",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "Shell command to run with zsh -lc."
        },
        cwd: {
          type: "string",
          description: "Optional relative working directory inside the workspace."
        },
        timeoutMs: {
          type: "integer",
          description: "Optional timeout in milliseconds. Defaults to 20000 and caps at 120000.",
          minimum: 1000,
          maximum: 120000
        }
      },
      required: ["command"]
    }
  },
  {
    name: "write_file",
    description:
      "Write or append UTF-8 text to a workspace file. The tool returns a diff preview and post-write verification.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Relative file path inside the workspace."
        },
        content: {
          type: "string",
          description: "Full text content to write."
        },
        mode: {
          type: "string",
          description: "overwrite, append, or error_if_exists.",
          enum: ["overwrite", "append", "error_if_exists"]
        },
        createDirectories: {
          type: "boolean",
          description: "Create missing parent directories when true."
        }
      },
      required: ["path", "content"]
    }
  },
  {
    name: "apply_patch",
    description:
      "Apply a unified diff patch inside the workspace. The tool returns a patch preview and per-file verification details.",
    inputSchema: {
      type: "object",
      properties: {
        patch: {
          type: "string",
          description: "Unified diff patch text."
        },
        stripCount: {
          type: "integer",
          description: "Path strip count passed to patch -pN. Defaults to 1.",
          minimum: 0,
          maximum: 3
        },
        dryRun: {
          type: "boolean",
          description: "Run patch in dry-run mode without modifying files."
        },
        attemptAutoRepair: {
          type: "boolean",
          description:
            "Allow the tool to generate and try a second repair patch if the first patch is rejected."
        }
      },
      required: ["patch"]
    }
  }
];

export function getAgentTarget(targetId: string) {
  return agentTargets.find((target) => target.id === targetId);
}
