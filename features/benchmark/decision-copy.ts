// These are persisted server explanations. Translate only known phrases in the
// view. Never rewrite an archive, a user-supplied stratum or the original answers.
const explanations = new Map<string,string>([
  ["按预设语言权重计算的改善达到换用幅度","The gain met the switch threshold using the predeclared language weights"],
  ["同场景仍有未标注语言的私题","Tag the remaining private tasks in this scenario"],
  ["权重不符","Language weight mismatch"],
  ["补齐该语言的有效配对","Complete comparable pairs for this language"],
  ["请分场景查看规则与偏好成绩","Review objective and preference-only languages in separate scenarios"],
  ["多语权重仅用于本批比较","Use pack scope for comparisons with language weights"],
  ["日期或小数缺少地区依据，请人工核实","Verify regional dates or decimals manually. No region was specified."],
  ["模板文件不同","Template files differ"],
  ["同一基座及修订未核实","Base model or revision not verified"],
  ["推理服务不同或未知","Inference service differs or is unknown"],
  ["没有两份不同的挂载配置","Two distinct adapter configurations required"],
  ["实际挂载或适配器摘要未核实","Loaded adapter or digest unverified"],
  ["实际量化不同或未知","Quantization differs or is unknown"],
  ["运行环境不同或未知","Runtime differs or is unknown"],
  ["同一题的实际输入长度不同","Input lengths differ"],
  ["答卷身份未核实","Unverified answer identity"],
  ["运行期间引擎指纹变化","Engine changed during the run"],
  ["两侧实际模板不同或仅有一侧可核实","Different or unverified runtime templates"],
  ["输出上限不同或仅有一侧可核实","Different or unverified output limits"],
  ["实际基座与冻结修订不一致","Served base differs from the frozen revision"],
  ["运行期间实际模板变化","Runtime template changed during the run"],
  ["公开选择题只用于检查各语言的表现，请另用独立私题验证 LoRA 收益","Confirm LoRA gains on independent private tasks. Public choices are diagnostic only"],
  ["存在只检查格式的题，请补充预期业务值后再比较 LoRA","Some tasks check format only. Add expected values before comparing adapters"],
  ["缺少可按相同规则复算的完整原答，请核对 LoRA 两侧的逐题结果","Complete answers cannot be replayed under the same rules. Check each side"],
  ["候选只通过格式检查，没有一题业务值已确认正确","The candidate passed format checks only. No field values were verified as correct"],
  ["候选仅修复了格式，未增加业务值正确的样本，请单独核对格式要求","Only formatting improved. No additional answers had correct field values"],
  ["若仅凭速度或内存收益换用 LoRA，须先设定可接受的质量退让，再比较实测收益","Set an acceptable quality loss before switching adapters for speed or memory alone"],
  ["公开题展示当前题单的表现","Public tasks describe this sample only"],
  ["请用自己的任务确认能否换用","Confirm with your own tasks before switching"],
  ["先补足覆盖或运行证据","Check source coverage and runtime evidence first"],
  ["两个配置各自触发了本场景的硬门槛","Both configurations breached a requirement for this scenario"],
  ["候选触发硬门槛，保留当前配置","The candidate breached a requirement. Keep the current configuration"],
  ["候选触发硬门槛，基线的对照证据仍有缺口","The candidate breached a requirement. The baseline is not fully verified"],
  ["所有纳入判定的答卷，两边均未通过或本人均不接受","Neither configuration passed or was preferred on any included task"],
  ["候选未达到本批新材料的严格通过率底线","The candidate fell below the minimum strict pass rate on new material"],
  ["候选在新材料上的质量退步超过允许范围","Quality on new material fell more than allowed"],
  ["当前配置也有已证实的硬性失败，暂时无法推荐任一配置","The baseline also failed a hard requirement. Neither can be recommended"],
  ["独立来源的差异区间仍跨过换用门槛，无法确认后续任务也会改善","The interval crosses the switch threshold. Improvement on future tasks remains uncertain"],
  ["保留本次结果。如需继续验证，请另备未参与选优的独立材料并重新冻结计划","Save this result. For the next check, freeze a plan with new independent material"],
  ["当前配置也未通过硬性要求","The baseline also breached a requirement"],
  ["当前配置不达标，候选通过关键要求、质量底线和覆盖检查","The baseline missed a requirement. The candidate met the quality, coverage and task requirements"],
  ["当前配置不达标，候选也未能确认所需改善","The baseline missed a requirement. The candidate has not demonstrated the required gain"],
  ["来源等权改善达到预设幅度","The average gain across equally weighted sources met the threshold"],
  ["已测差异未达到预设的换用幅度","The measured difference fell short of the switch threshold"],
  ["去掉标出的任一完整来源，换用判断都会翻转","Removing any highlighted source in full would reverse the decision"],
  ["去掉部分来源后会缺少覆盖，代表题只说明差异","Removing certain sources would break coverage. Examples illustrate differences only"],
  ["列出贡献最大的来源代表题","Examples show sources with the largest contributions"],
  ["当前配置已有硬性失败，候选是否达标仍需补证","The baseline breached a requirement. More evidence is needed for the candidate"],
  ["缺本人偏好票，请盲评已保存的完整原答","Review complete answers anonymously before deciding"],
  ["独立确认只适用于有确定判分规则的新材料，请单独查看偏好票","Confirmation requires new rule-based tasks. Review preference votes separately"],
  ["最低严格通过率需要可核实的规则判分","A minimum pass rate requires verified rule grades"],
  ["使用冻结的分层留出题确认快筛结果","Confirm this quick check using a frozen stratified holdout"],
  ["补测独立材料","Test independent material"],
  ["补测独立留出材料","Test independent holdout material"],
  ["有关键题未纳入本次计划","Required tasks were excluded from this plan"],
  ["关键题仍待核实","Required task still unverified"],
  ["基座仓库没有固定到同一修订，仅显示配置实测，暂不可归因于量化","Unpinned base revision. Differences cannot be attributed to quantization"],
  ["配置身份缺失、重复或已变更","Missing, duplicate or changed configuration identity"],
  ["两侧都缺答卷","Both answers missing"],
  ["缺基线答卷","Missing baseline answer"],
  ["缺候选答卷","Missing candidate answer"],
  ["存在跳过的调用","Skipped request"],
  ["存在未完成的推理调用","Incomplete inference request"],
  ["实际返回模型未知或与请求不符","Served model unverified or different from request"],
  ["实际上下文未确认、被缩窗或两侧不同","Context size is unknown, reduced or different"],
  ["实际思考模式未知或条件不同","Thinking mode is unknown or different"],
  ["输出预算未知或不同","Output budget is unknown or different"],
  ["输出被截断，缺少完整答卷","Truncated output"],
  ["输出上限与运行时回执不符","Effective output limit differs from request"],
  ["量化对照的实测模板不同或仅有单侧回执","Different or unverified templates for quantization comparison"],
  ["实际输入 token 数缺失","Missing input token count"],
  ["实际输入已被截断","Truncated input"],
  ["实际输入与输出预算超过已确认窗口","Input plus output budget exceeds the verified context"],
  ["量化或制品版本未经确认","Unverified quantization or artifact revision"],
  ["同基座与两份不同的实际量化制品尚未确认","Same base and two distinct quantizations required"],
  ["两侧实际输入长度不同，无法单独判断量化影响","Different input lengths prevent attribution to quantization"],
  ["基座与实际适配器尚未确认","Unverified base model or adapter"],
  ["同一题同一轮存在重复答卷","Duplicate answer for the same item and round"],
  ["题面、来源、场景或轮次与冻结清单不符","Task, source, scenario or round differs from the frozen plan"],
  ["运行配置与冻结清单不符","Runtime settings differ from the frozen plan"],
  ["判分规则与冻结清单不符","Scoring rule differs from the frozen plan"],
  ["来源未分组","Missing source group"],
  ["选择题原答和判分版本不一致","Recorded choice grade does not match the original answer or scoring version"],
  ["两侧规则版本不一致","Different scoring rules"],
  ["缺本人偏好票或完整原答","Missing vote or incomplete answer"],
  ["缺逐题规则判分","Missing rule grade"],
  ["缺成对总耗时","Missing paired timing"],
  ["缺实测 MLX 峰值内存","Missing MLX peak memory"],
  ["换边后改选","Preference reversed after swap"],
  ["人评与裁判不同","Judge disagreement"],
  ["裁判放过事实错误","Judge accepted a factual error"],
]);

export function explanation(text:string, en:boolean): string {
  if (!en) return text;
  const split = text.lastIndexOf(" · ");
  const prefix = split < 0 ? "" : text.slice(0,split+3);
  const reason = text.slice(prefix.length);
  const match = /^再补 (\d+) 个可判分的独立来源$/.exec(reason);
  if (match) return prefix + "Additional independent sources needed · " + match[1];
  const lora = "无法单独归因于 LoRA。请核对";
  if (reason.startsWith(lora)) {
    const detail = reason.slice(lora.length);
    return prefix + "LoRA attribution unavailable. " + (explanations.get(detail) ?? detail);
  }
  const chunks = reason.split("。").filter(Boolean);
  if (explanations.has(reason)) return prefix + explanations.get(reason);
  if (!chunks.length || !chunks.every(chunk => explanations.has(chunk))) return text;
  return prefix + chunks.map(chunk => explanations.get(chunk)).join(". ") + ".";
}
