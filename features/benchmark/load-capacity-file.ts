import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { goals, readTargets, type Goal, type Preference, type TargetFields } from "./load-capacity";

export const maxGoalBytes = 1024;
const schema = "studio.capacity-goals.v1";
const units = "ms,percent,qualified-tasks-per-minute";
const preferences = ["near","least","fastest"] as const;
export type GoalChoice = { fields:TargetFields; preference:Preference };
export type GoalKey = Goal | "preference";

function ensure(valid: unknown): asserts valid {
  if (!valid) throw Error("Invalid capacity goals");
}

// Only the six selected values can cross the file boundary. In particular,
// never spread a report, field bag, UI state or imported object into a file.
function payload({fields,preference}:GoalChoice) {
  ensure(fields && goals.every(k=>typeof fields[k]==="string") && preferences.includes(preference));
  const {targets}=readTargets(fields);
  ensure(targets);
  return {
    schema, units, denominator:"planned", visibleMs:targets.visible, answerMs:targets.answer,
    accuracyPercent:targets.accuracy, jointPercent:targets.joint, qualifiedPerMinute:targets.perMinute,
    preference,
  };
}
async function digest(values:ReturnType<typeof payload>) {
  // This detects accidental edits of otherwise valid numbers. It cannot
  // establish who supplied the file or what device it came from.
  const bytes=new TextEncoder().encode(JSON.stringify(values));
  const hash=await globalThis.crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
export async function writeGoalFile(value:GoalChoice) {
  const values=payload(value);
  return {...values,sha256:await digest(values)};
}
export async function readGoalFile(source:string):Promise<GoalChoice> {
  ensure(new TextEncoder().encode(source).length<=maxGoalBytes);
  const raw=source.replace(/^\uFEFF/,"");
  const obj:unknown=JSON.parse(raw);
  ensure(obj && typeof obj==="object" && !Array.isArray(obj));
  const data=obj as Record<string,unknown>;
  const keys=Object.keys(data);
  ensure(countJsonMembers(raw,true)===keys.length);
  const field=(key:string)=>{
    const value=data[key];
    ensure(value===null || Number.isSafeInteger(value));
    return value===null ? "" : String(value);
  };
  const preference=preferences.find(p=>p===data.preference);
  ensure(preference);
  const choice:GoalChoice={
    fields:{visible:field("visibleMs"),answer:field("answerMs"),accuracy:field("accuracyPercent"),
      joint:field("jointPercent"),perMinute:field("qualifiedPerMinute")},
    preference,
  };
  const expected=await writeGoalFile(choice);
  const members=Object.entries(expected);
  ensure(members.length===keys.length && members.every(([k,v])=>Object.hasOwn(data,k) && data[k]===v));
  return choice;
}
export function goalDifferences(current:GoalChoice,next:GoalChoice):GoalKey[] {
  const changed:GoalKey[]=goals.filter(k=>current.fields[k]!==next.fields[k]);
  if(current.preference!==next.preference) changed.push("preference");
  return changed;
}

export type GoalState={
  selected:GoalChoice;
  undo:GoalChoice|null;
  preview:GoalChoice|null;
  pending:number|null;
  status:"ready"|"reading"|"invalid"|"same"|"preview"|"cancelled"|"applied"|"restored"|"saveFailed";
};
export type GoalAction=
  | {type:"edit";choice:GoalChoice}
  | {type:"read";ticket:number}
  | {type:"received";ticket:number;choice:GoalChoice|null}
  | {type:"confirm"|"undo"|"cancel"|"saveFailed"};
export function initialGoals(selected:GoalChoice):GoalState {
  return {selected,undo:null,preview:null,pending:null,status:"ready"};
}
export function changeGoals(state:GoalState,event:GoalAction):GoalState {
  switch(event.type) {
    case "edit": return {...initialGoals(event.choice),status:state.preview||state.pending!==null ? "cancelled" : "ready"};
    case "read": return {...state,preview:null,pending:event.ticket,status:"reading"};
    case "received": {
      // A newer import, edit or cancellation invalidates this operation.
      if(state.pending!==event.ticket) return state;
      const next=event.choice;
      if(!next) return {...state,preview:null,pending:null,status:"invalid"};
      return goalDifferences(state.selected,next).length
        ? {...state,preview:next,pending:null,status:"preview"}
        : {...state,preview:null,pending:null,status:"same"};
    }
    case "confirm": return state.preview
      ? {...initialGoals(state.preview),undo:state.selected,status:"applied"} : state;
    case "undo": return state.undo ? {...initialGoals(state.undo),status:"restored"} : state;
    case "cancel": return {...state,preview:null,pending:null,status:"cancelled"};
    case "saveFailed": return {...state,preview:null,pending:null,status:"saveFailed"};
  }
}
