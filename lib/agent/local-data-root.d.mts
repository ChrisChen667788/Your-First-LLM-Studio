export type LocalDataRoot = {
  dir: string;
  source: "argument" | "environment" | "legacy" | "system";
};
export function resolveLocalDataRoot(
  explicit?: string,
  options?: {platform?: NodeJS.Platform; home?: string; env?: Partial<NodeJS.ProcessEnv>}
): LocalDataRoot;
export function outsideWebOutput(dir: string, workspace: string, env?: Partial<NodeJS.ProcessEnv>): boolean;
export function storageAvailable(dir: string): boolean;
export function supportsLocalNode(version?: string): boolean;
