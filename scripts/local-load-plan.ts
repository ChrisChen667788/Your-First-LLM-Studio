import { loadSums, defaultLoadPlan, services, validPlan, type Workload } from "../features/benchmark/local-load";
import { countJsonMembers } from "../lib/agent/benchmark-personal-json";

export function planLoad(args: string[]) {
  const [name,model,...flags] = args;
  const service = services.find(s => s === name);
  const invalid = () => { throw Error("Invalid load options"); };
  if (!service || !model?.trim() || model.startsWith("-") || model.length > 1024 || /[\p{Cc}]/u.test(model)) return invalid();
  const defaultPort = service === "lm-studio" ? 1234 : service === "ollama" ? 11434 : 8000;
  const integer = (value?: string) => value && /^[0-9]{1,7}$/.test(value) ? Number(value) : invalid();
  const port = flags[0]?.startsWith("--") || !flags.length ? defaultPort : integer(flags.shift());
  if (port < 1024 || port > 65535) return invalid();
  const plan = { ...defaultLoadPlan };
  let format:"v1"|"v2"|"v3"="v3";
  let dry = false, probeOnly = false;
  let environment: string | undefined;
  const seen = new Set<string>();
  while (flags.length) {
    const key = flags.shift()!;
    if (seen.has(key)) return invalid();
    seen.add(key);
    if (key === "--probe-only") { probeOnly = true; continue; }
    if (key === "--dry-run") { dry = true; continue; }
    const value = flags.shift();
    if (!value) return invalid();
    switch (key) {
      case "--environment":
        if (value.startsWith("-") || /[\p{Cc}]/u.test(value) || !/\.json$/i.test(value)) return invalid();
        environment = value;
        break;
      case "--widths": plan.widths = value.split(",").map(integer); break;
      case "--warmups": plan.warmups = integer(value); break;
      case "--rounds": plan.rounds = integer(value); break;
      case "--deadline-ms": plan.deadlineMs = integer(value); break;
      case "--timeout-ms": plan.timeoutMs = integer(value); break;
      case "--budget-ms": plan.budgetMs = integer(value); break;
      case "--workload": plan.workload = value as Workload; break;
      case "--format":
        if (value!=="v1" && value!=="v2" && value!=="v3") return invalid();
        format=value;
        break;
      default: return invalid();
    }
  }
  const legacy=format==="v1";
  if (!validPlan(plan) || (legacy && [...seen].some(s => !["--format","--dry-run"].includes(s)))) return invalid();
  if (probeOnly && seen.size !== 1) return invalid();
  return { service, model, port, plan, legacy, format, dry, probeOnly, environment };
}

export function taskAt(index: number, workload: Workload) {
  const [a,b] = index < 0 ? [2,1] : loadSums[index % loadSums.length];
  const prompt = workload === "json"
    ? 'Return only a JSON object with one key "total" containing the integer sum of ' + a + ' and ' + b + '. /no_think'
    : "Calculate " + a + "+" + b + ". Return just the number. /no_think";
  return { prompt, expected: a+b };
}

export function classifyAnswer(raw: string, finish: string, expected: number, workload: Workload): "correct"|"format"|"value"|"filtered"|"truncated"|"empty" {
  if (finish === "length" || finish === "max_tokens") return "truncated";
  if (finish === "content_filter") return "filtered";
  const answer = raw.trim();
  if (!answer) return "empty";
  if (workload === "arithmetic") {
    if (answer === String(expected)) return "correct";
    return /^-?(?:0|[1-9]\d*)$/.test(answer) ? "value" : "format";
  }
  try {
    // A high-precision decimal rounded to an integer by JSON.parse is not an exact answer.
    const row = JSON.parse(answer);
    if (countJsonMembers(answer,true) !== 1 || !row || Array.isArray(row) || !Object.hasOwn(row,"total") ||
        !Number.isSafeInteger(row.total) || !/:\s*-?(?:0|[1-9]\d*)\s*\}$/.test(answer)) return "format";
    return row.total === expected ? "correct" : "value";
  } catch { return "format"; }
}
