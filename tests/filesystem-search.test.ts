import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Exercise the installed server and its glob dependencies through the app's MCP protocol.
test(
  "filesystem search includes nested multilingual evidence but skips excluded folders",
  { timeout: 20000 },
  async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "studio-search-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const folder of ["回归", "drafts"]) {
      await mkdir(join(root, folder));
      await writeFile(join(root, folder, "day-1.md"), "fixture");
    }
    await writeFile(join(root, "day-2.md"), "fixture");
    await writeFile(join(root, "day-3.txt"), "fixture");
    const client = new Client({ name: "studio-search-test", version: "1.0.0" });
    t.after(() => client.close());
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve("node_modules/@modelcontextprotocol/server-filesystem/dist/index.js"), root],
        stderr: "ignore",
      }),
    );
    const result = await client.callTool({
      name: "search_files",
      arguments: { path: root, pattern: "**/day-?.md", excludePatterns: ["drafts"] },
    });
    assert.ok(!result.isError);
    const data = result.structuredContent;
    assert.ok(data && typeof data === "object" && "content" in data);
    assert.ok(typeof data.content === "string");
    assert.deepEqual(
      data.content.split("\n").sort(),
      [join(root, "day-2.md"), join(root, "回归", "day-1.md")].sort(),
    );
  },
);
