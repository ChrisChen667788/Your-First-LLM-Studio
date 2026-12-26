import { spawn } from "node:child_process";

/** Keep the shell and ordinary descendants in a private process group on POSIX. */
export function runWorkspaceProcess(file: string, args: string[], options: {
  cwd?: string; timeout: number; signal?: AbortSignal;
}): Promise<{ stdout: string; stderr: string }> {
  options.signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const grouped = process.platform !== "win32";
    const child = spawn(file, args, { cwd: options.cwd, detached: grouped, stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    let size = 0, failure: Error | undefined;
    function stop(reason: Error) {
      if (failure) return;
      failure = reason;
      if (!child.pid) return;
      try { process.kill(grouped ? -child.pid : child.pid, "SIGKILL"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") child.kill("SIGKILL"); }
    }
    const abort = () => stop(new DOMException("Workspace operation cancelled.", "AbortError"));
    const timer = setTimeout(() => stop(new Error("Workspace operation timed out.")), options.timeout);
    options.signal?.addEventListener("abort", abort, { once: true });
    const collect = (list: Buffer[]) => (chunk: Buffer) => {
      if (failure) return;
      size += chunk.length;
      if (size > 4 * 1024 * 1024) stop(new Error("Workspace command output limit exceeded."));
      else list.push(chunk);
    };
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    child.once("error", error => { failure ??= error; });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      const result = { stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() };
      if (failure || code !== 0) reject(Object.assign(failure || new Error("Workspace command failed."), {
        ...result, ...(failure instanceof DOMException ? {} : { code }), signal,
      }));
      else resolve(result);
    });
  });
}
