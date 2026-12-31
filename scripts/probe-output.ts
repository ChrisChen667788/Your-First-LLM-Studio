import { closeSync, fsyncSync, fstatSync, lstatSync, openSync, unlinkSync, writeFileSync } from "node:fs";

type Reserved={write:(text:string)=>void;cancel:()=>void};
function reserve(filename?:string):Reserved {
  let finished=false;
  if(filename===undefined) return {
    write(text){if(finished) throw Error("Already written"); finished=true;console.log(text);},
    cancel(){finished=true;},
  };
  if(!/^[a-z0-9-]{1,96}\.json$/.test(filename)) throw Error("Invalid report filename.");
  const fd=openSync(filename,"wx",0o600);
  function checkReservation(size:number) {
    const own=fstatSync(fd,{bigint:true});
    const path=lstatSync(filename!,{bigint:true,throwIfNoEntry:false});
    if(!path || path.dev!==own.dev || path.ino!==own.ino ||
       path.size!==BigInt(size) || path.nlink!==BigInt(1)) throw Error("Report destination changed.");
  }
  return {
    write(text){
      if(finished) throw Error("Already written");
      finished=true;
      try {
        checkReservation(0);
        const body=Buffer.from(text+"\n");
        writeFileSync(fd,body);
        fsyncSync(fd);
        checkReservation(body.byteLength);
      }
      finally {closeSync(fd);}
    },
    cancel(){
      if(finished)return;
      finished=true;
      // Only remove our own unused reservation, never an existing report.
      try {
        const opened=fstatSync(fd,{bigint:true}),now=lstatSync(filename,{bigint:true,throwIfNoEntry:false});
        if(now && now.dev===opened.dev && now.ino===opened.ino && now.size===BigInt(0))unlinkSync(filename);
      } finally {closeSync(fd);}
    },
  };
}

// A collision on any requested output must abort before any network I/O.
export function reserveOutputs(first?:string,second?:string,third?:string,fourth?:string) {
  if((second && !first)||(third && !second)||(fourth && !third))throw Error("Missing output path");
  const outputs=[reserve(first)];
  try {
    if(second) outputs.push(reserve(second));
    if(third) outputs.push(reserve(third));
    if(fourth) outputs.push(reserve(fourth));
  }catch(error){for(const file of outputs)file.cancel();throw error;}
  return outputs;
}
