// Decisions are browser-local and belong to a specific answer log, including its retry.
export function previousChoice(store: Pick<Storage, "getItem">, logId: string, scenes: number) {
  try {
    const choices = Array.from({ length: scenes }, (_, index) => {
      const saved = JSON.parse(store.getItem("personal-decision.v1." + logId + ":" + index) || "null");
      const pair = saved?.choice;
      return typeof saved?.recommendation === "string" && Array.isArray(pair) && pair.length === 2 &&
        pair.every(n => Number.isInteger(n) && n >= 0 && n <= 4) ? Number(pair[0]) : 0;
    });
    return choices.length && choices.every(c => c === choices[0]) ? choices[0] : null;
  } catch {
    return null;
  }
}

export function choiceDescription(choice: number | null, baseline: string, candidate: string, en: boolean) {
  switch (choice) {
    case 1: return (en ? "Switched to " : "换用 ") + candidate;
    case 2: return (en ? "Kept " : "保留 ") + baseline;
    case 3: return en ? "Retest first" : "补测后再定";
    case 4: return en ? "Neither model" : "两者都不用";
    case 0: return en ? "No saved decision" : "未保存明确选择";
    default: return en ? "Review decisions by scenario" : "请按场景核对上次选择";
  }
}
