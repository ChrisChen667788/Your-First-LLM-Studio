import { useInterfaceText } from "@/components/layout/LocaleProvider";
import css from "./PortableReview.module.css";
import styles from "./CaptureTrace.module.css";
type Trace = { label: string; first?: number | null; end?: number; ready?: number };
export function CaptureTrace({ rows }: { rows: Trace[] }) {
  const t = useInterfaceText();
  const max = Math.max(1, ...rows.flatMap((r) => [r.end ?? 0, r.ready ?? 0, r.first ?? 0]));
  const ms = (v?: number | null) => (v == null ? "—" : v + " ms");
  const first = t("首段正文", "First text", "首段正文", "첫 본문", "本文開始");
  const done = t("接收完成", "Received", "接收完成", "수신 완료", "受信完了");
  const ready = t("报告就绪", "Report ready", "報告就緒", "보고서 준비", "レポート完了");
  return (
    <div className={css.card} data-capture-trace="">
      {rows.map((r, i) => (
        <div key={i} className={styles.row}>
          <strong>{r.label}</strong>
          <div aria-hidden="true" className={styles.track}>
            {[r.ready, r.end, r.first].map((v, j) =>
              v != null ? <div key={j} className={styles.band} style={{ width: (v / max) * 100 + "%" }} /> : null,
            )}
          </div>
          <div className={styles.legend}>
            <span>
              {first} {ms(r.first)}
            </span>
            <span>
              {done} {ms(r.end)}
            </span>
            {r.ready != null && (
              <span>
                {ready} {ms(r.ready)}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
