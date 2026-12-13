import { createHash } from "node:crypto";
import { mkdirSync } from "fs";
import {
  readJsonFileDurably,
  updateJsonFileDurably,
} from "@/features/persistence/durable-json-file";
import { defaultBenchmarkPromptSets } from "@/lib/agent/benchmark-presets";
import { getPersonalCases, normalizePersonalCases } from "@/lib/agent/benchmark-personal-cases";
import { getLocalAgentDataDir, getLocalAgentDataPath } from "@/lib/agent/data-dir";
import type { AgentBenchmarkPromptSet } from "@/lib/agent/types";

const DATA_DIR = getLocalAgentDataDir();
const PROMPT_SET_FILE = getLocalAgentDataPath("benchmark-prompt-sets.json");

function ensureDataDir() {
  mkdirSync(DATA_DIR, { recursive: true });
}

function normalizePromptSet(input: AgentBenchmarkPromptSet): AgentBenchmarkPromptSet {
  return {
    id: input.id.trim(),
    label: input.label.trim(),
    description: input.description.trim(),
    prompts: input.personalCases
      ? input.personalCases.map((entry) => entry.prompt)
      : [...new Set(input.prompts.map((entry) => entry.trim()).filter(Boolean))],
    ...(input.fiveQuestionNotes && { fiveQuestionNotes: input.fiveQuestionNotes }),
    ...(input.personalCases && { personalCases: input.personalCases }),
  };
}

function buildSlug(label: string) {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "prompt-set";
}

function getInitialPromptSets() {
  return defaultBenchmarkPromptSets.map((entry) => ({ ...entry, prompts: [...entry.prompts] }));
}

function isActivePromptSet(entry: AgentBenchmarkPromptSet) {
  return Boolean(entry.id && entry.label && entry.prompts.length);
}

function mergePromptSets(userPromptSets: AgentBenchmarkPromptSet[]) {
  const merged = new Map<string, AgentBenchmarkPromptSet>();
  for (const entry of getInitialPromptSets()) {
    merged.set(entry.id, normalizePromptSet(entry));
  }
  for (const entry of userPromptSets.map((value) => normalizePromptSet(value))) {
    merged.set(entry.id, entry);
  }
  return [...merged.values()];
}

export function getBenchmarkPromptSetFilePath() {
  ensureDataDir();
  return PROMPT_SET_FILE;
}

export function readManagedBenchmarkPromptSets() {
  const payload = readJsonFileDurably(
    PROMPT_SET_FILE,
    getInitialPromptSets,
    Array.isArray,
  );
  const normalized = payload.map((entry) => normalizePromptSet(entry));
  const merged = mergePromptSets(normalized);
  if (JSON.stringify(merged) !== JSON.stringify(normalized)) {
    // Merge the latest file under its lock so a concurrent save is preserved.
    const latest = updateJsonFileDurably(PROMPT_SET_FILE, getInitialPromptSets, mergePromptSets, Array.isArray);
    return latest.filter(isActivePromptSet);
  }
  return merged.filter(isActivePromptSet);
}

export function getManagedBenchmarkPromptSet(id?: string | null) {
  if (!id) return null;
  return readManagedBenchmarkPromptSets().find((entry) => entry.id === id) || null;
}

type PromptSetFields = Omit<AgentBenchmarkPromptSet, "id" | "description" | "personalCases"> & {
  description?: string;
  personalCases?: unknown;
};

function preparePromptSet(input: PromptSetFields, id: string, current?: AgentBenchmarkPromptSet) {
  const { personalCases, ...fields } = input;
  const record = { ...fields, id, description: input.description || "" };
  if (personalCases !== undefined) {
    if (input.fiveQuestionNotes !== undefined) throw new Error("Provide either personalCases or fiveQuestionNotes.");
    const cases = normalizePersonalCases(input.prompts, personalCases);
    if (current?.fiveQuestionNotes) {
      const previous = normalizePersonalCases(current.prompts, getPersonalCases(current));
      if (JSON.stringify(cases) === JSON.stringify(previous)) {
        return normalizePromptSet({ ...record, fiveQuestionNotes: current.fiveQuestionNotes });
      }
    }
    return normalizePromptSet({ ...record, personalCases: cases });
  }
  if (current?.personalCases && input.fiveQuestionNotes) {
    throw new Error("Editing this task pack requires its personal case IDs.");
  }
  if ((current?.personalCases || current?.fiveQuestionNotes) && !input.fiveQuestionNotes) {
    if (JSON.stringify(input.prompts.map((prompt) => prompt.trim())) !== JSON.stringify(current.prompts)) {
      throw new Error("Editing personal questions requires their case metadata.");
    }
    return normalizePromptSet({ ...current, label: record.label, description: record.description });
  }
  return normalizePromptSet(record);
}

