import manifest from "./public-shards.json";

export type PublicShard = {
  id: string;
  family: "belebele" | "mmmlu";
  name: string;
  locale: string;
  repo: string;
  license: string;
  revision: string;
  file: string;
  bytes: number;
  sha256: string;
  rows: number;
  invalid?: number;
};
export const publicShards: PublicShard[] = manifest.files as PublicShard[];
export const publicSubjects = manifest.subjects;
export function sourceUrl(item: PublicShard) {
  return "https://huggingface.co/datasets/" + item.repo + "/blob/" + item.revision + "/" + item.file;
}
const aliases: Record<string, string> = {
  en: "english 英文 英语",
  "zh-Hans": "简体中文 中文 简中 chinese simplified zh-CN",
  "zh-Hant": "繁體中文 中文 繁中 chinese traditional zh-TW zh-HK",
  "zh-CN": "简体中文 中文 简中 chinese simplified zh-Hans",
  ja: "japanese 日语 日文 日本語 ja-jp",
  ko: "korean 韩文 韩语 한국어 ko-kr",
  ar: "arabic العربية 阿语 阿拉伯语 modern standard",
  es: "spanish español 西语 西班牙语",
  "es-419": "es spanish español 西语 西班牙语 拉美 latinoamérica latin america es-LA",
  de: "german 德语",
  fr: "french 法语",
  hi: "hindi 印地语 हिन्दी",
  bn: "bengali 孟加拉语",
  pt: "portuguese 葡语 葡萄牙语",
  "pt-BR": "portuguese 葡萄牙语 巴西 葡语 brazil",
  it: "italian 意大利语",
  id: "indonesian 印尼语 印度尼西亚语",
  sw: "swahili 斯瓦希里语",
  yo: "yoruba 约鲁巴语",
};
function normalize(text: string) {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("_", "-")
    .trim();
}
export type PublicFilter = { query: string; family?: string; locale?: string; installed?: string[] };
export function indexPublicCatalog(shards: PublicShard[]) {
  const rows = shards.map((shard) => {
    const base = shard.locale.split("-")[0];
    const task =
      shard.family === "belebele" ? "阅读 理解 reading comprehension" : "学科 知识 knowledge multiple choice";
    return {
      shard,
      base,
      words: normalize(
        [
          shard.locale,
          shard.name,
          aliases[base],
          aliases[shard.locale],
          task,
          shard.license,
          shard.file,
          shard.repo,
          "https://huggingface.co/datasets/" + shard.repo,
          sourceUrl(shard),
        ].join(" "),
      ),
    };
  });
  return ({ query, family, locale, installed }: PublicFilter) => {
    const terms = normalize(query.replace(/[?#].*$/u, "").replace(/\/$/u, ""))
      .split(/\s+/u)
      .filter(Boolean);
    const allowed = installed && new Set(installed);
    return rows
      .filter(
        ({ shard, base, words }) =>
          (!family || family === shard.family) &&
          (!locale || locale === shard.locale) &&
          (!allowed || allowed.has(shard.id)) &&
          terms.every((q) => (/^[a-z]{2}$/.test(q) ? base === q : words.includes(q))),
      )
      .map((r) => r.shard);
  };
}
export const searchPublicCatalog = indexPublicCatalog(publicShards);
export function publicSource(shard: PublicShard) {
  return shard.repo + "@" + shard.revision + "/" + shard.file + " · " + shard.license + " · " + shard.sha256;
}
