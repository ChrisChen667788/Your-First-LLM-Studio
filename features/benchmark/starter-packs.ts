import { sampleText } from "./starter-template";
import { interfaceText } from "@/components/layout/workspace-routes";
import { APP_LOCALES, type AppLocale } from "@/lib/i18n";
import meetingsEn from "@/examples/model-switch/meeting-notices.en.json";
import meetingsZh from "@/examples/model-switch/meeting-notices.zh-CN.json";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";

export type StarterKind = "meetings" | "orders";

function meetings(locale: AppLocale) {
  if (locale === "zh-CN") return meetingsZh;
  if (locale === "en") return meetingsEn;

  const versions = {
    "zh-TW": {
      label: "例會改期與取消 · 模擬通知", source: "模擬通知", scenario: "擷取最後確定的開會日期",
      instruction: '閱讀通知，找出下次例會最後確定的日期。僅回傳 JSON，格式為 {"day":"週幾"}。日期尚未確定時回傳 {"day":null}。',
      notices: ["原訂週二的例會改到週四，地點不變。", "週五的例會取消，新的日期待定。", "週三開產品會議，專案例會仍在週一。", "例會從週日改到週二。更新通知：週二場地維修，最後確定改為週六。"],
      days: ["週四", null, "週一", "週六"],
    },
    ja: {
      label: "定例会の延期と中止 · 架空の通知", source: "架空の通知", scenario: "確定した会議の曜日を抽出",
      instruction: '次の定例会の確定した曜日を通知から読み取り、{"day":"○曜日"} の形式で JSON のみを返してください。未定の場合は {"day":null} を返してください。',
      notices: ["火曜日に予定していた定例会は木曜日に変更します。場所は同じです。", "金曜日の定例会は中止です。次の日程は未定です。", "水曜日は製品会議です。プロジェクトの定例会は月曜日のままです。", "定例会を日曜日から火曜日に変更しました。訂正。火曜日は会場の工事のため、土曜日に確定しました。"],
      days: ["木曜日", null, "月曜日", "土曜日"],
    },
    ko: {
      label: "정기 회의 변경 및 취소 · 가상 공지", source: "가상 공지", scenario: "최종 회의 요일 추출",
      instruction: '공지에서 다음 정기 회의의 확정된 요일을 찾아 {"day":"○요일"} 형식의 JSON만 반환하세요. 미정이라면 {"day":null}을 반환하세요.',
      notices: ["화요일로 예정된 정기 회의가 목요일로 변경되었습니다. 장소는 같습니다.", "금요일 정기 회의가 취소되었습니다. 다음 날짜는 미정입니다.", "수요일에는 제품 회의를 합니다. 프로젝트 정기 회의는 월요일 그대로입니다.", "정기 회의가 일요일에서 화요일로 변경되었습니다. 정정합니다. 화요일은 장소 공사로 인해 토요일로 확정되었습니다."],
      days: ["목요일", null, "월요일", "토요일"],
    },
  };
  const v = versions[locale];
  return { label: v.label, cases: v.notices.map((notice, i) => ({
    caseId: "time-" + (i + 1), sourceGroupId: "note-" + (i + 1), source: v.source + " " + (i + 1),
    scenario: v.scenario, stratum: v.scenario, prompt: v.instruction + "\n" + notice,
    jsonRule: { version: 1, exactKeys: true, fields: [{ key: "day", type: v.days[i] === null ? "null" : "string", equals: v.days[i] }] },
  })) };
}

