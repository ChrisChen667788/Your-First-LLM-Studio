export const reviewButton = "rounded-md border border-white/20 px-3 py-2 text-xs text-slate-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40";
export const reviewInput = "max-w-full rounded-md border border-white/20 bg-[#10151f] p-2 text-xs text-slate-100";
const labels: Record<string, [string, string]> = {
  all: ["All", "全部"], eligible: ["Ready for review", "可审阅"], blocked: ["Needs attention", "待处理"], expired: ["Expired", "已过期"],
  current: ["Current", "当前有效"], revoked: ["Revoked", "已撤销"], superseded: ["Superseded", "已替代"], invalid: ["Invalid", "无效"],
  open: ["Open", "待认领"], claimed: ["Claimed", "已认领"], resolved: ["Resolved", "已解决"],
  observation: ["Observation", "观察证据"], decision: ["Decision", "决策"], rotation: ["Rotation", "密钥轮换"], revocation: ["Revocation", "撤销记录"], resolution: ["Resolution", "解决记录"],
  "revision-conflict": ["State changed. Refresh and preview again.", "状态已变化，请刷新后重新预检。"],
  unauthorized: ["Operator access required.", "需要操作员授权。"], "schema-invalid": ["Invalid input or JSON.", "输入或 JSON 格式无效。"],
  "capacity-exceeded": ["Size or capacity limit exceeded.", "超出文件大小或容量限制。"], "lease-held": ["Another operator holds this case.", "该事项已由其他操作员认领。"],
  "case-not-found": ["The selected item is no longer available.", "所选事项已不可用。"], "ledger-invalid": ["Evidence verification failed.", "证据校验失败。"],
  "policy-invalid": ["Policy verification failed.", "运营策略校验失败。"], unconfigured: ["Organization setup required.", "待完成组织配置。"],
  "not-eligible": ["Current evidence does not allow admission.", "当前证据尚不满足接收条件。"], "decision-used": ["This decision request has already been consumed.", "该决策请求已被消费。"],
  conflict: ["Incoming records conflict with existing state.", "导入记录与当前状态冲突。"], unavailable: ["Service unavailable. Refresh to retry.", "服务暂不可用，请刷新重试。"],
  kind: ["Envelope kind", "记录类型"], currentAuthority: ["Current authority", "当前权威身份"], notAlreadyAdmitted: ["Not previously admitted", "未重复接收"], successorTrusted: ["Trusted successor", "后继密钥可信"],
  unused: ["Request not consumed", "请求尚未消费"], rotations: ["Rotations", "轮换记录"], cases: ["Cases", "隔离事项"], decisions: ["Decisions", "决策记录"],
  accepted: ["Accepted", "已接收"], rejected: ["Rejected", "已拒绝"],
  "preflight-rotation": ["Rotation preflight", "轮换预检"], "preflight-decision": ["Decision preflight", "决策预检"], "preview-restore": ["Merge preview", "合并预览"],
};
export function reviewMessage(key: string, en: boolean) { return labels[key]?.[en ? 0 : 1] || key; }
