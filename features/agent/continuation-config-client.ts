import { z } from "zod";
import { chatInput, installed, localReserve } from "./continuation-config";
import type { Answer, Message } from "./continuation-types";

async function post(payload:unknown,signal:AbortSignal){
  signal.throwIfAborted();
  const response=await fetch("/api/agent/continuation",{
    method:"POST",signal,cache:"no-store",redirect:"error",mode:"same-origin",
    headers:{"content-type":"application/json","x-studio-lab":"continuation"},
    body:JSON.stringify(payload),
  });
  if(!response.ok)throw Error("local");
  const result:unknown=await response.json();
  signal.throwIfAborted();
  return result;
}
export async function localChoices(signal:AbortSignal){
  const {models}=z.strictObject({models:z.array(installed).max(512)}).parse(await post({action:"catalog"},signal));
  if (new Set(models.map(v=>v.model.toLowerCase())).size!==models.length) throw Error("list");
  return models;
}
export async function runLocal(input:Message[],model:string,reserve:number,signal:AbortSignal,fingerprint?:string):Promise<Answer>{
  if(!fingerprint || reserve!==localReserve || !chatInput(input))throw Error("blocked");
  const messages=input.map(({role,content})=>({role,content}));
  return z.strictObject({text:z.string().min(1).max(60000),truncated:z.boolean()}).parse(
    await post({action:"run",model,reserve,fingerprint,input:messages},signal));
}
