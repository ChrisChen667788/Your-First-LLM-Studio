# 从本地对话挑选问题

进入「新建评测 → 任务与预算 → 从本地对话挑选问题」。可先试用五道虚构问题。批选会留下两个没有重复或风险提示的独立问题。另有一条追问、一条重复题和一条含虚构邮箱的问题，适合练习遮盖、改写与撤销。打开真实文件前，请自行确认能在本机使用这些记录。

仅在浏览器当前页面处理。原始文件和历史模型回答不会交给任务集。用户核对隐私与上下文后，所选提问的当前文本才进入既有题单草稿。确认题单、选择模型、保存方案和授权发送仍是后续独立步骤。来源组按文件中的对话划分，不能证明来自不同会话的题彼此独立。

以下文件位于 `features/benchmark/`。参见[行为测试](../tests/conversation-view.test.ts)和[界面验收](../tests/conversation-view.browser.ts)。浏览器脚本使用虚构样例和拦截的模型目录。

| 开发标识 | 行为 | 文件 | 验收 |
| --- | --- | --- | --- |
| v5.10.0-dev.1 | 本机示例 | ConversationImport.tsx | 从五道问题开始，无需连接模型 |
| v5.10.0-dev.2 | 本地文件 | ConversationImport.tsx | 选择 JSON、JSONL 或 NDJSON，遵循解析器 4 MiB 上限 |
| v5.10.0-dev.3 | 替换确认 | ConversationImport.tsx | 已有对话时先确认，取消保留现有编辑与选择 |
| v5.10.0-dev.4 | 取消读取 | ConversationImport.tsx | 使读取序号失效，过期文件即使完成也不会回填 |
| v5.10.0-dev.5 | 失败保留 | ConversationImport.tsx | 错误提示不插入源文本，原问题与勾选仍有效 |
| v5.11.0-dev.1 | 来源与题次 | ConversationQuestions.tsx | 仅用来源号和提问序号定位，支持按来源筛选 |
| v5.11.0-dev.2 | 识别追问 | conversation-view.ts | 可能依赖前文的提问单列，不把上文回答拼入问题 |
| v5.11.0-dev.3 | 隐私提示 | conversation-view.ts | 可只看风险项，改写后重新检查。检测可能漏报 |
| v5.11.0-dev.4 | 排除重复 | conversation-view.ts | 重复题指向首次出现位置，可隐藏后续副本，原记录仍可查看 |
| v5.11.0-dev.5 | 分页 | ConversationQuestions.tsx | 每页五题，筛选后回首页，已选题跨页保留 |
| v5.12.0-dev.1 | 默认隐藏原文 | ConversationQuestions.tsx | 初始列表与控件属性不含问题原文 |
| v5.12.0-dev.2 | 单题展开 | ConversationQuestions.tsx | 同时仅一题可见，切换筛选或翻页即隐藏 |
| v5.12.0-dev.3 | 本地改写与撤销 | ConversationQuestions.tsx | 编辑重置交接确认，支持恢复该题原文，原文件保持不变 |
| v5.12.0-dev.4 | 后台自动遮盖 | ConversationQuestions.tsx | 切换标签页或窗口失焦即关闭当前原文，已做的编辑保留 |
| v5.12.0-dev.5 | 清除本轮导入 | ConversationImport.tsx | 清除按钮或收起后释放未交接的对话、编辑与选择 |
| v5.13.0-dev.1 | 默认不选 | conversation-view.ts | 成功导入后选中数为零 |
| v5.13.0-dev.2 | 逐题勾选 | ConversationQuestions.tsx | 手选追问时提示核对上下文，支持只看已选题 |
| v5.13.0-dev.3 | 批选范围 | conversation-view.ts | 对所有筛选页生效，跳过追问、风险提示、重复及空题 |
| v5.13.0-dev.4 | 撤回批选 | conversation-view.ts | 仅撤回批选加入的题，手动勾选及重新勾选项保留 |
| v5.13.0-dev.5 | 选择摘要 | ConversationQuestions.tsx | 显示已选数、来源数、追问数和提示数，最多 256 题 |
| v5.14.0-dev.1 | 确认后交接 | UpgradePaste.tsx | 先确认隐私与上下文，再进入现有题单检查。违规题可定位修改 |
| v5.14.0-dev.2 | 保护旧草稿 | UpgradePaste.tsx | 下方已有文本或附加设置时阻止写入，原草稿保持可编辑 |
| v5.14.0-dev.3 | 保留来源 | UpgradePaste.tsx | 同一对话的多道问题交接与再次筛选后仍属同组 |
| v5.14.0-dev.4 | 最小化分享 | conversation-view.ts | 显式预览与下载只包含固定键的非负计数，不带原文、文件名和来源标识 |
| v5.14.0-dev.5 | 五语与键盘 | ConversationQuestions.tsx | 用键盘完成示例、选择、确认和题单检查，测试 320 像素窄屏及深浅配色 |

收起对话只清除当前页面的导入状态。已经主动交给题单检查的草稿按原有编辑流程保留，可另行放弃。取消读取只停止使用过期结果，浏览器底层文件读取可能继续到结束。
