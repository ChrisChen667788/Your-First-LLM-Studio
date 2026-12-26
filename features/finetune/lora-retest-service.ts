import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getJobPaths, readJobs } from "@/lib/finetune/repository";
import { VENV_PYTHON, WORKER_SCRIPT } from "@/lib/finetune/store-internal";
import { inspectLoraRetest, loraCases } from "./lora-retest";

const request = z.strictObject({
  action: z.literal("retest-lora"),
  id: z.string().regex(/^ft-job-[a-zA-Z0-9-]+$/),
  step: z.number().int().positive().optional(),
  cases: loraCases.max(20).optional(),
});
let busy = false;

export async function runLoraRetest(body: unknown, signal: AbortSignal) {
  const parsed = request.safeParse(body);
  if (!parsed.success) throw new Error("请选择已完成的训练和有效的复测题，单次最多 20 题。");
  if (busy) throw new Error("已有一轮 LoRA 复测在运行，请稍后重试。");
  const { id, step, cases } = parsed.data;
  const jobs = readJobs();
  const job = jobs.find(j => j.id === id && j.status === "completed");
  if (!job || (step && job.bestCheckpoint?.step !== step && !job.checkpointEvents?.some(c => c.step === step)))
    throw new Error("未找到已完成的作业或所选检查点。");
  if (jobs.some(j => j.status === "running")) throw new Error("请等本机训练结束后再复测，避免资源竞争。");
  // Resolve a stored job and numeric step only. Never accept filesystem paths from the browser.
  const root = getJobPaths(id).outputDir;
  const adapter = step ? path.join(root, "checkpoint-" + String(step).padStart(7, "0")) : root;
  let resolved: string;
  try {
    resolved = realpathSync.native(adapter);
  } catch {
    throw new Error("所选检查点的原始目录缺失或不可读，请确认已连接存放权重的硬盘。");
  }
  if (resolved !== adapter) throw new Error("请使用原始作业目录和检查点。");
  busy = true;
  try {
    const args = [path.join(path.dirname(WORKER_SCRIPT), "lora_retest.py"), "--adapter", adapter, "--output", "-"];
    if (cases) args.push("--cases", "-");
    const json = await new Promise<string>((resolve, reject) => {
      const child = execFile(VENV_PYTHON, args, {
        signal, timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8",
      }, (err, stdout) => {
        if (err) reject(new Error(signal.aborted ? "已停止复测" :
          "复测未完成，请核对本机 MLX 环境、原始基座、训练材料和检查点。运行超过 10 分钟可减少题量。"));
        else resolve(stdout);
      });
      child.stdin?.on("error", () => { /* Process failure is reported by execFile. */ });
      child.stdin?.end(cases ? JSON.stringify(cases) : undefined);
    });
    return inspectLoraRetest(JSON.parse(json)).data;
  } finally {
    busy = false;
  }
}
