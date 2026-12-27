import path from "node:path";
import { mkdirSync,writeFileSync } from "node:fs";
import {createHash} from "node:crypto";

const hash = (data:string)=>createHash("sha256").update(data).digest("hex");
export function installModelFixture(root:string,name:string) {
  const dir=path.join(root,"manifests","registry.ollama.ai","library",name);
  const blobs=path.join(root,"blobs");
  mkdirSync(dir,{recursive:true});
  mkdirSync(blobs,{recursive:true});
  const blob=(data:string,kind:string)=>{
    const id=hash(data);
    writeFileSync(path.join(blobs,"sha256-"+id),data);
    return {digest:"sha256:"+id,size:Buffer.byteLength(data),mediaType:"application/vnd.ollama.image."+kind};
  };
  const layers=[blob("GGUF"+name,"model"),blob("template","template")];
  const manifest=JSON.stringify({schemaVersion:2,config:blob("{}","config"),layers});
  writeFileSync(path.join(dir,"tiny"),manifest);
  return {digest:hash(manifest),weights:path.join(blobs,layers[0].digest.replace(":","-"))};
}
