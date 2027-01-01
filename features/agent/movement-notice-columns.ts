import { parseTable, TableError } from "@/features/benchmark/reconcile-table-read";
import { checkDocument } from "./adoption-match-parts";
import { isFormula } from "./revision-diff-table";
import { type Change, operations, type Operation } from "./movement-types";
import { noticeTime, type NoticeTime } from "./movement-notice-time";

const columns = {
  id: "id|notice|noticeid|通知号|通知號|通知番号|통지번호",
  source: "source|来源|來源|来源代号|來源代號|出所|출처",
  op: "op|action|operation|操作|类型|類型|種別|작업",
  key: "key|sku|货号|貨號|品番|상품코드",
  prev: "prev|previous|前版|前版本|前一版|이전버전",
  target: "target|撤回对象|撤回對象|取消対象|철회대상",
  group: "group|warehouse|仓别|倉別|仓库|倉庫|창고",
  order: "order|orderid|单号|單號|伝票番号|주문번호",
  unit: "unit|单位|單位|単位|단위",
  qty: "qty|quantity|amount|数量|數量|수량",
  newKey: "newkey|新货号|新貨號|新品番|새상품코드",
  newGroup: "newgroup|新仓别|新倉別|新倉庫|새창고",
  newOrder: "neworder|新单号|新單號|新伝票番号|새주문번호",
  otherKey: "otherkey|另一货号|另一貨號|別品番|다른상품코드",
  otherQty: "otherqty|另一数量|另一數量|別数量|다른수량",
  confirmed: "confirmed|已确认|已確認|確認済|확인",
  at: "at|effective|生效时间|生效時間|発効日時|발효시각",
  published: "published|发布时间|發布時間|発行日時|게시시각",
  received: "received|收到时间|收到時間|受信日時|수신시각",
  proof: "proof|依据|依據|根拠|근거",
  sequence: "sequence|seq|顺序|順序|순서",
} as const;
type Field = keyof typeof columns;
const flatten = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s._-]/gu, "");
const fields = new Map<string, Field>();
for (const f of Object.keys(columns) as Field[])
  for (const alias of columns[f].split("|")) fields.set(alias, f);
const actions: Record<Operation, string> = {
  set: "改为|改為|変更後|변경값",
  delta: "增减|增減|増減|증감",
  confirm: "重报|重報|再報告|재보고",
  replace: "整笔替换|整筆替換|置換|교체",
  rename: "改号|改號|改番|번호변경",
  transfer: "转仓|轉倉|倉庫移動|창고이동",
  split: "拆单|拆單|分割|분할",
  reverse: "冲销|沖銷|取消消込|상계",
  withdraw: "撤回|철회",
  ship: "发货|發貨|出荷|발송",
  receive: "签收|簽收|受領|인수",
  reject: "拒收|受取拒否|수취거부",
  return: "退回途中|返品発送|반송중",
  returned: "退回完成|返品完了|반송완료",
  delete: "消息删除|訊息刪除|メッセージ削除|메시지삭제",
  revoke: "撤权|撤權|権限取消|권한철회",
  unknown: "未知|不明|미상",
};
export function noticeOperation(raw: string): Operation {
  const v = raw.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  return operations.find((op) => op === v || actions[op].split("|").includes(v)) ?? "unknown";
}
export type NoticeRow = {
  event: Change;
  range: NoticeTime;
  line: number;
  sequence?: number;
  rawOp: string;
  content: string;
};
export function safeNoticeText(value: string) {
  return (
    value.length <= 256 &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    !isFormula(value)
  );
}

export function parseNotices(text: string, zone: string): NoticeRow[] {
  checkDocument(text);
  const table = parseTable(text.trim().replace(/^\uFEFF/, ""));
  const mapped = table.columns.map((c) => fields.get(flatten(c.name)));
  if (
    table.format !== "csv" ||
    !table.rows.length ||
    mapped.includes(undefined) ||
    new Set(mapped).size !== mapped.length ||
    !["id", "source", "key", "at"].every((name) => mapped.includes(name as Field))
  )
    throw new TableError("header");
  return table.rows.map(({ cells, line }) => {
    const read = (key: Field) => cells[mapped.indexOf(key)]?.value.trim() ?? "";
    const fail = (): never => {
      throw new TableError("format", line);
    };
    if (cells.some((c) => !c || !safeNoticeText(c.value.trim()))) fail();
    const id = read("id"),
      source = read("source"),
      key = read("key");
    if (!id || id === "T0" || !source || !key || /[,\s#]/u.test(id)) fail();
    const stamp = (k: "at" | "published" | "received") => noticeTime(read(k), zone) ?? fail();
    const range = stamp("at");
    const posted = read("published") ? stamp("published") : undefined;
    const delivered = read("received") ? stamp("received") : undefined;
    const rawOp = read("op"),
      op = noticeOperation(rawOp);
    const event: Change = { id, source, op, key, prev: read("prev"), at: range.first };
    for (const k of [
      "target",
      "group",
      "order",
      "unit",
      "qty",
      "otherQty",
      "newKey",
      "otherKey",
      "newGroup",
      "newOrder",
      "proof",
    ] as const) {
      if (read(k) || (op === "replace" && mapped.includes(k) && ["newGroup", "newOrder"].includes(k)))
        event[k] = read(k);
    }
    if (range.first !== range.last) event.atThrough = range.last;
    if (posted) {
      event.published = posted.last;
      if (posted.last !== posted.first) event.publishedFrom = posted.first;
    }
    if (delivered) {
      event.received = delivered.last;
      if (delivered.last !== delivered.first) event.receivedFrom = delivered.first;
    }
    if (read("confirmed")) {
      const v = read("confirmed").toLowerCase();
      if (["true", "1", "yes", "是", "はい", "예"].includes(v)) event.confirmed = true;
      else if (["false", "0", "no", "否", "いいえ", "아니요"].includes(v)) event.confirmed = false;
      else fail();
    }
    const seq = read("sequence");
    if (seq && !/^\d{1,9}$/.test(seq)) fail();
    const sequence = seq ? Number(seq) : undefined;
    // A re-export may carry a different delivery timestamp, but never a different business revision.
    const content = JSON.stringify([
      { ...event, received: undefined, receivedFrom: undefined },
      range.last,
      posted?.first,
      sequence,
      op === "unknown" ? rawOp : null,
    ]);
    return { event, range, line, sequence, content, rawOp };
  });
}
