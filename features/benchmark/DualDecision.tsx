import { useMemo, useState } from "react";
import type { DualReview } from "./dual-batch";
import {
  bounds,criteria,dualDecision,decisionCounts,markRows,preset,readTargets,
  type Decision,type Marks,
} from "./dual-decision";
import { useDualDecisionText } from "./dual-decision-text";
import pane from "./DeviceInsight.module.css";
import layout from "./PersonalJsonCheck.module.css";
import ui from "./DualBatchReview.module.css";
import css from "./DualDecision.module.css";

type Jump=(line:number)=>void;
type Props={review:DualReview;visible:DualReview["rows"];jump:Jump};
const modes=["base","trial"] as const;
const groups=["losses","gains","vetoes","keyGaps","gaps"] as const;
const metrics=["A","B","gains","losses","vetoes","keyGaps","pivots"] as const;
type Words=ReturnType<typeof useDualDecisionText>;

function Verdict({decision,mode,jump,w}:{decision:Decision;mode:typeof modes[number];jump:Jump;w:Words}) {
  const result=decision[mode];
  return <div className={css.verdict} data-observation={mode}>
    <div role="status">
      <strong>{w[mode]} · <span data-verdict-kind={result.verdict}>{w.verdicts[result.verdict]}</span></strong>
      {decision.comparable>0 && <div>{w.comparable} · A {result.A} / {decision.comparable}　B {result.B} / {decision.comparable}</div>}
      {!!result.reasons.length && <ul>{result.reasons.map(reason=><li key={reason} data-decision-reason={reason}>{w.reasons[reason]}</li>)}</ul>}
    </div>
    {groups.map(k=>{
      const lines=result[k],label=k==="gaps"?w.changes.gap:w.entries[k];
      return lines.length>0 && <details key={k} data-impact={k}>
        <summary>{label} · {lines.length}</summary>
        <div className={ui.scroll} role="group" aria-label={label} tabIndex={0}>
          {lines.map(line=><button key={line} type="button" className="analysis-action" data-impact-line={line} onClick={()=>jump(line)}>
            {w.view} #{line}
          </button>)}
        </div>
      </details>;
    })}
    {decision.comparable===decision.count && decision.unpaired===0 && <details data-impact="pivots">
      <summary>{w.entries.pivots} · {result.sensitivity?result.pivots.length:"—"}</summary>
      <p>{w.sensitivity}</p>
      {!!result.pivots.length && <div className={ui.scroll} role="group" aria-label={w.entries.pivots} tabIndex={0}>
        {result.pivots.map(({line,without})=><button key={line} className="analysis-action" type="button" data-impact-line={line} onClick={()=>jump(line)}>
          {w.view} #{line} → {w.verdicts[without]}
        </button>)}
      </div>}
    </details>}
  </div>;
}

function PortableCounts({decision,w}:{decision:Decision;w:Words}) {
  const [failed,fail]=useState(false);
  const counts=decisionCounts(decision);
  function save(){
    try {
      const url=URL.createObjectURL(new Blob([JSON.stringify(counts)],{type:"application/json"}));
      setTimeout(()=>URL.revokeObjectURL(url),1500);
      const link=document.createElement("a");
      link.href=url;
      link.download="dual-decision-counts.json";
      link.click();
      fail(false);
    } catch {fail(true);}
  }
  return <details data-decision-preview="" className={pane.row}>
    <summary>{w.preview}</summary>
    <p>{w.privacy}</p>
    <div>{w.count} · {counts.count}　{w.comparable} · {counts.comparable}　{w.unpaired} · {counts.unpaired}　{w.required} · {counts.required}</div>
    <table className={ui.table}>
      <caption>{counts.schema}</caption>
      <thead><tr><th scope="col">{w.preview}</th>{modes.map(k=><th key={k} scope="col">{w[k]} · {w.verdicts[counts[k].verdict]}</th>)}</tr></thead>
      <tbody>{metrics.map(k=><tr key={k}><th scope="row">{w.entries[k]}</th>
        <td>{counts.base[k]??"—"}</td><td>{counts.trial[k]??"—"}</td></tr>)}</tbody>
    </table>
    <button className="analysis-action" type="button" data-decision-download="" onClick={save}>{w.download}</button>
    {failed&&<p role="alert">{w.retry}</p>}
  </details>;
}

