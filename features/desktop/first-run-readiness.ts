import { accessSync, constants, existsSync, statSync } from "fs";
import os from "os";
import path from "path";
import { outsideWebOutput, resolveLocalDataRoot, storageAvailable, supportsLocalNode } from "../../lib/agent/local-data-root.mjs";

export const DESKTOP_FIRST_RUN_SCHEMA_VERSION =
  "desktop.first-run-readiness.v1" as const;

export type DesktopDiagnosticStatus = "pass" | "watch" | "blocked";

export type DesktopDiagnosticCheck = {
  id: string;
  label: string;
  status: DesktopDiagnosticStatus;
  summary: string;
  remediation?: string;
};

function writableDirectory(directoryPath: string) {
  try {
    if (!statSync(directoryPath).isDirectory()) return false;
    accessSync(directoryPath, constants.R_OK | constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export { storageAvailable as availableDataDirectory };

export function readDesktopFirstRunReadiness() {
  const modelDataDir =
    process.env.LOCAL_MODEL_DIR || path.join(os.homedir(), ".lmstudio", "models");
  let applicationDataDir = "";
  let conflict = false;
  try {
    applicationDataDir = resolveLocalDataRoot().dir;
  } catch (error) {
    conflict = (error as NodeJS.ErrnoException).code === "ambiguous_history";
  }
  const writable = !!applicationDataDir && storageAvailable(applicationDataDir);
  const webOutput = writable && !outsideWebOutput(applicationDataDir, process.env.FIRST_LLM_WORKSPACE_ROOT || process.cwd());
  const storageReady = writable && !webOutput;
  const checks: DesktopDiagnosticCheck[] = [
    {
      id:"application-storage", label:"Evaluation storage", status:storageReady?"pass":"blocked",
      summary:webOutput ? "Data directory overlaps public files or build output." : conflict ? "Both data directories contain files." : storageReady?"Writable application storage available.":"Data volume is missing or the directory is not writable.",
      remediation:webOutput ? "Keep data outside public and build output." : conflict ? "Choose one directory with --data-dir or LOCAL_AGENT_DATA_DIR." : "Reconnect the original volume or choose a separate writable data directory. Keep existing runs intact.",
    },
    {
      id: "apple-silicon",
      label: "Apple Silicon host",
      status: process.platform === "darwin" && process.arch === "arm64" ? "pass" : "blocked",
      summary: `${process.platform}/${process.arch}`,
      remediation: "Use an Apple Silicon Mac for the supported MLX-first desktop path.",
    },
    {
      id: "node-runtime",
      label: "Node runtime",
      status: supportsLocalNode() ? "pass" : "blocked",
      summary: `Node ${process.versions.node}`,
      remediation: "Use the embedded runtime or install Node 22.13 or later in the 22.x line.",
    },
    {
      id: "model-storage",
      label: "Model storage",
      status: existsSync(modelDataDir)
        ? writableDirectory(modelDataDir)
          ? "pass"
          : "blocked"
        : "watch",
      summary: existsSync(modelDataDir)
        ? `${modelDataDir} is ${writableDirectory(modelDataDir) ? "writable" : "read-only"}`
        : `${modelDataDir} will be created during model acquisition`,
      remediation: "Choose a writable internal or external-disk model directory.",
    },
    {
      id: "signed-desktop-package",
      label: "Signed desktop package",
      status: process.env.FIRST_LLM_DESKTOP_SIGNED_PACKAGE === "1" ? "pass" : "watch",
      summary:
        process.env.FIRST_LLM_DESKTOP_SIGNED_PACKAGE === "1"
          ? "Signed package evidence is configured."
          : "Development web runtime; signed desktop package evidence is not configured.",
    },
    {
      id: "background-service",
      label: "Background runtime service",
      status: process.env.FIRST_LLM_BACKGROUND_SERVICE === "1" ? "pass" : "watch",
      summary:
        process.env.FIRST_LLM_BACKGROUND_SERVICE === "1"
          ? "Background service ownership is configured."
          : "Gateway remains user-started in this development checkout.",
    },
  ];
  return {
    ok: true as const,
    schemaVersion: DESKTOP_FIRST_RUN_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    host: {
      platform: process.platform,
      architecture: process.arch,
      cpuCount: os.cpus().length,
      memoryBytes: os.totalmem(),
      nodeVersion: process.versions.node,
    },
    storageConflict: conflict,
    paths: {
      modelDataDir,
      applicationDataDir,
    },
    checks,
    totals: {
      pass: checks.filter((check) => check.status === "pass").length,
      watch: checks.filter((check) => check.status === "watch").length,
      blocked: checks.filter((check) => check.status === "blocked").length,
    },
  };
}
