import { closeSync, fsyncSync, openSync, writeFileSync } from "node:fs";

// Reserve before touching a model, so two runs cannot spend the same budget
// on a destination that only one can keep. Never truncate or follow a link.
export function reserveProbeOutput(filename?:string): (text:string)=>void {
  if(filename===undefined) return text=>console.log(text);
  if(!/^[a-z0-9-]{1,96}\.json$/.test(filename)) throw Error("Invalid report filename.");
  const fd=openSync(filename,"wx",0o600);
  let written=false;
  return text=>{
    if(written) throw Error("Report already written.");
    written=true;
    try {
      writeFileSync(fd,text+"\n","utf8");
      fsyncSync(fd);
    } finally { closeSync(fd); }
  };
}
