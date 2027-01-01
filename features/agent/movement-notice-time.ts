// Never infer business time from a file timestamp, upload order or the browser's zone.
// A date identifies a closed interval. A timestamp identifies an instant.
export type NoticeTime = { first: number; last: number };
function offset(value: string) {
  if (value === "Z") return 0;
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(value);
  if (!match || value === "-00:00") return;
  const h = Number(match[2]),
    m = Number(match[3]);
  if (m > 59 || h > 14 || (h === 14 && m !== 0)) return;
  return (match[1] === "-" ? -1 : 1) * (h * 60 + m) * 60000;
}

export function noticeTime(text: string, sourceZone: string): NoticeTime | undefined {
  const m =
    /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?(Z|[+-]\d\d:\d\d)?)?$/.exec(
      text.trim(),
    );
  if (!m) return;
  const delta = offset(m[8] || sourceZone.trim());
  if (delta === undefined) return;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map((v) => Number(v || "0"));
  if (y < 1000 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return;
  const local = Date.UTC(y, mo - 1, d, h, mi, s, Number((m[7] || "").padEnd(3, "0")));
  if (new Date(local).getUTCDate() !== d) return;
  const first = local - delta;
  return { first, last: m[4] === undefined ? first + 86400000 - 1 : first };
}

export function cutTime(raw: string, sourceZone: string) {
  const t = noticeTime(raw, sourceZone);
  return t && t.first === t.last ? t.first : undefined;
}
export function withinPeriod(time: NoticeTime, from: number, through: number) {
  if (time.last < from) return "before";
  if (time.first > through) return "after";
  return time.first >= from && time.last <= through ? "within" : "uncertain";
}
