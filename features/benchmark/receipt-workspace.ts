import type { ReceiptFile } from "./structured-report";
import type { ReceiptSide } from "./receipt-comparison";

type Pane={file?:ReceiptFile;pending?:number;failed?:true;previous?:ReceiptFile};
export type ReceiptSlots={A:Pane;B:Pane;revision:number};
export const blankReceipts:ReceiptSlots={A:{},B:{},revision:0};
type Action=
  | {type:"start";side:ReceiptSide;ticket:number}
  | {type:"settle";side:ReceiptSide;ticket:number;file?:ReceiptFile}
  | {type:"clear"|"undo";side:ReceiptSide}
  | {type:"reset"} | {type:"swap"};

// Independent read tickets and a one-slot backup. Errors never uncover an
// earlier measurement as if it came from the newly selected file.
export function receiptReducer(state:ReceiptSlots,action:Action):ReceiptSlots {
  const revision=state.revision+1;
  if(action.type==="reset") return {...blankReceipts,revision};
  if(action.type==="swap") {
    if(!state.A.file || !state.B.file) return state;
    return {A:{file:state.B.file},B:{file:state.A.file},revision};
  }
  const slot=state[action.side];
  const set=(value:Pane)=>({...state,[action.side]:value,revision});
  switch(action.type){
    case "start":return set({pending:action.ticket,previous:slot.file??slot.previous});
    case "settle":{
      if(slot.pending!==action.ticket) return state;
      return set(action.file ? {file:action.file,previous:slot.previous} : {failed:true,previous:slot.previous});
    }
    case "clear":return set({});
    case "undo":return slot.previous ? set({file:slot.previous}) : state;
  }
}
