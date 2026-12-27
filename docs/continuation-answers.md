# 换模型后，自动化脚本还能读懂答案吗？

在换模报告展开场景，找到「JSON 接入检查」。它检查本场景的 JSON 任务，覆盖全部轮次，独立于下方逐题筛选。可在本机放入接收端的字段约束，查看两边各有几条能被接收，哪些能被接收却未通过原题。按题号回到原答，再决定是否值得补测。不会发送请求、执行脚本、修改原判或保留粘贴内容。

[Ollama 接入文档](https://docs.ollama.com/capabilities/structured-outputs)给出了用结构化输出约束生成的方法。[LM Studio 用户报告](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1602)提到响应成功却没有最终正文的情况，[Ollama 用户报告](https://github.com/ollama/ollama/issues/18441)提到 JSON 前多了一个句点。个别环境的故障报告只能用来设计回归样本。这里从已保存的可见原答验证接收条件，无法推断服务端是否启用了约束生成，也无法验证真实业务接口。

## 使用边界

- 默认从每道题提取字段、类型和额外字段策略。原判里的目标值与金额容差留在原判，不混入接收条件。相同字段只有格式正确和业务正确都成立时，才计入双通过。诊断仅用于观察具体配对，不能替代换模建议。
- 自定义规则使用 JSON Schema 的受限子集。根为 object，每层都要指定 type。支持 object 建模的 properties、required、additionalProperties 布尔值，array 的 items、minItems、maxItems、uniqueItems，string 的 minLength、maxLength、format 为 date，integer 与 number 的 minimum、maximum，以及非容器字段的 enum。可用两种类型并列允许 null。未支持的关键字或无效约束会停止试算。
- 格式宽容策略仅尝试用户选中的一种外包装，拒绝多层猜测或截取混杂文本。对确定的风险直接拒收。解析与约束检查采用 JavaScript 数值，非任意精度十进制账务校验。摘要不包含字段名、路径、任务编号、答案、模型名和自定义规则。少量汇总仍可能透露业务规模，分享前请自行确认。
- 以下编号为集成源码的开发范围。每行给出独立行为及复核要点。实现路径相对于 `features/benchmark/`，单测见 `tests/answer-contract.test.ts` 中对应组，界面验证见 `tests/answer-contract.browser.ts`。

| 开发标识 | 新增行为 | 实现 | 验收样本 |
|---|---|---|---|
| v2.30.0-dev.1 | 隔离匿名题及客观选择题 | answer-contract.ts | 30 · 同场景混排，仅列 JSON 题 |
| v2.30.0-dev.2 | 按请求回执区分未发、失败及未知 | answer-contract.ts | 30 · 保留原分母及单边可见性 |
| v2.30.0-dev.3 | 区分正文为空和只有预览 | answer-contract.ts | 30 · HTTP 成功但缺正文 |
| v2.30.0-dev.4 | 识别传入上下文截断、生成触顶与旧版存档截短 | answer-contract.ts | 30 · 可解析的前缀也不能通过 |
| v2.30.0-dev.5 | 隔离错配的冻结条件，保留未核实题次 | answer-contract.ts | 30 · 配置不符的题次不计输赢 |
| v2.31.0-dev.1 | 定位转义后重复的对象键 | contract-json.ts | 31 · 嵌套同名键，路径转义 |
| v2.31.0-dev.2 | 拒绝会变成无穷、下溢为零或超安全整数的值 | contract-json.ts | 31 · 长订单号和指数 |
| v2.31.0-dev.3 | 识别键名与字符串里的非配对代理字符 | contract-json.ts | 31 · 合法表情符号与残缺字符 |
| v2.31.0-dev.4 | 识别对象合并时需隔离的危险路径 | contract-json.ts | 31 · 嵌套数组中出现原型键 |
| v2.31.0-dev.5 | 对过深、过宽及过大输入停止展开 | contract-json.ts | 31 · 深嵌套、超长原答、过多节点 |
| v2.32.0-dev.1 | 试算只拆一层完整代码围栏 | contract-json.ts | 32 · 标准 JSON 围栏和多段围栏 |
| v2.32.0-dev.2 | 试算只解一次被字符串化的 JSON | contract-json.ts | 32 · 二次编码和三次编码 |
| v2.32.0-dev.3 | 试算仅取单元素对象数组 | contract-json.ts | 32 · 零项、一项、两项 |
| v2.32.0-dev.4 | 区分对象前后多余文字与语法错误 | contract-json.ts | 32 · 前缀句点、引号中的括号、尾注 |
| v2.32.0-dev.5 | 识别多个并列对象，禁止只取第一条 | contract-json.ts | 32 · 换行 JSON 或拼接对象 |
| v2.33.0-dev.1 | 自动生成每道题的字段接收规则 | contract-schema.ts | 33 · 等值与金额条件不进入结构规则 |
| v2.33.0-dev.2 | 支持嵌套对象及逐层必填清单 | contract-schema.ts | 33 · 缺少下级字段 |
| v2.33.0-dev.3 | 可按层拒收额外字段 | contract-schema.ts | 33 · 只关闭内部扩展 |
| v2.33.0-dev.4 | 按统一约束逐个检查数组元素 | contract-schema.ts | 33 · 第二项类型错误 |
| v2.33.0-dev.5 | 区别可省略、允许空值和必须为空 | contract-schema.ts | 33 · 缺失、null 和字符串 |
| v2.34.0-dev.1 | 限制为安全整数 | contract-schema.ts | 34 · 小数与整数 |
| v2.34.0-dev.2 | 数值闭区间约束 | contract-schema.ts | 34 · 边界和越界 |
| v2.34.0-dev.3 | 单字段枚举按类型校验 | contract-schema.ts | 34 · 数字 1 与字符串 1 |
| v2.34.0-dev.4 | 按 Unicode 码点限制文本长度 | contract-schema.ts | 34 · 表情符号和空串 |
| v2.34.0-dev.5 | 校验真实公历日期 | contract-schema.ts | 34 · 闰年、跨月与本地化字符串 |
| v2.35.0-dev.1 | 限制清单最少及最多条数 | contract-schema.ts | 35 · 空清单和上限 |
| v2.35.0-dev.2 | 按结构去重，忽略对象键顺序 | contract-schema.ts | 35 · 重排后重复的明细行 |
| v2.35.0-dev.3 | 拒绝不支持或放错层的关键字并定位 | contract-schema.ts | 35 · 正则、外链引用和错误层级 |
| v2.35.0-dev.4 | 拦截矛盾规则与重复声明 | contract-schema.ts | 35 · 上下界冲突、重复键与未知必填 |
| v2.35.0-dev.5 | 按原始字段约束复原可编辑样例 | contract-schema.ts | 35 · 默认允许扩展，封闭规则仍保持封闭 |
| v2.36.0-dev.1 | 定位候选新增字段 | contract-drift.ts | 36 · 只增嵌套字段 |
| v2.36.0-dev.2 | 定位候选丢失字段 | contract-drift.ts | 36 · 键名包含斜线与波浪号 |
| v2.36.0-dev.3 | 定位类型变化，单列数字与文本互换 | contract-drift.ts | 36 · 长编号变成数字 |
| v2.36.0-dev.4 | 区分空值替换与字段丢失 | contract-drift.ts | 36 · null 与缺失 |
| v2.36.0-dev.5 | 对比清单长度并检查重叠项形状 | contract-drift.ts | 36 · 长度变化与内部类型变化同时出现 |
| v2.37.0-dev.1 | 分列已检查、可接收与已计划题次 | answer-contract.ts | 37 · 缺答不计入可接收 |
| v2.37.0-dev.2 | 对照结构可用与原判失败 | answer-contract.ts | 37 · 金额错误但能解析 |
| v2.37.0-dev.3 | 统计结构改善与退步，隔离单边缺失 | answer-contract.ts | 37 · 只在两边均可核对时配对 |
| v2.37.0-dev.4 | 识别结构退步中的必过题 | answer-contract.ts | 37 · 按题次而非材料累计 |
| v2.37.0-dev.5 | 量化包装策略可额外接收的原答 | answer-contract.ts | 37 · 拆包装后仍缺字段不算恢复 |
| v2.38.0-dev.1 | 识别同题不同轮次的接收波动 | answer-contract.ts | 38 · 不同题、单轮和缺答隔离 |
| v2.38.0-dev.2 | 按接收故障聚合且保留双方分布 | answer-contract.ts | 38 · 同一原答多处缺失按一条统计 |
| v2.38.0-dev.3 | 按问题来源区分旧错和新增任务 | answer-contract.ts | 38 · 仅按已有回归标识拆分 |
| v2.38.0-dev.4 | 定位两边都无法接收的题次 | answer-contract.ts | 38 · 未知原因不能归到共同失败 |
| v2.38.0-dev.5 | 筛出可接收却无已验证原判的题次 | answer-contract.ts | 38 · 未计分不计入业务正确 |
| v2.39.0-dev.1 | 单场景应用自定义接收规则并隔离失败草稿 | AnswerContract.tsx | 39 · 输入无效后不展示旧试算 |
| v2.39.0-dev.2 | 按故障、变化和来源组合挑题，按页查看 | AnswerContract.tsx | 39 · 收窄范围后返回首页 |
| v2.39.0-dev.3 | 从诊断跳回准确轮次并跨越原答分页 | AnswerContract.tsx | 39 · 清空原答筛选并聚焦指定题次 |
| v2.39.0-dev.4 | 隐藏嵌套路径与规则样例，保留原因和编号 | AnswerContract.tsx | 39 · 私有字段名不出现在投屏视图 |
| v2.39.0-dev.5 | 只下载带范围和版本的数量摘要 | AnswerContract.tsx | 39 · 无题目、字段、标识、答案和用户值 |
