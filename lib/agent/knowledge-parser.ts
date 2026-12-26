import { parse } from "@/features/retrieval/vendor/csv-parse/csv-parse-sync.cjs";
import type { AgentKnowledgeDocument } from "@/lib/agent/types";

export const PARSER_REVISIONS = {
  text: "structured-text-v1",
  csv: "csv-parse-6.1.0-rows-v1",
} as const;
export type KnowledgeFormat = keyof typeof PARSER_REVISIONS;
export type KnowledgeDocument = AgentKnowledgeDocument & {
  datasetId?: string;
  format?: KnowledgeFormat;
  parserRevision?: string;
};
export type KnowledgeChunkRecord = {
  id: string;
  documentId: string;
  datasetId?: string;
  title: string;
  source?: string;
  tags: string[];
  sectionPath: string[];
  order: number;
  content: string;
  charCount: number;
  tokenEstimate: number;
  parserRevision?: string;
  table?: { headers: string[]; cells: string[]; row: number };
};
type StructuredBlock = { sectionPath: string[]; content: string };
const CHUNK_TARGET_CHARS = 720;
const CHUNK_OVERLAP_CHARS = 160;

export function knowledgeFormat(document: Pick<KnowledgeDocument, "format" | "title" | "source">): KnowledgeFormat {
  if (document.format !== undefined && document.format !== "csv" && document.format !== "text") {
    throw new Error("Unsupported knowledge format.");
  }
  return document.format ?? (/\.csv(?:[?#]|$)/i.test(document.source || document.title) ? "csv" : "text");
}

function normalizeContent(content: string) {
  return content.replace(/\r\n/g, "\n").replace(/\u0000/g, "").trim();
}

function pushHeading(stack: string[], level: number, title: string) {
  const next = stack.slice(0, Math.max(0, level - 1));
  next[level - 1] = title;
  return next;
}

function extractStructuredBlocks(content: string) {
  const normalized = normalizeContent(content);
  if (!normalized) return [] as StructuredBlock[];

  const lines = normalized.split("\n");
  const blocks: StructuredBlock[] = [];
  let headingStack: string[] = [];
  let paragraphLines: string[] = [];

  function flushParagraph() {
    const text = paragraphLines.join("\n").trim();
    if (!text) {
      paragraphLines = [];
      return;
    }
    blocks.push({
      sectionPath: [...headingStack],
      content: text
    });
    paragraphLines = [];
  }

  for (const line of lines) {
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      if (title) {
        headingStack = pushHeading(headingStack, level, title);
      }
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      continue;
    }

    paragraphLines.push(line);
  }
  flushParagraph();

  if (!blocks.length) {
    return [{ sectionPath: [], content: normalized }];
  }
  return blocks;
}

function chunkStructuredBlocks(blocks: StructuredBlock[]) {
  const chunks: Array<{ sectionPath: string[]; content: string }> = [];
  let currentBlocks: StructuredBlock[] = [];
  let currentChars = 0;

  const flushChunk = () => {
    if (!currentBlocks.length) return;
    const content = currentBlocks.map((block) => block.content).join("\n\n").trim();
    if (!content) {
      currentBlocks = [];
      currentChars = 0;
      return;
    }
    chunks.push({
      sectionPath: currentBlocks[0]?.sectionPath || [],
      content
    });

    const overlapBlocks: StructuredBlock[] = [];
    let overlapChars = 0;
    for (let index = currentBlocks.length - 1; index >= 0; index -= 1) {
      overlapBlocks.unshift(currentBlocks[index]);
      overlapChars += currentBlocks[index].content.length;
      if (overlapChars >= CHUNK_OVERLAP_CHARS) break;
    }
    currentBlocks = overlapBlocks;
    currentChars = overlapChars;
  };

  for (const block of blocks) {
    const blockChars = block.content.length + 2;
    if (currentBlocks.length && currentChars + blockChars > CHUNK_TARGET_CHARS) {
      flushChunk();
    }
    currentBlocks.push(block);
    currentChars += blockChars;
  }
  flushChunk();

  return chunks;
}


export function buildKnowledgeChunks(document: KnowledgeDocument): KnowledgeChunkRecord[] {
  const format = knowledgeFormat(document);
  let blocks: Array<StructuredBlock & { table?: KnowledgeChunkRecord["table"] }>;
  if (format === "csv") {
    const records = parse(document.content, {
      bom: true, cast: false, columns: false, trim: false,
      skip_empty_lines: false, max_record_size: 1_000_000,
    });
    if (!records.length) throw new Error("CSV has no records.");
    const [headers, ...rows] = records;
    // Positional arrays retain duplicate/empty headers and empty or zero-prefixed cells.
    blocks = (rows.length ? rows : [null]).map((cells, index) => ({
      sectionPath: [cells ? `Row ${index + 1}` : "Header"],
      content: JSON.stringify({ headers, cells: cells ?? [] }),
      table: { headers, cells: cells ?? [], row: cells ? index + 1 : 0 },
    }));
  } else {
    blocks = chunkStructuredBlocks(extractStructuredBlocks(document.content));
  }
  return blocks.map((chunk, index) => ({
    id: `${document.id}:chunk:${index + 1}`,
    documentId: document.id,
    datasetId: document.datasetId ?? "default",
    title: document.title,
    source: document.source,
    tags: document.tags,
    sectionPath: chunk.sectionPath,
    order: index + 1,
    content: chunk.content,
    charCount: chunk.content.length,
    tokenEstimate: Math.max(1, Math.ceil(chunk.content.length / 4)),
    parserRevision: PARSER_REVISIONS[format],
    ...(chunk.table ? { table: chunk.table } : {}),
  }));
}
