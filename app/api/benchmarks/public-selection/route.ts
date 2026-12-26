import { restorePublicSelection, verifiedPublicSelection } from "@/features/benchmark/public-restore";
import { localEnvironment, frozenEnvironment } from "@/features/benchmark/public-environment-server";
import { readPublicRecipe } from "@/features/benchmark/public-recipe";
import { readUpgrade, readUpgradeSession, upgradeId } from "@/features/benchmark/upgrade-store";
import { assertTrustedOperatorRequest, OperatorAuthorizationError } from "@/features/security/operator-auth";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
    if (
      request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return new Response(null, { status: 403 });
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 32768) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(part.value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (body.action === "restore") return Response.json({ pack: await restorePublicSelection(body.recipe) });
    if (body.action === "local-environment") {
      const {recipe}=readPublicRecipe(body.recipe);
      await restorePublicSelection(recipe);
      return Response.json({environment:await localEnvironment(body.comparison, recipe.fingerprint)});
    }
    if (body.action === "export" || body.action === "environment") {
      const session = readUpgradeSession(upgradeId(body.id));
      const selection = await verifiedPublicSelection(
        session.plan.selected.filter((c) => !c.regressionId),
        session.plan.input.pack.scope?.lineageId,
      );
      if (selection && body.action==="environment") {
        return Response.json({ environment:frozenEnvironment(readUpgrade(session.id),selection.fingerprint),recipe:selection });
      }
      if (selection) return Response.json({ recipe: selection });
    }
    return new Response(null, { status: 400 });
  } catch (error) {
    return Response.json(
      { error: "Check the selection and installed dataset versions." },
      { status: error instanceof OperatorAuthorizationError ? 403 : 409 },
    );
  }
}
