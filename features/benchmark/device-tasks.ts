export const deviceLanguages = { zh: "中文", en: "English", ja: "日本語" } as const;
export type DeviceLanguage = keyof typeof deviceLanguages;

// Keep this implementation independent of the dependency-free CLI. The receipt
// parser must be able to reproduce every public prompt before trusting its digest.
export function workloadOf(id: string) {
  if (id.endsWith("-control.v1")) return "control";
  if (id.endsWith("-amount-mixed.v1")) return "mixed";
  return "short";
}
export function validDeviceTask(id: unknown, language: unknown) {
  // Original Chinese v1 recipes have no inputLanguage member. Keep their exact hashes.
  if (language !== undefined && language !== "en" && language !== "ja") return false;
  return ["amount", "control", "amount-mixed"].some(workload => id === (language ?? "zh") + "-receipt-" + workload + ".v1");
}

export function conditionAt(index: number) {
  // Rotate each set of four so long prompts are not always presented last.
  return (index + Math.floor(index / 4)) % 4;
}

function renderTask(language: DeviceLanguage, amount: number, count: number, prices: boolean) {
  const context = count === 0 ? "" : language === "en" ? "Store records. Read only the final receipt.\n" :
    language === "ja" ? "店舗の記録です。最後のレシートだけを読んでください。\n" :
    "以下是门店记录。只读取最后一张收据。\n";
  const records = Array.from({ length: count }, (_, j) => {
    if (language === "en") {
      const field = prices ? `listed price $${210 + j}` : `shelf number ${210 + j}`;
      return `Record ${j + 1}: packed for customer pickup, ${field}. Voided. Exclude from the amount paid.\n`;
    }
    if (language === "ja") {
      const field = prices ? `表示価格${210 + j}円` : `棚番号${210 + j}`;
      return `${j + 1}件目：商品は梱包済み、店頭受け取り、${field}。この記録は取り消し済みです。支払額には含めません。\n`;
    }
    const field = prices ? `订单标价${210 + j}元` : `货架编号${210 + j}号`;
    return `第${j + 1}笔：商品已打包，顾客自提，${field}。此记录已作废，不计入实付。\n`;
  }).join("");
  const question = language === "en"
    ? `Receipt: amount paid $${amount}. Return only a JSON object with a single numeric field named amount equal to the amount paid. No explanation. /no_think`
    : language === "ja"
      ? `レシートの実際の支払額は${amount}円です。支払額を数値で示す amount だけを含む JSON オブジェクトを出力してください。説明は不要です。/no_think`
      : `收据显示实付${amount}元。只输出一个 JSON 对象，唯一字段 amount 必须是数字，等于实付金额。不要解释。/no_think`;
  return { prompt: context + records + question, amount };
}

export function receiptAmount(id: string, index: number) {
  if (workloadOf(id) !== "control" || index < 0) return 110 + index * 7;
  // Keep the expected amount outside the cancelled prices (210 through 233).
  const base = 117 + 14 * Math.floor(index / 4);
  return base >= 210 ? base + 28 : base;
}

export function publicTasks(r: { id: string; requests: number; inputLanguage?: "en" | "ja" }) {
  if (!validDeviceTask(r.id, r.inputLanguage)) throw Error("Unknown receipt workload.");
  const language = r.inputLanguage ?? "zh";
  const mode = workloadOf(r.id);
  return Array.from({ length: r.requests + 1 }, (_, i) => {
    const index = i - 1; // The warmup is a short receipt in the selected language.
    if (mode === "control" && index >= 0) {
      const condition = conditionAt(index);
      return renderTask(language, receiptAmount(r.id, index), condition < 2 ? 1 : 24, condition % 2 === 1);
    }
    return renderTask(language, receiptAmount(r.id, index), mode === "mixed" && index % 2 === 1 ? 24 : 0, true);
  });
}
