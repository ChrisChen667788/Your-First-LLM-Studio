import { ZodError } from "zod";
import { assertTrustedOperatorRequest, OperatorAuthorizationError } from "@/features/security/operator-auth";
import { readUpgrade, upgradeId } from "@/features/benchmark/upgrade-store";
import { exportUpgradePackage, inspectPackage } from "@/features/benchmark/upgrade-portable";
import {
  portableView,
  importPortable,
  portableArchiveCatalog,
  reopenPortable,
} from "@/features/benchmark/upgrade-portable-store";
import { devices, packageKinds, portableLimit } from "@/features/benchmark/upgrade-portable-schema";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

class SizeError extends Error {}
async function jsonBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("需要 JSON 文件。");
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > portableLimit) {
        await reader.cancel();
        throw new SizeError("文件超过 16 MiB。");
      }
      chunks.push(part.value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } finally {
    reader.releaseLock();
  }
}
function failure(e: unknown) {
  const status = e instanceof SizeError ? 413 : e instanceof OperatorAuthorizationError ? 401 : 400;
  return Response.json(
    {
      error:
        e instanceof ZodError
          ? "文件字段或版本不符合格式。"
          : e instanceof SyntaxError
            ? "无法解析 JSON 文件。"
            : e instanceof Error
              ? e.message
              : "归档处理失败。",
    },
    { status },
  );
}
function authorize(req: Request) {
  assertTrustedOperatorRequest(req);
  if (req.headers.get("sec-fetch-site") === "cross-site")
    throw new OperatorAuthorizationError("请从本机工作台操作。");
}
export function GET(req: Request) {
  try {
    authorize(req);
    const id = new URL(req.url).searchParams.get("archive");
    return Response.json(id ? reopenPortable(id) : portableArchiveCatalog(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  try {
    authorize(req);
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
      return Response.json({ error: "需要 application/json。" }, { status: 415 });
    const body = await jsonBody(req);
    const action = new URL(req.url).searchParams.get("action");
    if (action === "inspect") return Response.json(portableView(inspectPackage(body)),{headers:{"Cache-Control":"no-store"}});
    if (action === "import") return Response.json(importPortable(body));
    if (action !== "export") throw new Error("请选择导出或恢复。");
    const kind = body?.kind ?? "summary",
      device = body?.deviceClass ?? "unknown";
    if (
      !packageKinds.includes(kind) ||
      !devices.includes(device) ||
      (kind === "private" && body.includeOriginals !== true)
    )
      throw new Error("请选择有效格式，导出私有包须确认含有原文。");
    return Response.json(
      exportUpgradePackage(
        readUpgrade(upgradeId(body.sessionId)),
        kind,
        body.revisionId ? upgradeId(body.revisionId) : undefined,
        device,
      ),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return failure(e);
  }
}