export function DualDecision({review,visible,jump}:Props) {
  const w=useDualDecisionText();
  const [draft,edit]=useState(preset);
  const [marks,mark]=useState<Marks>({selected:[]});
  const [revision,reset]=useState(0);
  const {targets,errors}=useMemo(()=>readTargets(draft),[draft]);
  const decision=useMemo(()=>targets?dualDecision(review,marks.selected,targets):null,[review,marks.selected,targets]);
  const selected=new Set(marks.selected);
  return <details className={pane.row+" "+css.panel} data-dual-decision="">
    <summary>{w.heading}</summary>
    <p>{w.note}</p>
    <details className={pane.row} data-mark-panel="" key={revision}>
      <summary>{w.required} · {marks.selected.length}</summary>
      <p>{w.markHelp}</p>
      <div className={pane.flex}>
        <button type="button" className="analysis-action" data-mark-all="" disabled={visible.every(row=>selected.has(row.expected.line))}
          onClick={()=>mark(markRows(marks,visible.map(row=>row.expected.line),"add"))}>
          {w.add} · {visible.length}
        </button>
        <button type="button" className="analysis-action" data-mark-clear="" disabled={!marks.selected.length}
          onClick={()=>mark(markRows(marks,[],"clear"))}>{w.clear}</button>
        <button type="button" className="analysis-action" data-mark-undo="" disabled={!marks.previous}
          onClick={()=>mark(markRows(marks,[],"undo"))}>{w.undo}</button>
      </div>
      <p role="status">{w.selected} · {marks.selected.length} / {review.rows.length}</p>
      <div className={ui.scroll+" "+css.marks} role="group" aria-label={w.required} tabIndex={0}>
        {review.rows.map(r=>{
          const line=r.expected.line;
          return <div className={pane.flex} key={line}>
            <label className={layout.show}>
              <input type="checkbox" data-mark-line={line} checked={selected.has(line)} onChange={()=>mark(markRows(marks,[line],"toggle"))}/>
              #{line} · {w.changes[r.trial]}
            </label>
            <button type="button" className="analysis-action" data-mark-jump={line} onClick={()=>jump(line)}>
              {w.view} #{line}
            </button>
          </div>;
        })}
      </div>
    </details>
    <fieldset className={pane.box+" "+css.controls}>
      <legend>{w.preset}</legend>
      {criteria.map(k=><label key={k}>{w.settings[k]} · {bounds[k][0]}–{bounds[k][1]}
        <input data-threshold={k} type="text" inputMode="numeric" autoComplete="off" value={draft[k]} aria-invalid={errors.includes(k)}
          onChange={e=>edit({...draft,[k]:e.target.value})}/>
      </label>)}
    </fieldset>
    <p>{w.policyHelp}</p>
    <button type="button" className="analysis-action" data-decision-reset="" onClick={()=>{
      mark({selected:[]});edit(preset);reset(v=>v+1);
    }}>{w.reset}</button>
    {decision ? <>
      <div className={css.actions}>
        <span>{w.comparable} · {decision.comparable} / {decision.count}</span>
        {!!decision.unpaired && <span>{w.unpaired} · {decision.unpaired}</span>}
        <span>{w.requiredPasses} · {decision.base.requiredPasses} / {decision.count}</span>
        <span>{w.requiredGain} · {decision.base.requiredGain}</span>
      </div>
      {decision.changed && <p className={layout.fault} role="status" data-decision-changed="">{w.trialNote}</p>}
      <div className={css.columns}>
        {modes.map(mode=><Verdict key={mode} mode={mode} decision={decision} w={w} jump={jump}/>)}
      </div>
      <PortableCounts decision={decision} w={w} key={"counts-"+revision}/>
    </>:<p role="alert" className={layout.fault}>{w.invalid}</p>}
  </details>;
}
