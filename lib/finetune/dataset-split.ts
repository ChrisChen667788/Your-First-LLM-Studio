import { createHash } from "node:crypto";

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Preserve the original order where possible. Never split a connected source/prompt group. */
export function splitFineTuneSources<T>(raw: string[], normalized: T[], validCount: number, testCount: number) {
  if (raw.length !== normalized.length || !raw.length) throw new Error("Invalid dataset rows");
  const parents = normalized.map((_, i) => i);
  const seen = new Map<string, number>();
  function root(i: number) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  const answers: string[] = [];
  const sourceIds: (string | null)[] = [];
  const normalize = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ").trim();
  let unlabelled = 0;
  raw.forEach((line, i) => {
    const record = JSON.parse(line);
    const row = normalized[i] as { prompt?: string; completion?: string; messages?: unknown[] };
    const prompt = typeof row.prompt === "string" ? normalize(row.prompt) : row.messages?.slice(0, -1).map(message => {
      const m = message as { role?: unknown; content?: unknown };
      return typeof m?.content === "string" ? [m.role, normalize(m.content)] : message;
    });
    const source = record.sourceGroupId ?? record.meta?.sourceGroupId;
    const keys = ["input:" + digest(prompt)];
    sourceIds.push(typeof source === "string" && source.trim() ? source.trim() : null);
    if (typeof source === "string" && source.trim()) keys.push("group:" + source.trim());
    else unlabelled++;
    for (const key of keys) {
      const prev = seen.get(key);
      if (prev !== undefined) parents[root(i)] = root(prev);
      seen.set(key, i);
    }
    answers.push(digest(row.completion ?? row.messages?.at(-1)));
  });
  const bySource = new Map<number, number[]>();
  normalized.forEach((_, i) => {
    const id = root(i);
    if (!bySource.has(id)) bySource.set(id, []);
    bySource.get(id)!.push(i);
  });
  const train: number[] = [], valid: number[] = [], test: number[] = [];
  const groups = [...bySource.values()];
  for (let i = groups.length - 1; i >= 0; i--) {
    const target = i > 0 && test.length < testCount ? test :
      i > 0 && valid.length < validCount ? valid : train;
    for (const index of groups[i]) target.push(index);
  }
  const rows = (keys: number[]) => keys.sort((a, b) => a - b).map(i => normalized[i]);
  return {
    train: rows(train), valid: rows(valid), test: rows(test),
    audit(mergedValidation: boolean) {
      const used = new Set((mergedValidation ? train.concat(valid) : train).map(i => answers[i]));
      return {
        sourceGroups: groups.length, unlabelled,
        uniqueAnswers: new Set(answers).size,
        validationAnswersSeen: mergedValidation ? 0 : valid.filter(i => used.has(answers[i])).length,
        testAnswersSeen: test.filter(i => used.has(answers[i])).length,
        contentDigest: digest({ normalized, sourceIds, groups, train, valid, test, mergedValidation }),
        mergedValidation,
      };
    },
  };
}
