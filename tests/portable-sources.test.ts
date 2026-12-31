import test from "node:test";
import assert from "node:assert/strict";
import {
  describeFile,
  recommend,
  preferred,
  remember,
  revise,
  delta,
  fileCounts,
} from "@/features/benchmark/portable-sources";
import { pairMaterial, readMaterial } from "@/features/benchmark/portable-intake";
import { mappingBasis, saveMapping, readMapping, reviewLines } from "@/features/benchmark/portable-intake-map";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
const lines = (...data: unknown[]) => data.map((x) => JSON.stringify(x)).join("\n");
const planFor = (batch: string, names = ["Alpha", "Beta"]) =>
  createPortablePlan(
    {
      scenario: "Private",
      at: null,
      draft: null,
      tasks: names.map((prompt) => ({
        source: "Hidden",
        prompt,
        critical: true,
        exact: true,
        fields: [{ key: "id", type: "number" as const, value: "2" }],
      })),
    },
    [1, 2],
    "en",
    batch,
  );
const plan = planFor("private1");
const freeze = (p = plan) => freezeScope(p, [], makeBudget(p, [1, 2], "both"), 4, [], "2026-02-01T00:00:00.000Z");
const make = (p = plan) => [
  lines(...p.tasks.map((t) => ({ custom_id: t.id, prompt: t.prompt }))),
  lines(...p.tasks.map((t) => ({ custom_id: t.id, status: "complete", output: t.expected }))),
];
const file = (s: string) => new File([s], "same-name.jsonl");
async function inspect(parts: string[], p = plan) {
  const files = (await readMaterial(parts.map(file), () => true))!;
  const scope = await freeze(p),
    items = (await pairMaterial(p, scope, "B", files, "pair"))!;
  const basis = await mappingBasis(p, scope, "pair", files, items);
  return { items, files, scope, basis };
}
test("01-03 · explicit dispatch only, ambiguous documents expose both routes and examples stay out of scores", async () => {
  const brief = (s: string) => describeFile(s, plan.batch);
  assert.deepEqual(
    [" ", "a line", lines({ output: "{}" }), make()[0], "{not json"].map((s) => brief(s).kind),
    ["empty", "text", "one", "many", "broken"],
  );
  assert.deepEqual(recommend([brief(lines({ output: "answer", total_duration: 90 }))]).sort(), [
    "duration",
    "raw",
    "request",
  ]);
  assert.deepEqual(recommend([brief(lines({ results: { results: [], version: 3 }, padding: "x".repeat(15000) }))]), [
    "assertions",
  ]);
  assert.deepEqual(recommend(make().map(brief)), ["pair", "request"]);
  assert.ok((await inspect([lines({ custom_id: "studio-example-only", output: "4" })])).items[0].problem);
});
test("04-05 · no identifiers from filenames, no preference beyond an entry type, safe under denied storage", () => {
  const brief = describeFile(
    lines({ custom_id: "a", prompt: "q" }, { prompt: "q2" }, { output: "A", request_id: "a", custom_id: "b" }),
    "batch",
  );
  assert.deepEqual(brief.missing, [2, 3]);
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
  assert.equal(preferred(storage), "auto");
  remember("pair", storage);
  assert.equal(preferred(storage), "pair");
  assert.deepEqual([...data.values()], ["pair"]);
  remember("auto", storage);
  assert.equal(data.size, 0);
  assert.equal(
    preferred({
      getItem: () => {
        throw Error();
      },
    }),
    "auto",
  );
});
test("06-10 · isolate a foreign source, replace it without re-reading peers and remove one copy by original number", async () => {
  const [a, b] = make(),
    wrong = lines({ custom_id: plan.tasks[0].id, batch_id: "other", prompt: "Alpha" });
  const { items, files, scope } = await inspect([a, wrong, b]);
  assert.equal(items[0].problem, "batch");
  const info = describeFile(wrong, plan.batch);
  assert.equal(info.other, true);
  assert.deepEqual(fileCounts(files[1], items, info), { ok: 0, bad: 1 });
  const fixed = (await revise(files, 2, file(a), () => true))!;
  assert.equal(fixed[0], files[0]);
  assert.equal(fixed[2], files[2]);
  const after = (await pairMaterial(plan, scope, "B", fixed, "pair"))!;
  assert.equal(after[0].copies, 1);
  assert.deepEqual(delta(items, after), { added: 0, lost: 1, conflict: 0, same: 2 });
  const rest = (await revise(fixed, 1, undefined, () => true))!;
  const reduced = (await pairMaterial(plan, scope, "B", rest, "pair"))!;
  assert.deepEqual(reduced[0].source, ["2.1", "3.1"]);
  assert.equal(reduced[0].copies, 0);
  const missing = (await pairMaterial(plan, scope, "B", [rest[0]], "pair"))!;
  assert.equal(delta(reduced, missing).lost, 2);
  assert.equal(delta(missing, reduced).added, 2);
  assert.equal(delta(reduced, [{ ...reduced[0], reply: "new" }, reduced[1]]).conflict, 1);
});
test("31-35 · transfer across different batch IDs and positions only when the input has one unique match", async () => {
  const { basis, items } = await inspect(make());
  const raw = saveMapping(basis, reviewLines(plan, [1, 2], items, {}, []));
  assert.doesNotMatch(raw, /Alpha|Beta|private1|Hidden|output|model/);
  const other = planFor("another1", ["Beta", "Alpha"]),
    next = await inspect(make(other), other);
  const proposal = readMapping(raw, next.basis, [1, 2]);
  assert.equal(proposal.exact, false);
  assert.deepEqual(proposal.choices, { "id:another1-1": 1, "id:another1-2": 2 });
  assert.deepEqual(readMapping(raw, next.basis, [2]).choices, { "id:another1-2": 2 });
  const sameTitle = planFor(plan.batch, ["Different", "Beta"]),
    newFile = await inspect(make(sameTitle), sameTitle);
  assert.equal(readMapping(raw, newFile.basis, [1, 2]).missed, 1);
  const duplicate = planFor("another2"),
    first = duplicate.tasks[0];
  const both = await inspect(
    [
      lines(...[first.id, "external"].map((custom_id) => ({ custom_id, prompt: first.prompt }))),
      lines(...[first.id, "external"].map((custom_id) => ({ custom_id, status: "complete", output: first.expected }))),
    ],
    duplicate,
  );
  const result = readMapping(raw, both.basis, [1, 2]);
  assert.deepEqual(result.choices, {});
  assert.equal(result.ambiguous.length, 2);
  const old = JSON.parse(raw);
  old.format = "studio.input-map.v1";
  for (const value of old.links) delete value.match;
  assert.equal(readMapping(JSON.stringify(old), basis, [1, 2]).exact, true);
  assert.throws(() => readMapping(JSON.stringify(old), next.basis, [1, 2]));
});
test("47 · opaque IDs and cancelled replacement do not cross update boundaries", async () => {
  const { files } = await inspect(make());
  let current = true;
  const operation = revise(files, 2, file("huge".repeat(15000)), () => current);
  current = false;
  assert.equal(await operation, undefined);
  const bad = await inspect([lines({ custom_id: plan.tasks[0].id, request_id: "other", output: "{}" })]);
  assert.equal(bad.items[0].problem, "invalid");
});
