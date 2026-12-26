import path from "path";
import { resolveLocalDataRoot } from "./local-data-root.mjs";

export function getLocalAgentDataDir() {
  return resolveLocalDataRoot().dir;
}

export function getLocalAgentDataPath(...segments: string[]) {
  return path.join(getLocalAgentDataDir(), ...segments);
}
