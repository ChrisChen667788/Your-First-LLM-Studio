import { publicInstruction } from "./public-instructions";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { publicSource, publicSubjects, type PublicShard } from "./public-catalog";
import { parseUpgradePack, type UpgradePoolCase } from "./upgrade-planner";
import type { ChoiceRule } from "@/lib/agent/types";

type FileRef = { shard: PublicShard; path: string };
type Options = { count: number; seed: string; subject?: string };
type Question = {
  key: string;
  group: string;
  subject: string;
  passage: string;
  question: string;
  choices: string[];
  answer: ChoiceRule["answer"];
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);
const csvHeader = ["", "Question", "A", "B", "C", "D", "Answer", "Subject"];

// Only the three known mislabeled subjects in the pinned upstream files.
const subjectCorrections = new Map([
  ["mmmlu-sw:college_mathematics_test.csv_sw-KE.csv", "college_mathematics"],
  ["mmmlu-sw:security_studies_test-sw-KE.csv", "security_studies"],
  ["mmmlu-yo:college_mathematics_test.csv_YO-NG.csv", "college_mathematics"],
]);

// Accept escaped quotes, quoted line breaks and CRLF. Unclosed or misplaced
// quotes must fail the shard, never shift the next question into this one.
export async function* csvRecords(lines: AsyncIterable<string>) {
  let fields: string[] = [],
    value = "",
    quoted = false,
    closed = false,
    first = true;
  for await (let line of lines) {
    if (first) line = line.replace(/^\uFEFF/, "");
    first = false;
    if (quoted) value += "\n";
    if (!line && !quoted) continue;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (quoted) {
        if (char !== '"') value += char;
        else if (line[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (char === ",") {
        fields.push(value);
        value = "";
        closed = false;
      } else if (closed || (char === '"' && value)) throw new Error("Malformed CSV field.");
      else if (char === '"') quoted = true;
      else value += char;
    }
    if (quoted) continue;
    yield [...fields, value];
    fields = [];
    value = "";
    closed = false;
  }
  if (quoted) throw new Error("Incomplete CSV record.");
}

export async function* questions({ shard, path }: FileRef): AsyncGenerator<Question> {
  const stream = createReadStream(path);
  const h = createHash("sha256");
  // Digest the same bytes we parse. Verify both passes, including offline reads.
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  stream.on("data", (chunk) => h.update(chunk));
  try {
    if (shard.family === "mmmlu") {
      let header = true;
      for await (const cells of csvRecords(lines)) {
        if (header) {
          if (JSON.stringify(cells) !== JSON.stringify(csvHeader)) throw new Error("Unknown MMMLU columns.");
          header = false;
          continue;
        }
        const [id, question, a, b, c, d, letter, rawSubject] = cells;
        const subject = subjectCorrections.get(shard.id + ":" + rawSubject) ?? rawSubject;
        if (
          cells.length !== 8 ||
          !/^\d+$/.test(id) ||
          !publicSubjects.includes(subject) ||
          !/^[A-D]$/.test(letter)
        )
          throw new Error("Invalid MMMLU record.");
        const key = "mmmlu." + subject + "." + id;
        yield {
          key,
          group: key,
          subject,
          question,
          passage: "",
          choices: [a, b, c, d],
          answer: letter as ChoiceRule["answer"],
        };
      }
    } else {
      for await (const line of lines) {
        if (!line.trim()) continue;
        const r = JSON.parse(line.replace(/^\uFEFF/, ""));
        if (
          typeof r.link !== "string" ||
          !r.link ||
          !/^\d+$/.test(String(r.question_number)) ||
          !/^[1-4]$/.test(String(r.correct_answer_num)) ||
          shard.file !== "data/" + r.dialect + ".jsonl"
        )
          throw new Error("Invalid Belebele record.");
        const group = "belebele." + hash(r.link);
        yield {
          key: group + "." + r.question_number,
          group,
          subject: "reading",
          question: r.question,
          passage: r.flores_passage,
          choices: [r.mc_answer1, r.mc_answer2, r.mc_answer3, r.mc_answer4],
          answer: "ABCD"[Number(r.correct_answer_num) - 1] as ChoiceRule["answer"],
        };
      }
    }
    if (stream.bytesRead !== shard.bytes || h.digest("hex") !== shard.sha256)
      throw new Error("Shard changed during sampling.");
  } finally {
    lines.close();
    stream.destroy();
  }
}

type IndexRow = Pick<Question, "key" | "group" | "subject" | "answer">;
export async function indexShard(file: FileRef) {
  const items = new Map<string, IndexRow>();
  const rejected = new Set<string>();
  for await (const row of questions(file)) {
    const { key, group, subject, answer } = row;
    if (items.has(key) || rejected.has(key)) throw new Error("Duplicate question key.");
    const required = [row.question, ...row.choices];
    if (file.shard.family === "belebele") required.push(row.passage);
    if (required.some((x) => typeof x !== "string" || !x.trim())) rejected.add(key);
    else items.set(key, { key, group, subject, answer });
  }
  if (items.size + rejected.size !== file.shard.rows || rejected.size !== (file.shard.invalid ?? 0))
    throw new Error("Unexpected number of records.");
  return { items, rejected };
}

export function alignPublicItems(indices: Awaited<ReturnType<typeof indexShard>>[], subject?: string) {
  const pool: IndexRow[] = [];
  let incomplete = 0,
    conflicts = 0,
    missing = 0;
  const keys = new Set(indices.flatMap((index) => [...index.items.keys(), ...index.rejected]));
  for (const key of keys) {
    const items = indices.flatMap((i) => i.items.get(key) ?? []);
    if (subject && (items[0]?.subject ?? key.split(".")[1]) !== subject) continue;
    if (indices.some((index) => index.rejected.has(key))) incomplete++;
    else if (items.length !== indices.length) missing++;
    else if (items.some((i) => i.answer !== items[0].answer)) conflicts++;
    else pool.push(items[0]);
  }
  return { pool, incomplete, conflicts, missing };
}

// Make the first pass over independent passages before selecting a second
// question from any passage. Order is independent of locale, file and row order.
export function drawPublicItems(pool: IndexRow[], count: number, seed: string) {
  const ranked = pool.map((row) => ({ row, rank: hash(JSON.stringify([seed, row.key])) }));
  ranked.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
  const used = new Set<string>();
  const first: string[] = [],
    extra: string[] = [];
  for (const { row } of ranked) {
    if (used.has(row.group)) extra.push(row.key);
    else {
      first.push(row.key);
      used.add(row.group);
    }
  }
  if (count > pool.length) throw new Error("Sample exceeds the available matched questions.");
  return [...first, ...extra].slice(0, count);
}

export function publicTask(shard: PublicShard, q: Question): UpgradePoolCase {
  return {
    caseId: shard.id + ":" + q.key,
    sourceGroupId: q.group,
    scenario: shard.family === "belebele" ? "Belebele" : "MMMLU",
    stratum: shard.locale + " · " + q.subject,
    source: publicSource(shard),
    prompt: [
      q.passage,
      q.question,
      ...q.choices.map((text, i) => "ABCD"[i] + ". " + text),
      publicInstruction(shard.locale),
    ]
      .filter(Boolean)
      .join("\n")
      .trim(),
    choiceRule: {
      version: "choice-v1",
      answer: q.answer,
      locale: shard.locale,
      itemKey: q.key,
      shardId: shard.id,
    },
    previousRun: { holdout: false },
    critical: false,
  };
}
// The route verifies each complete file before entry, and questions() hashes
// the actual parser stream on every draw. Retain only the last two validated
// item indexes, never task text or an operator's selection.
const recent = new Map<string, Awaited<ReturnType<typeof indexShard>>>();
async function checkedIndex(ref: FileRef) {
  const s = ref.shard;
  const key = JSON.stringify([s.id, s.file, s.revision, s.sha256, s.bytes, s.rows, s.invalid]);
  const hit = recent.get(key);
  if (hit) return hit;
  const index = await indexShard(ref);
  recent.set(key, index);
  if (recent.size > 2) recent.delete(recent.keys().next().value!);
  return index;
}
export async function samplePublicPacks(files: FileRef[], options: Options, verified = false) {
  const { count, seed, subject } = options;
  if (
    !files.length ||
    files.length > 2 ||
    new Set(files.map((f) => f.shard.id)).size !== files.length ||
    files.some((f) => f.shard.family !== files[0].shard.family) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    !seed.trim() ||
    seed.length > 80 ||
    (subject && (!publicSubjects.includes(subject) || files[0].shard.family !== "mmmlu"))
  )
    throw new Error("Invalid sampling request.");
  const indices = await Promise.all(files.map(verified ? checkedIndex : indexShard));
  const { pool, incomplete, conflicts, missing } = alignPublicItems(indices, subject);
  const keys = drawPublicItems(pool, count, seed);
  const wanted = new Set(keys);
  const variants = await Promise.all(
    files.map(async (file) => {
      const cases = new Map<string, UpgradePoolCase>();
      for await (const q of questions(file))
        if (wanted.has(q.key)) cases.set(q.key, publicTask(file.shard, q));
      return cases;
    }),
  );
  const label =
    (files[0].shard.family === "belebele" ? "Belebele" : "MMMLU") +
    " · " +
    files.map((f) => f.shard.name).join(" + ") +
    (subject ? " · " + subject : "");
  const pack = parseUpgradePack({
    label,
    sourcePackId:
      "choice-v1:" +
      files.map((f) => f.shard.id).join("+") +
      ":" +
      hash(JSON.stringify([subject ?? "", seed, count])),
    cases: keys.flatMap((key) => variants.map((v) => v.get(key))),
  });
  return { ...pack, sampling: { available: pool.length, incomplete, conflicts, missing } };
}
