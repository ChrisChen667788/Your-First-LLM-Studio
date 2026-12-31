import { isStarterPrompt, publicPromptKey } from "./starter-packs";
import { stockTasks } from "./inventory";
import type { BenchmarkPersonalCase } from "@/lib/agent/types";
import examplesFromReplay from "./offline-pairs.json";
import { materialKey } from "./upgrade-planner";
import { parallelDemoPacks, upgradePlannerPresets } from "./upgrade-planner-presets";

type Task = Pick<
  BenchmarkPersonalCase,
  "sourceGroupId" | "scenario" | "prompt" | "contextProbe" | "choiceRule" | "jsonRule"
> & {language?:import("./task-language").TaskLanguage};

// Local comparison only. The returned string contains the question and its answer key.
// Object property order and JSON field order do not alter a rule, array value order does.
export function returnTaskKey(row: Task): string {
  const rule = row.jsonRule;
  const fields = rule?.fields.slice().sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return JSON.stringify(
    [
      row.sourceGroupId.normalize("NFC"),
      row.scenario.normalize("NFC"),
      materialKey("", row.prompt),
      row.contextProbe,
      rule?.version,
      rule?.exactKeys === true,
      fields,
      row.choiceRule,
      ...(row.language ? [row.language] : []),
    ],
    (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, value[k]]),
          )
        : value,
  );
}

const examples = [...upgradePlannerPresets, ...parallelDemoPacks.map((item) => item.pack)].flatMap(
  (pack) => pack.cases,
);
const exampleSources = new Set(["offline-v1", ...examples.map((row) => row.sourceGroupId)]);
const examplePrompts = new Set(
  [...examples, ...examplesFromReplay.cases].map((row) => publicPromptKey(row.prompt)),
);

// The inventory CLI appends a response contract to each public question.
// Moving that prompt into a private pack or wrapping it with new instructions
// cannot establish repeat use of a personal task.
const inventoryQuestions = stockTasks.map(row=>publicPromptKey(row.question));

export function isPrivateReturnTask(row: Task) {
  const prompt = publicPromptKey(row.prompt);
  return (
    !row.choiceRule &&
    !isStarterPrompt(row.prompt) &&
    !!row.sourceGroupId &&
    row.sourceGroupId !== "legacy:unassigned" &&
    row.sourceGroupId !== "inventory.zh.1" &&
    !inventoryQuestions.some(question=>prompt.includes(question)) &&
    !exampleSources.has(row.sourceGroupId) &&
    !examplePrompts.has(prompt)
  );
}