function questionContent(record: AgentBenchmarkPromptSet) {
  if (record.personalCases) return JSON.stringify(record.personalCases);
  return JSON.stringify([record.prompts, record.fiveQuestionNotes]);
}

function savePersonalVersion(
  rows: AgentBenchmarkPromptSet[],
  parentId: string | null,
  record: AgentBenchmarkPromptSet,
) {
  const content = questionContent(record);
  const digest = createHash("sha256").update(JSON.stringify([parentId, record.id, content])).digest("hex");
  const id = (record.personalCases ? "personal-" : "five-") + digest.slice(0, 32);
  const index = rows.findIndex((entry) => entry.id === id);
  if (index >= 0 && isActivePromptSet(rows[index])) {
    if (questionContent(rows[index]) !== content) throw new Error("Prompt set version ID is already in use.");
    return rows[index];
  }
  const version = { ...record, id };
  if (index === -1) rows.push(version);
  else rows[index] = version;
  return version;
}

export function createManagedBenchmarkPromptSet(input: PromptSetFields & { id?: string }) {
  const baseId = (input.id?.trim() || buildSlug(input.label)).slice(0, 64);
  const outcome: { value?: AgentBenchmarkPromptSet } = {};
  updateJsonFileDurably(PROMPT_SET_FILE, getInitialPromptSets, (stored) => {
    const rows = mergePromptSets(stored);
    if (input.personalCases !== undefined || input.fiveQuestionNotes) {
      const record = preparePromptSet(input, input.id?.trim() || input.label.trim());
      outcome.value = savePersonalVersion(rows, null, record);
      return rows;
    }
    let nextId = baseId;
    let counter = 2;
    while (rows.some((entry) => entry.id === nextId)) {
      const suffix = `-${counter}`;
      nextId = baseId.slice(0, 64 - suffix.length) + suffix;
      counter += 1;
    }
    const record = preparePromptSet(input, nextId);
    outcome.value = record;
    return [...rows, record];
  }, Array.isArray);
  if (!outcome.value) throw new Error("Benchmark prompt set creation did not complete.");
  return outcome.value;
}

export function updateManagedBenchmarkPromptSet(
  id: string,
  input: PromptSetFields
) {
  const outcome: { value?: AgentBenchmarkPromptSet | null } = {};
  updateJsonFileDurably(PROMPT_SET_FILE, getInitialPromptSets, (stored) => {
    const rows = mergePromptSets(stored);
    const index = rows.findIndex((entry) => entry.id === id && isActivePromptSet(entry));
    if (index === -1) { outcome.value = null; return rows; }
    const current = rows[index];
    const updated = preparePromptSet(input, id, current);
    if ((updated.personalCases || updated.fiveQuestionNotes) && questionContent(current) !== questionContent(updated)) {
      outcome.value = savePersonalVersion(rows, id, updated);
      return rows;
    }
    rows[index] = updated;
    outcome.value = updated;
    return rows;
  }, Array.isArray);
  return outcome.value ?? null;
}

export function deleteManagedBenchmarkPromptSet(id: string) {
  const outcome = { deleted: false };
  updateJsonFileDurably(PROMPT_SET_FILE, getInitialPromptSets, (stored) => {
    const rows = mergePromptSets(stored);
    const index = rows.findIndex((entry) => entry.id === id && isActivePromptSet(entry));
    if (index === -1) return rows;
    outcome.deleted = true;
    if (rows[index].personalCases || rows[index].fiveQuestionNotes) {
      // Keep only the ID so a future, unrelated set cannot claim its run history.
      rows[index] = { id, label: "", description: "", prompts: [] };
    } else {
      rows.splice(index, 1);
    }
    return rows;
  }, Array.isArray);
  return outcome.deleted;
}
