import { drawKnowledge } from "./public-draw";
import { publicInstruction } from "./public-instructions";
import { hash as digest } from "node:crypto";
import { publicLines, type Span } from "./public-lines";
import { publicSource, publicSubjects, type PublicShard } from "./public-catalog";
import { parseUpgradePack, type UpgradePoolCase } from "./upgrade-planner";
import type { ChoiceRule } from "@/lib/agent/types";

type FileRef = { shard: PublicShard; path: string };
type Options = {
  count: number;
  seed: string;
  subject?: string;
  strategy?: "balanced";
  expectedDraw?: string;
};
export type DrawSummary = {
  draw: string;
  items: number;
  tasks: number;
  sources: number;
  eligibleSubjects: number;
  subjects: { id: string; count: number }[];
};
export class DrawChangedError extends Error {}

type Question = {
  key: string;
  group: string;
  subject: string;
  passage: string;
  question: string;
  choices: string[];
  answer: ChoiceRule["answer"];
};
const hash = (value: string) => digest("sha256", value, "hex").slice(0, 32);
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

export async function* questions(
  { shard, path }: FileRef,
  capture?: Map<string, Span>,
  spans?: Span[],
): AsyncGenerator<Question> {
  const cursor = { end: 0 };
  const lines = publicLines(path, shard, cursor, spans);
  let start = 0;
  const record = (key: string) => {
    capture?.set(key, [start, cursor.end]);
    start = cursor.end;
  };
  if (shard.family === "mmmlu") {
    let header = !spans;
    for await (const cells of csvRecords(lines)) {
      if (header) {
        if (JSON.stringify(cells) !== JSON.stringify(csvHeader)) throw new Error("Unknown MMMLU columns.");
        header = false;
        start = cursor.end;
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
      record(key);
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
      const key = group + "." + r.question_number;
      record(key);
      yield {
        key,
        group,
        subject: "reading",
        question: r.question,
        passage: r.flores_passage,
        choices: [r.mc_answer1, r.mc_answer2, r.mc_answer3, r.mc_answer4],
        answer: "ABCD"[Number(r.correct_answer_num) - 1] as ChoiceRule["answer"],
      };
    }
  }
}

type IndexRow = Pick<Question, "key" | "group" | "subject" | "answer">;
export async function indexShard(file: FileRef) {
  const items = new Map<string, IndexRow>();
  const rejected = new Set<string>();
  const ranges = new Map<string, Span>();
  for await (const row of questions(file, ranges)) {
    const { key, group, subject, answer } = row;
    if (items.has(key) || rejected.has(key)) throw new Error("Duplicate question key.");
    const required = [row.question, ...row.choices];
    if (file.shard.family === "belebele") required.push(row.passage);
    if (required.some((x) => typeof x !== "string" || !x.trim())) rejected.add(key);
    else items.set(key, { key, group, subject, answer });
  }
  if (items.size + rejected.size !== file.shard.rows || rejected.size !== (file.shard.invalid ?? 0))
    throw new Error("Unexpected number of records.");
  return { items, rejected, ranges };
}

type Count = "available" | "incomplete" | "conflicts" | "missing";
export type PublicCoverage = {
  all: Record<Count, number> & { sources: number };
  subjects: Record<string, Record<Count, number> & { sources: number }>;
};

export function alignPublicItems(
  indices: Awaited<ReturnType<typeof indexShard>>[],
  subject?: string,
  classify?: (subject: string, result: Count) => void,
) {
  const pool: IndexRow[] = [];
  let incomplete = 0,
    conflicts = 0,
    missing = 0;
  const keys = new Set<string>();
  for (const index of indices) {
    for (const key of index.items.keys()) keys.add(key);
    for (const key of index.rejected) keys.add(key);
  }
  for (const key of keys) {
    const items: IndexRow[] = [];
    for (const index of indices) {
      const row = index.items.get(key);
      if (row) items.push(row);
    }
    const topic = items[0]?.subject ?? (key.startsWith("mmmlu.") ? key.split(".")[1] : "reading");
    if (subject && topic !== subject) continue;
    let reason: Count;
    if (indices.some((index) => index.rejected.has(key))) {
      incomplete++;
      reason = "incomplete";
    } else if (items.length !== indices.length) {
      missing++;
      reason = "missing";
    } else if (items.some((i) => i.answer !== items[0].answer)) {
      conflicts++;
      reason = "conflicts";
    } else {
      pool.push(items[0]);
      reason = "available";
    }
    classify?.(topic, reason);
  }
  return { pool, incomplete, conflicts, missing };
}

// Make the first pass over independent passages before selecting a second
// question from any passage. Order is independent of locale, file and row order.
export function drawPublicItems(pool: IndexRow[], count: number, seed: string, balanced = false) {
  if (!Number.isInteger(count) || count < 1 || count > pool.length)
    throw new Error("Sample exceeds the available matched questions.");
  if (pool.every(row => row.group === row.key)) return drawKnowledge(pool, count, seed, balanced);
  if (balanced) throw new Error("Unsupported sampling strategy.");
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
// Called after withPublicFiles validates both pinned files. Never include labels,
// prompts, or operator data in the coverage response.
export async function publicCoverage(files: FileRef[]): Promise<PublicCoverage> {
  if (
    !files.length ||
    files.length > 2 ||
    new Set(files.map((f) => f.shard.id)).size !== files.length ||
    files.some((f) => f.shard.family !== files[0].shard.family)
  )
    throw new Error("Invalid coverage request.");
  const indices = await Promise.all(files.map(checkedIndex));
  const subjects: PublicCoverage["subjects"] = {};
  if (files[0].shard.family === "mmmlu") {
    for (const name of publicSubjects)
      subjects[name] = { available: 0, sources: 0, incomplete: 0, conflicts: 0, missing: 0 };
  }
  const { pool, incomplete, conflicts, missing } = alignPublicItems(indices, undefined, (subject, reason) => {
    if (subjects[subject]) {
      subjects[subject][reason]++;
      // MMMLU has one source key per item. Belebele passages can contain several questions.
      if (reason === "available") subjects[subject].sources++;
    }
  });
  return {
    all: {
      available: pool.length,
      sources: new Set(pool.map((row) => row.group)).size,
      incomplete,
      conflicts,
      missing,
    },
    subjects,
  };
}

export async function* selectedQuestions(
  file: FileRef,
  keys: string[],
  index?: Awaited<ReturnType<typeof indexShard>>,
) {
  const source = index ?? (await checkedIndex(file));
  const wanted = new Set(keys);
  const spans = keys
    .map((key) => {
      const range = source.ranges.get(key);
      if (!source.items.has(key) || !range) throw new Error("Missing public question.");
      return range;
    })
    .sort((a, b) => a[0] - b[0]);
  for await (const row of questions(file, undefined, spans)) {
    if (!wanted.delete(row.key)) throw new Error("Unexpected public question.");
    yield row;
  }
  if (wanted.size) throw new Error("Missing public question.");
}

async function publicDraw(files: FileRef[], options: Options, verified: boolean) {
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
    (options.strategy !== undefined && (options.strategy !== "balanced" || !!subject || files[0].shard.family !== "mmmlu")) ||
    (subject && (!publicSubjects.includes(subject) || files[0].shard.family !== "mmmlu"))
  )
    throw new Error("Invalid sampling request.");
  const indices = await Promise.all(files.map(verified ? checkedIndex : indexShard));
  const { pool, incomplete, conflicts, missing } = alignPublicItems(indices, subject);
  const keys = drawPublicItems(pool, count, seed, options.strategy === "balanced");
  const draw = digest("sha256", JSON.stringify([
    "choice-v1", files.map(f => [f.shard.id, f.shard.sha256]), subject ?? "", options.strategy ?? "", seed, keys,
  ]), "hex");
  if (options.expectedDraw !== undefined && draw !== options.expectedDraw) throw new DrawChangedError();
  return { indices, keys, draw, pool, sampling: { available: pool.length, incomplete, conflicts, missing } };
}

// Counts and an opaque order binding only. No prompts, answer labels, source
// keys, file paths or free-form seed leave this endpoint.
export async function previewPublicDraw(files: FileRef[], options: Options, verified = false): Promise<DrawSummary> {
  const { indices, keys, draw, pool } = await publicDraw(files, options, verified);
  const sources = new Set<string>();
  const counts = new Map<string, number>();
  const knowledge = files[0].shard.family === "mmmlu";
  for (const key of keys) {
    const row = indices[0].items.get(key)!;
    sources.add(row.group);
    if (knowledge) counts.set(row.subject, (counts.get(row.subject) ?? 0) + 1);
  }
  return {
    draw,
    items: keys.length,
    tasks: keys.length * files.length,
    sources: sources.size,
    eligibleSubjects: knowledge ? new Set(pool.map(r => r.subject)).size : 0,
    subjects: publicSubjects.filter(id => counts.has(id)).map(id => ({ id, count: counts.get(id)! })),
  };
}

export async function samplePublicPacks(files: FileRef[], options: Options, verified = false) {
  const { seed, count, subject, strategy } = options;
  const { indices, keys, sampling } = await publicDraw(files, options, verified);
  const variants = await Promise.all(
    files.map(async (file, i) => {
      const cases = new Map<string, UpgradePoolCase>();
      for await (const q of selectedQuestions(file, keys, indices[i]))
        cases.set(q.key, publicTask(file.shard, q));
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
      hash(JSON.stringify(strategy ? [subject ?? "", seed, count, strategy] : [subject ?? "", seed, count])),
    cases: keys.flatMap((key) => variants.map((v) => v.get(key))),
  });
  return { ...pack, sampling };
}
