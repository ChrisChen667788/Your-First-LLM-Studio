import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "fs";
import path from "path";
import {
  deleteKnowledgeDocument,
  getKnowledgeBaseSnapshot,
  listKnowledgeChunks,
  upsertKnowledgeDocument,
  upsertKnowledgeDocuments,
  previewKnowledgeReindex,
  applyKnowledgeReindex,
  rollbackKnowledgeReindex,
} from "@/lib/agent/retrieval-store";
import { appendExperimentEvent } from "@/features/experiments/timeline-service";
import { resolveRetrievalDataset, retrievalErrorStatus } from "@/features/retrieval/dataset-access";
import type { KnowledgeFormat } from "@/lib/agent/knowledge-parser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMPORTABLE_EXTENSIONS = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".csv",
  ".rst",
  ".json",
  ".yaml",
  ".yml",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py"
]);

function collectImportFiles(inputPath: string, recursive: boolean) {
  const stats = statSync(inputPath);
  if (stats.isFile()) {
    return IMPORTABLE_EXTENSIONS.has(path.extname(inputPath).toLowerCase()) ? [inputPath] : [];
  }
  if (!stats.isDirectory()) return [];

  const queue = [inputPath];
  const files: string[] = [];
  while (queue.length) {
    const current = queue.shift()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const nextPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (recursive) {
          queue.push(nextPath);
        }
        continue;
      }
      if (IMPORTABLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(nextPath);
      }
    }
  }
  return files.sort((left, right) => left.localeCompare(right));
}

