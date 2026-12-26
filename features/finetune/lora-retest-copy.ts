const en: Record<string, string> = {
  "复测记录含重复的 JSON 字段。": "The file contains duplicate JSON keys.",
  "复测文件不完整或版本不匹配，请选择本机导出的 LoRA JSON。":
    "Choose a complete LoRA replay JSON file exported by Studio.",
  "题号、材料和种子需要分别去重。": "Task IDs, materials and seeds must be distinct.",
  "材料重合清单与题号不匹配。": "The overlap list contains duplicate or unknown task IDs.",
  "译本来源组不一致。": "A translation points to conflicting sources.",
  "旧档不支持卸载后复测字段。": "A v1 file cannot contain v2 replay data.",
  "存在计划外或重复的题目与种子组合。": "A task and seed pair is duplicated or was never planned.",
  量化或实际挂载未核实: "Quantization or mounted weights unverified",
  实际输入或解码参数不一致: "Input or decoding records differ",
  卸载未通过检查: "Unload checks incomplete or failed",
  实际输入摘要缺失或重复: "Input fingerprints missing or duplicated",
  挂载前后基座权重未能核对: "Base weights unverifiable",
  缺少同种子卸载复测: "Same-seed rollback check missing",
  卸载复测的判分发生变化: "A grade changed after unloading",
  训练来源未知或材料重叠: "Training source unknown or materials overlap",
  自选材料尚需人工确认未参与训练与挑选检查点:
    "Confirm that custom tasks were withheld from training and checkpoint selection",
  "有缺答、截断或无法判分的记录": "Missing, truncated or ungradable answers",
  两侧生效种子未核实: "Both effective seeds must match the plan",
  可核对的独立来源不足: "Too few independent sources",
  "已请求停止，未取得完整的卸载记录。": "Stop requested. No complete unload record.",
  "单个文件不能超过 4 MiB。": "Choose a file up to 4 MiB.",
  "请检查题目 JSON 与本机服务。": "Check the task JSON and the local service.",
  "无法读取复测 JSON。": "Unable to read the replay file.",
  "请选择已完成的训练和有效的复测题，单次最多 20 题。": "Choose a completed job and up to 20 valid cases.",
  "已有一轮 LoRA 复测在运行，请稍后重试。": "A LoRA replay is already running. Try again later.",
  "未找到已完成的作业或所选检查点。": "Completed job or selected checkpoint not found.",
  "请等本机训练结束后再复测，避免资源竞争。": "Wait for local training to finish before testing.",
  "所选检查点的原始目录缺失或不可读，请确认已连接存放权重的硬盘。":
    "Checkpoint unavailable. Check the drive containing its original weights.",
  "请使用原始作业目录和检查点。": "Use the original job directory and checkpoint.",
  "复测未完成，请核对本机 MLX 环境、原始基座、训练材料和检查点。运行超过 10 分钟可减少题量。":
    "Check MLX, the original base, training data and checkpoint. Reduce the case count if testing takes longer than 10 minutes.",
};
export function retestMessage(text: string, english: boolean) {
  return english ? (en[text] ?? "Replay incomplete. Check the file, job and local service.") : text;
}
