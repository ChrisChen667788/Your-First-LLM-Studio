import type { UpgradeCase } from "./upgrade-planner";
const instructions: Record<string, string> = {
  en: "Return only the correct letter (A, B, C or D).",
  ja: "正解の記号（A、B、C、D）だけを答えてください。",
  ko: "정답에 해당하는 알파벳(A, B, C, D) 하나만 답하세요.",
  "zh-Hans": "仅回答正确选项的字母（A、B、C 或 D）。",
  "zh-CN": "仅回答正确选项的字母（A、B、C 或 D）。",
  "zh-Hant": "僅回答正確選項的字母（A、B、C 或 D）。",
  es: "Responde solo con la letra correcta (A, B, C o D).",
  ar: "أجب بحرف الإجابة الصحيحة فقط (A أو B أو C أو D).",
  de: "Gib nur den richtigen Buchstaben an (A, B, C oder D).",
  fr: "Répondez uniquement par la bonne lettre (A, B, C ou D).",
  pt: "Responda apenas com a letra correta (A, B, C ou D).",
  hi: "केवल सही विकल्प का अक्षर (A, B, C या D) लिखें।",
  id: "Jawab hanya dengan huruf yang benar (A, B, C atau D).",
  it: "Rispondi solo con la lettera corretta (A, B, C o D).",
  bn: "শুধু সঠিক উত্তরের অক্ষরটি লিখুন (A, B, C বা D)।",
  sw: "Jibu kwa herufi sahihi pekee (A, B, C au D).",
  yo: "Dáhùn pẹ̀lú lẹ́tà tó tọ́ nìkan (A, B, C tàbí D).",
};
export function publicInstruction(locale: string) {
  const text = instructions[locale] ?? instructions[locale.split("-")[0]];
  if (!text) throw new Error("Unknown task language.");
  return text;
}

// Synthetic material never includes an answer, a holdout or any user text.
// Match the median input by Unicode code points, without claiming a token match.
const samples: Record<string, string> = {
  en: "The train arrives at noon.",
  ja: "列車は正午に到着します。",
  ko: "열차는 정오에 도착합니다.",
  "zh-Hans": "列车在中午到达。",
  "zh-CN": "列车在中午到达。",
  "zh-Hant": "列車在中午到達。",
  es: "El tren llega al mediodía.",
  ar: "يصل القطار عند الظهر.",
  de: "Der Zug kommt mittags an.",
  fr: "Le train arrive à midi.",
  pt: "O trem chega ao meio-dia.",
  hi: "ट्रेन दोपहर में पहुँचती है।",
  id: "Kereta tiba tengah hari.",
  it: "Il treno arriva a mezzogiorno.",
  bn: "ট্রেনটি দুপুরে পৌঁছায়।",
  sw: "Treni inafika saa sita mchana.",
  yo: "Ọkọ̀ ojú irin dé ní ọ̀sán.",
};
export function timingProbe(tasks: UpgradeCase[]) {
  const choices = tasks
    .flatMap((c) => (c.choiceRule ? [{ locale: c.choiceRule.locale, length: [...c.prompt].length }] : []))
    .sort((a, b) => a.length - b.length);
  if (!choices.length) return "用一句简短的中文介绍春天。";
  const { locale, length } = choices[Math.floor((choices.length - 1) / 2)];
  const sample = samples[locale] ?? samples[locale.split("-")[0]];
  if (typeof sample !== "string") return "A. 1\nB. 2\nC. 3\nD. 4\n1+1 = ?\nA/B/C/D";
  const suffix = "\n?\nA. 08:00\nB. 12:00\nC. 14:00\nD. 19:00\n" + publicInstruction(locale);
  const size = Math.min(4096, length) - [...suffix].length;
  return (sample + " ").repeat(Math.max(1, Math.floor(size / ([...sample].length + 1)))).trim() + suffix;
}
