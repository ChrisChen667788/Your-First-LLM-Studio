# 界面验收清单 / Interface acceptance

适用于新界面和改动已有工作区的功能。延续[工作区布局](./interface-workspaces-2026-12-26.md)、[原生与异常恢复](./interface-native-2026-12-27.md)及[评测面板](./interface-assessment-2026-12-27.md)的交互规则。按实际改动选择场景，记录未覆盖项。

## 设计与行为

| 复核点 | 操作与预期 |
|---|---|
| 基线 | 更新前保留同一任务的原图。改动后在相同数据、宽度、缩放、语言和主题下对照，检查组件本身及其上下文。 |
| 视觉 | 继承 `app/studio.css` 的颜色、圆角、焦点与动效，图标优先用 `StudioIcon`。评测面板共享 `app/analysis.css`。核对图标与文字基线、行高、边框层次、数值对齐、空值和单位。 |
| 结果 | 用户能区分检查与评测、总量与可用量、模型失败与请求未确认。未知、缺答、未计分和数值 0 要分开。不能只靠颜色表达结果。 |
| 连续操作 | 覆盖默认、展开、加载、取消、失败、重试、空数据、部分数据和成功。延迟旧响应不能覆盖新操作。刷新、折叠或按回车不得意外发出模型请求。 |
| 键盘 | 用 Tab、Shift+Tab、回车、空格操作。焦点清晰且不被栏头遮挡。筛选、分页、弹层关闭、取消或操作控件消失后要有合理焦点。检查缩小动效、触控及滚动区域。 |
| 阅读 | 简中、繁中、英语、日语、韩语分别检查深浅色，特别关注错误和恢复动作。保留原文、模型 ID、输入与原始记录。窄屏、分栏、桌面和高 DPI 均检查。至少检查 320 CSS px 和等效 200% 重排，说明实际采用的方法。 |
| 辅助功能 | 明确名称、角色、状态通知和表格标题。正文对比度至少 4.5∶1，关键非文本图形至少 3∶1。人工复查工具无法判断的背景和焦点。真人读屏、独立设备和母语审校分别记录。 |
| 隐私 | 共享截图只用受控样本。验收记录区分真实读取、历史回放、模拟服务和新推理。不得暴露模型私有路径、凭据或用户原答。 |

## 换模复测 / Repeat evaluations

延续 [R31–R80](./continuation-50-r31-r80-2026-12-27.md) 的验收场景。与旧版使用相同的输入和窗口宽度，保存完整组件的原始截图，不用缩略图代替。对照五种语言的长标题、小数与单位、禁用原因、深浅色焦点、窄屏重排和真实错误。

| 操作 | 重点核对 |
|---|---|
| 筛选历史、重试旧错对照 | 保留原题号和轮次。请求失败不丢已读记录，取消后的回执不得挤掉下一次结果 |
| 对照不同窗口、调整整题时限 | 无可比数据与数值 0 分开。改变条件或切换记录后不沿用旧的逐题数据 |
| 预览公开题、切换语言并恢复题单 | 独立来源与总题数分开。确认过期时说明如何刷新，不泄露本机路径或任务正文 |
| 匿名换边、查引文、保存再揭盲 | 裁判下拉框仅提供甲乙顺序。检查未保存状态和延迟回执，隐藏可以推断所选模型的场景结果。只用键盘完成揭盲和重新隐藏 |
| 从波动题回看具体轮次 | 分别检查全对、时对时错、协议变化和无可比较题。只有双方均答对时才解释耗时差 |

Use the same inputs for before and after captures. Verify focus after a retry, the absence of model identities in blind choices, explicit reveal, and exact navigation to the selected round. Recheck the changed panels in Chromium and WebKit. Keep automated accessibility results separate from VoiceOver sessions with a person.

## 自动检查 / Automated checks

在 Node 22 环境运行 `npm ci`。用现有本地启动方式或 `npm run build` 及 `npm run start` 启动服务。在第二个终端运行以下命令。

```sh
npx playwright install chromium
BENCHMARK_BROWSER_BASE_URL=http://127.0.0.1:3011 \
  ANALYSIS_UI_SCREENSHOTS=output/playwright/assessment \
  npm run test:analysis-ui
```

`ANALYSIS_UI_SCREENSHOTS` 可省略。测试使用模拟服务或隔离的本机回环响应。新增评测面板时，在 `tests/*.browser.ts` 中覆盖正常流程与至少一个失败或空态，调用 `tests/fixtures/analysis-panel.ts` 的 `checkAnalysisPanel`，并更新对应 npm 命令。CI 在生产构建上跑 Chromium，检查尺寸、事件、焦点和 WCAG 2.1 A/AA 自动规则，保存受控截图。仍应复核两版截图，另测 WebKit。不得仅凭自动化通过宣称已完成视觉、读屏或跨设备验收。

For any visible change, capture the same task before and after. Check light and dark modes, all five interface languages, keyboard and touch, narrow panels, long content, reduced motion and zoom. Test cancellation and a failed retry without losing the last valid result. Include a fixture-backed browser test for new panels. CI covers Chromium. Review visual differences and inconclusive accessibility results manually, and list outstanding WebKit, screen reader or independent device checks in the PR.
