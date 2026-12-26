import { subjectKeywords } from "./public-subject-names";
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
  en: "english 英文 英语 英語 en-US en-GB",
  "zh-Hans": "简体中文 中文 简中 chinese simplified zh-CN zh-SG zh-Hans-CN",
  "zh-Hant": "繁體中文 中文 繁中 chinese traditional zh-TW zh-HK zh-Hant-TW zh-Hant-HK",
  "zh-CN": "简体中文 中文 简中 chinese simplified zh-Hans zh-Hans-CN",
  ja: "japanese 日语 日文 日本語 ja-jp",
  ko: "korean 韩文 韩语 한국어 ko-kr",
  ar: "arabic العربية 阿语 阿拉伯语 modern standard",
  es: "spanish español 西语 西班牙语",
  "es-419": "es spanish español 西语 西班牙语 拉美 latinoamérica latin america es-LA",
  de: "german 德语 de-DE",
  fr: "french 法语 fr-FR",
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
// Index translated language names once. Searching by a region is a discovery
// aid only. The pinned shard locale, including script, remains authoritative.
const names = ["en", "zh-Hans", "zh-Hant", "ja", "ko"].map(
  (language) => new Intl.DisplayNames([language], { type: "language" }),
);
function languageWords(locale: string) {
  const identifiers = new Set([locale, locale.split("-")[0]]);
  return [...identifiers].flatMap((tag) => names.map((display) => display.of(tag))).join(" ");
}
// Let users search by a device language tag. Never silently substitute a different
// writing system or offer a region-specific pack for an unrelated region.
function deviceLanguage(term: string) {
  if (!/^[a-z]{2}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/.test(term)) return null;
  if (term === "us") return null; // "US foreign policy" is a subject name
  const locale = new Intl.Locale(term);
  return { base: locale.language, script: locale.maximize().script, region: locale.region };
}
const latinAmerica = new Set("AR BO BR BZ CL CO CR CU DO EC GT HN HT MX NI PA PE PR PY SV UY VE".split(" "));
const topics = subjectKeywords.map(({ id, names }) => ({ id, terms: names.map(normalize) }));
const topicMatches = (words: string[]) => topics
  .filter(t => words.every(q => t.terms.some(term => term.includes(q))))
  .map(t => t.id);
export type PublicFilter = { query: string; family?: string; locale?: string; installed?: string[] };
function indexEntries(shards: PublicShard[]) {
  const languages = new Map<string, string>();
  const rows = shards.map((shard) => {
    if (!languages.has(shard.locale)) languages.set(shard.locale, languageWords(shard.locale));
    const base = shard.locale.split("-")[0];
    const task =
      shard.family === "belebele"
        ? "阅读理解 閱讀理解 読解 독해 reading comprehension"
        : "学科知识 學科知識 分野別の知識 분야 지식 knowledge multiple choice";
    return {
      shard,
      base,
      locale: new Intl.Locale(shard.locale).maximize(),
      region: new Intl.Locale(shard.locale).region,
      words: normalize(
        [
          shard.locale,
          shard.name,
          languages.get(shard.locale),
          shard.id,
          shard.sha256,
          aliases[base],
          aliases[shard.locale],
          task,
          shard.license,
          shard.file,
          shard.repo,
          "https://huggingface.co/datasets/" + shard.repo,
          sourceUrl(shard),
          sourceUrl(shard).replace("/blob/", "/resolve/"),
        ].join(" "),
      ),
    };
  });
  return ({ query, family, locale, installed }: PublicFilter) => {
    const terms = normalize(query.replace(/[?#].*$/u, "").replace(/\/$/u, ""))
      .split(/\s+/u)
      .filter(Boolean)
      .map(q => ({ q, tag: deviceLanguage(q) }));
    const allowed = installed && new Set(installed);
    return rows.flatMap((row) => {
      const { shard, base, words } = row;
      if ((family && family !== shard.family) || (locale && locale !== shard.locale) ||
          (allowed && !allowed.has(shard.id))) return [];
      const unmatched: string[] = [];
      for (const { q, tag } of terms) {
        if (!tag) {
          if (!words.includes(q)) unmatched.push(q);
          continue;
        }
        if (base !== tag.base) return [];
        if (q.length === 2 || words.includes(q)) continue;
        if (tag.script !== row.locale.script) return [];
        if (tag.region && row.region && row.region !== tag.region &&
            !(row.region === "419" && latinAmerica.has(tag.region))) return [];
      }
      if (!unmatched.length) return [{ shard, subjects: [] as string[] }];
      if (shard.family !== "mmmlu") return [];
      const subjects = topicMatches(unmatched);
      return subjects.length ? [{ shard, subjects }] : [];
    });
  };
}
const catalog = indexEntries(publicShards);
export function indexPublicCatalog(shards: PublicShard[]) {
  const find = indexEntries(shards);
  return (filter: PublicFilter) => find(filter).map(({ shard }) => shard);
}
export function searchPublicCatalog(filter: PublicFilter) {
  return catalog(filter).map(({ shard }) => shard);
}
export function searchCatalogWithSubjects(filter: PublicFilter) {
  return catalog(filter);
}
export function publicSource(shard: PublicShard) {
  return shard.repo + "@" + shard.revision + "/" + shard.file + " · " + shard.license + " · " + shard.sha256;
}
