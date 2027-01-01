import type { Bookmark } from "./repeat-pair";
import type { RepeatWords } from "./repeat-pair-copy";
import style from "./RepeatPairDesk.module.css";
export function Criteria({ book, w }: { book: Bookmark; w: RepeatWords }) {
  const kinds = w.kinds;
  return (
    <ol className={style.criteria}>
      {book.rules.map((r, i) => (
        <li key={i}>
          {kinds[r.kind]} ·{" "}
          <bdi>
            {r.value}
            {r.unit ? " " + r.unit : ""}
          </bdi>{" "}
          {r.required && <small> · {w.required}</small>}
        </li>
      ))}
    </ol>
  );
}
