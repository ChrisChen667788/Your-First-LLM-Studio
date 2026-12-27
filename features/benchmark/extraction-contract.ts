// Fixed public examples only. Neither the prompt nor the schema is supplied by the user.
export const extractionTasks=[
  {text:"Paid 12.40 US dollars. No note. Paper copy requested.",amount:12.4,currency:"USD",status:"PAID",note:null,paper:true},
  {text:"Due 86.05 Chinese yuan. Note: BLUE. Paper copy declined.",amount:86.05,currency:"CNY",status:"DUE",note:"BLUE",paper:false},
  {text:"Due 7 US dollars. No note. Paper copy declined.",amount:7,currency:"USD",status:"DUE",note:null,paper:false},
  {text:"Paid 30.09 Chinese yuan. Note: MINT. Paper copy requested.",amount:30.09,currency:"CNY",status:"PAID",note:"MINT",paper:true},
] as const;
export const extractionKeys=["amount","currency","status","note","paper"] as const;
export const extractionFormat={
  type:"json_schema", json_schema:{name:"receipt_v1", schema:{
    type:"object",properties:{
      amount:{type:"number"},currency:{type:"string",enum:["USD","CNY"]},
      status:{type:"string",enum:["PAID","DUE"]},note:{type:["string","null"]},paper:{type:"boolean"},
    },required:["amount","currency","status","note"],additionalProperties:false,
  }},
} as const;
export function extractionPrompt(task:number) {
  const row=extractionTasks[task-1];
  if(!row) throw Error("Invalid task");
  return "Extract this fictional receipt as one bare JSON object. Required fields: amount (number in major currency units, plain decimal, at most two fractional digits), currency (USD or CNY), status (PAID or DUE), note (exact note text without punctuation or null if absent). Optional field: paper (true if requested, false if declined). No other fields.\n"+row.text+" /no_think";
}
