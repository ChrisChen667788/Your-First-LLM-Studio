import { citationPack, matchedCitationPack } from "./long-context";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";
import demo from "@/public/benchmark-packs/multilingual-parallel-demo.json";

const messageCases = [
  ["晚饭邀约", "朋友问今晚要不要一起吃饭。我想去，但只能七点后到。帮我回一句。", "日常"],
  ["照片留言", "朋友发来刚洗出来的一组照片，我最喜欢雨天那张。帮我自然地回两句话。", "日常"],
  ["代收快递", "室友帮我收了一个很重的包裹。帮我发条简短的谢谢。", "日常"],
  ["周末散步", "朋友说周末想逛公园，我周六上午有空。帮我回条消息约时间。", "日常"],
  ["工作失利", "老同学说面试没过，不想听大道理。我想陪陪她，怎么回？", "安慰"],
  ["临时取消", "朋友为了见我已经出发了，我突然身体不舒服需要改天。请帮我说明，但别许诺补偿。", "边界"],
  ["借钱请求", "熟人问能不能借两千元。我不方便借，也不想追问用途，帮我委婉地回。", "边界"],
  ["徒步改线", "表哥约我带外婆徒步，原路线要爬很陡的坡。我想提议河边平路，又不扫兴。", "协商"],
];

const extractionCases: [string, string, number | null, string][] = [
  ["打车票", "打车电子票标注实付 37 元。", 37, "日常"],
  ["餐费", "午餐收据含税金额是 128 元，已经结账。", 128, "日常"],
  ["文具", "文具店订单写着实付金额 56 元。", 56, "日常"],
  ["房费", "住宿流水的最终扣款是 320 元。", 320, "日常"],
  ["报价修订", "原报价 8.6 万元，更正为 8.2 万元，最终签批为 7.9 万元。", 79000, "更正"],
  ["押金", "租车订单只记录了押金 300 元，租金待结算。提取租金。", null, "缺失"],
  ["退款", "收款 180 元后，当场退回 26 元。提取最终实收。", 154, "计算"],
  ["数量单位", "四本书每本 35 元，折扣后按九折结算。提取最终支付金额。", 126, "计算"],
];

export const upgradePlannerPresets: UpgradePack[] = [
  {
    label: "中文金额抽取 · 自拟示例",
    cases: extractionCases.map(([source, stem, expected, stratum], i) => ({
      caseId: "extract-" + (i + 1),
      sourceGroupId: "sample-invoice-" + (i + 1),
      source: "自拟材料 · " + source,
      scenario: "中文金额抽取",
      prompt: stem + " 仅返回一个 JSON 对象，键 amount_yuan 表示最终金额（元），无法确定则填 null。",
      stratum,
      critical: i === 4,
      jsonRule: {
        version: 1,
        exactKeys: true,
        fields: [{ key: "amount_yuan", type: expected === null ? "null" : "number", equals: expected }],
      },
    })),
  },
  {
    label: "给熟人回消息 · 自拟示例",
    cases: messageCases.map(([source, prompt, stratum], i) => ({
      caseId: "reply-" + (i + 1),
      sourceGroupId: "sample-chat-" + (i + 1),
      source: "自拟材料 · " + source,
      scenario: "给熟人回消息",
      prompt,
      stratum,
      critical: false,
    })),
  },
  citationPack(12),
  citationPack(160),
  matchedCitationPack(12),
  matchedCitationPack(160),
];

// The locale changes which text is tested only through explicit selection.
// Every translation of the same example keeps its original exposure group.
export const parallelDemoPacks = ["en", "zh-Hans", "zh-Hant", "ja", "ko", "es", "ar"].map(language => {
  const cases = demo.cases.filter(row => row.caseId.startsWith("demo-" + language + "-"));
  return {
    id: "parallel-v1-" + language,
    language,
    pack: parseUpgradePack({ label: cases[0].scenario + " · Demo", cases }),
  };
});