function inspectImportPath(inputPath: string, recursive: boolean) {
  const stats = statSync(inputPath);
  const normalizedPath = path.resolve(inputPath);

  if (stats.isFile()) {
    const importable = IMPORTABLE_EXTENSIONS.has(path.extname(normalizedPath).toLowerCase());
    return {
      path: normalizedPath,
      kind: "file" as const,
      recursive: false,
      totalFiles: 1,
      importableCount: importable ? 1 : 0,
      skippedCount: importable ? 0 : 1,
      previewFiles: importable ? [normalizedPath] : []
    };
  }

  if (!stats.isDirectory()) {
    return {
      path: normalizedPath,
      kind: "other" as const,
      recursive,
      totalFiles: 0,
      importableCount: 0,
      skippedCount: 0,
      previewFiles: []
    };
  }

  const queue = [normalizedPath];
  const importableFiles: string[] = [];
  let totalFiles = 0;
  let skippedCount = 0;

  while (queue.length) {
    const current = queue.shift()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const nextPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (recursive) {
          queue.push(nextPath);
        }
        continue;
      }
      if (!entry.isFile()) continue;
      totalFiles += 1;
      if (IMPORTABLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        importableFiles.push(nextPath);
      } else {
        skippedCount += 1;
      }
    }
  }

  importableFiles.sort((left, right) => left.localeCompare(right));
  return {
    path: normalizedPath,
    kind: "directory" as const,
    recursive,
    totalFiles,
    importableCount: importableFiles.length,
    skippedCount,
    previewFiles: importableFiles.slice(0, 6)
  };
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const datasetId = resolveRetrievalDataset(request, "read");
    const documentId = searchParams.get("documentId") || undefined;
    const snapshot = getKnowledgeBaseSnapshot(datasetId);
    const workspaceRoot = process.cwd();

    return NextResponse.json({
      ok: true,
      ...snapshot,
      chunks: documentId ? listKnowledgeChunks(documentId, datasetId) : [],
      ...(datasetId === "default" ? {
        workspaceRoot,
        recommendedImportPaths: [path.join(workspaceRoot, "docs"), workspaceRoot],
      } : {}),
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Knowledge read failed." },
      { status: retrievalErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      datasetId?: string;
      action?: "reindex-preview" | "reindex-apply" | "reindex-rollback";
      expectedRevision: number;
      expectedStateDigest: string;
      previewDigest: string;
      rollbackId: string;
      format?: KnowledgeFormat;
      importMode?: "path" | "path-probe";
      path?: string;
      recursive?: boolean;
      id?: string;
      title?: string;
      source?: string;
      tags?: string[] | string;
      content?: string;
    };
    const datasetId = resolveRetrievalDataset(request, "index", body.datasetId);
    if (body.action) {
      if (body.action === "reindex-preview") {
        return NextResponse.json({ ok: true, preview: previewKnowledgeReindex(datasetId) });
      }
      const fence = { datasetId, expectedRevision: body.expectedRevision, expectedStateDigest: body.expectedStateDigest };
      if (body.action === "reindex-apply") {
        return NextResponse.json({ ok: true, indexState: applyKnowledgeReindex({ ...fence, previewDigest: body.previewDigest }) });
      }
      if (body.action === "reindex-rollback") {
        return NextResponse.json({ ok: true, indexState: rollbackKnowledgeReindex({ ...fence, rollbackId: body.rollbackId }) });
      }
      throw new Error("Unsupported retrieval action.");
    }

    const normalizedTags = Array.isArray(body.tags)
      ? body.tags
      : typeof body.tags === "string"
        ? body.tags.split(",").map((tag) => tag.trim()).filter(Boolean)
        : [];

    if (body.importMode === "path" || body.importMode === "path-probe") {
      resolveRetrievalDataset(request, "operator", body.datasetId);
      const importPath = typeof body.path === "string" ? body.path.trim() : "";
      if (!importPath) {
        throw new Error("path is required.");
      }
      if (!existsSync(importPath)) {
        throw new Error(`Path not found: ${importPath}`);
      }

      const inspection = inspectImportPath(importPath, body.recursive !== false);
      if (body.importMode === "path-probe") {
        return NextResponse.json({
          ok: true,
          inspection,
          supportedExtensions: [...IMPORTABLE_EXTENSIONS].sort()
        });
      }

      const files = collectImportFiles(importPath, body.recursive !== false);
      if (!files.length) {
        throw new Error("No importable files found in the specified path.");
      }

      const inputs = files.map((filePath) => {
        const content = readFileSync(filePath, "utf8");
        return {
          title: path.basename(filePath),
          source: filePath,
          tags: normalizedTags,
          content
        };
      });
      const imported = upsertKnowledgeDocuments(inputs, datasetId).documents;

      const importId = `retrieval-import-${crypto.randomUUID()}`;
      recordRetrievalEvent(datasetId, {
        kind: "retrieval",
        status: "completed",
        title: "Knowledge path imported",
        summary: `${imported.length} document${imported.length === 1 ? "" : "s"} indexed from ${inspection.kind}`,
        relatedId: importId,
        artifacts: [
          {
            kind: inspection.kind === "directory" ? "directory" : "file",
            role: "input",
            label: "Import source",
            uri: inspection.path,
          },
        ],
        links: imported.slice(0, 12).map((document) => ({
          relation: "produced" as const,
          entityType: "document" as const,
          id: document.id,
          label: document.title,
        })),
        metadata: {
          importedCount: imported.length,
          recursive: inspection.recursive,
          sourceKind: inspection.kind,
        },
      });

      return NextResponse.json({
        ok: true,
        importedCount: imported.length,
        importedDocuments: imported,
        datasetId,
        inspection,
        supportedExtensions: [...IMPORTABLE_EXTENSIONS].sort()
      });
    }

    const result = upsertKnowledgeDocument({
      id: body.id,
      title: typeof body.title === "string" ? body.title : "",
      source: typeof body.source === "string" ? body.source : "",
      tags: normalizedTags,
      content: typeof body.content === "string" ? body.content : "",
      format: body.format,
    }, datasetId);

    recordRetrievalEvent(datasetId, {
      kind: "retrieval",
      status: "saved",
      title: "Knowledge document indexed",
      summary: `${result.document.title} · ${result.document.chunkCount} chunks`,
      relatedId: result.document.id,
      artifacts: result.document.source
        ? [
            {
              kind: /^https?:\/\//i.test(result.document.source) ? "url" : "file",
              role: "input",
              label: result.document.title,
              uri: result.document.source,
            },
          ]
        : undefined,
      links: [
        {
          relation: "produced",
          entityType: "document",
          id: result.document.id,
          label: result.document.title,
        },
      ],
      metadata: {
        chunkCount: result.document.chunkCount,
        characterCount: result.document.charCount,
      },
    });

    return NextResponse.json({
      ok: true,
      document: result.document,
      stats: result.stats,
      indexState: result.indexState,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save knowledge document." },
      { status: retrievalErrorStatus(error) }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const datasetId = resolveRetrievalDataset(request, "index");
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "id is required." }, { status: 400 });
    }

    const deleted = deleteKnowledgeDocument(id, datasetId);
    if (!deleted) {
      return NextResponse.json({ error: "Document not found." }, { status: 404 });
    }

    recordRetrievalEvent(datasetId, {
      kind: "retrieval",
      status: "cancelled",
      title: "Knowledge document removed",
      summary: `Removed document ${id} from the retrieval index.`,
      relatedId: id,
      links: [
        { relation: "source", entityType: "document", id },
      ],
    });

    return NextResponse.json({
      ok: true,
      id
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Knowledge deletion failed." },
      { status: retrievalErrorStatus(error) });
  }
}

function recordRetrievalEvent(datasetId: string, event: Parameters<typeof appendExperimentEvent>[0]) {
  // The shared timeline has no dataset ACL. Named-dataset details stay scoped.
  if (datasetId !== "default") return;
  try { appendExperimentEvent(event); } catch {
    // The corpus commit is authoritative; a secondary timeline failure cannot undo it.
  }
}