// Every translation keeps the original group. These are training examples for the UI,
// never fresh holdout material or evidence of a user's own repeat evaluation.
function orders(locale: AppLocale) {
  const t = interfaceText(locale);
  const label = t("订单核对 · 合成记录", "Order checks · Fictional records", "訂單核對 · 模擬紀錄", "주문 확인 · 가상 기록", "注文の確認 · 架空の記録");
  const tasks = [
    ["total", 18, t("原价 25 元，优惠 7 元。实际支付多少元？", "Price 25, discount 7. How much was paid?", "原價 25 元，折扣 7 元。實付多少元？", "정가 25달러에서 7달러를 할인했습니다. 실결제액은 얼마인가요?", "定価25ドル、割引7ドル。実際の支払額は何ドルですか？")],
    ["id", "0042", t("订单号 0042，取件码 5520。原样提取订单号，保留前导零。", "Order ID 0042, pickup code 5520. Extract the order ID with leading zeros.", "訂單編號 0042，取件碼 5520。擷取訂單編號，保留前導零。", "주문 번호 0042, 수령 코드 5520입니다. 앞자리 0을 유지해 주문 번호를 추출하세요.", "注文番号は0042、受取コードは5520。先頭のゼロを残して注文番号を抽出してください。")],
    ["shipped", false, t("已打印面单，尚未交给快递。是否已经发货？", "Label printed, awaiting courier pickup. Has it shipped?", "已列印寄件單，尚未交給快遞。已出貨了嗎？", "송장만 출력했고 아직 택배사에 전달하지 않았습니다. 발송되었나요?", "伝票は印刷済みで集荷待ちです。発送済みですか？")],
    ["tracking", null, t("只有订单号 X31，未提供物流单号。提取物流单号，未知用 null。", "Only order X31 is known. Extract the tracking number, using null if missing.", "只有訂單編號 X31。擷取物流單號，未知用 null。", "주문 번호 X31만 있습니다. 운송장 번호를 추출하고 없으면 null을 쓰세요.", "注文番号X31のみ記載。追跡番号を抽出し、不明ならnullとしてください。")],
    ["items", ["Q3", "P2"], t("依次收到 Q3、X1、P2，退回 X1。按原顺序列出未退货的编号。", "Q3, X1, P2 arrived in order. X1 was returned. List the kept IDs in arrival order.", "依次收到 Q3、X1、P2，退回 X1。按原順序列出未退貨的編號。", "Q3, X1, P2 순서로 받아 X1은 반품했습니다. 남은 번호를 받은 순서대로 나열하세요.", "Q3、X1、P2の順で届き、X1を返品しました。残った番号を到着順で列挙してください。")],
  ] as const;
  return { label, cases: tasks.map(([key, equals, prompt]) => {
    const type = equals === null ? "null" : Array.isArray(equals) ? "array" : typeof equals;
    return {
      caseId: "order-" + key, sourceGroupId: "studio:orders:" + key, scenario: label, source: label,
      prompt: prompt + "\n" + t("只返回单字段 JSON 对象", "Return only a one-field JSON object", "僅回傳單欄位 JSON 物件", "필드가 하나인 JSON 객체만 반환하세요", "単一フィールドの JSON オブジェクトのみ返してください") + " (" + key + " · " + type + ").",
      jsonRule: { version: 1, exactKeys: true, fields: [{ key, type, equals }] },
    };
  }) };
}

export function starterPack(locale: AppLocale, kind: StarterKind): UpgradePack {
  const raw = kind === "meetings" ? meetings(locale) : orders(locale);
  return parseUpgradePack({ label: raw.label, cases: raw.cases.map(row => ({
    ...row, previousRun: { holdout: false },
    language: { input: locale, answer: locale, format: "plain", rubric: "rule", weight: 1 },
  })) });
}

export function starterSelection(pack: UpgradePack, selected: number | null, rounds: 1 | 3) {
  const cases = selected === null ? pack.cases : pack.cases.slice(selected, selected + 1);
  if (!cases.length || (selected !== null && (!Number.isInteger(selected) || selected < 0))) throw Error("Invalid starter selection");
  return { pack: { ...pack, cases }, rounds, calls: cases.length * 2 * rounds, seed: "reliability-80" };
}

// For excluding known public examples only. Never change task identity or
// the material digest of a user's own work to accommodate clipboard edits.
export function publicPromptKey(text:string){
  return text.normalize("NFKC").replace(/[\s\p{Default_Ignorable_Code_Point}]/gu,"").replace(/[。.!?]+$/u,"");
}

const examples = new Set(APP_LOCALES.flatMap(locale => [...meetings(locale).cases, ...orders(locale).cases]
  .map(row => publicPromptKey(row.prompt))));
for (const locale of APP_LOCALES) {
  for (const line of sampleText("lines", locale).split("\n")) examples.add(publicPromptKey(line.split("\t")[0]));
}
// The editor appends a fresh output contract. Match the bundled task text
// even if a user kept only the notice, or added their own instructions.
const starterQuestions = APP_LOCALES.flatMap(locale => [
  ...orders(locale).cases.map(row => row.prompt.split("\n")[0]),
  ...meetings(locale).cases.map(row => row.prompt.split("\n").at(-1)!),
]).map(publicPromptKey).filter(Boolean);
export function isStarterPrompt(prompt: string) {
  const key=publicPromptKey(prompt);
  return examples.has(key) || starterQuestions.some(question => key.includes(question));
}
