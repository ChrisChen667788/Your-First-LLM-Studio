import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function node(file,...args){
  execFileSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url)),...args],{stdio:'inherit'});
}
node('render.mjs');
if(!process.argv.includes('--preview')){
  node('render.mjs','--render');
  node('package-film.mjs');
  node('verify.mjs','--record');
}
