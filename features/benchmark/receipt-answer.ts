// Local explanation only. Never normalize input for scoring or update the receipt.
export function explainReceiptAnswer(answer: string, expected: number, clipped = false) {
  if (clipped) return "原答已截断，无法核对金额";
  const block = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(answer.trim());
  // Do not parse arbitrary JSON. Duplicate keys and additional fields make attribution ambiguous.
  const amount = /^\{[ \t\r\n]*"amount"[ \t\r\n]*:[ \t\r\n]*(-?(?:0|[1-9]\d*)(?:\.\d+)?)[ \t\r\n]*\}$/.exec(
    (block?.[1] ?? answer).trim(),
  )?.[1];
  if (!amount) return "请检查 JSON 格式及字段";
  const matches = amount.replace(/\.0+$/, "") === String(expected);
  if (block) return matches ? "金额正确，多了代码块" : "金额错误，且多了代码块";
  return matches ? "原答与判分不一致，请复核" : "金额错误";
}
