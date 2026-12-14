import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {once} from 'node:events';
import {chromium} from 'playwright';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const here=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(here,'../../..');
const work=path.join(root,'output/one-yuan');
const story=JSON.parse(await readFile(path.join(here,'story.json')));
await mkdir(work,{recursive:true});
const scale=Number(process.env.FILM_SCALE||2);
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=path.resolve(root,'.'+pathname);
    if(![here,path.resolve(here,'../node_modules'),path.resolve(root,'docs/assets/decision-2026-12-13')].some(base=>file.startsWith(base+path.sep)))throw Error('outside');
    const types={'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.json':'application/json'};
    res.setHeader('content-type',types[path.extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  } catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.FILM_BROWSER||'chrome',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist',...(process.platform==='darwin'?['--use-angle=metal']:[])]});
const errors=[];
try {
 const p=await browser.newPage({viewport:{width:1920,height:1080}});
 p.on('pageerror',e=>{console.log(e.message,e.stack);errors.push(e.message)});
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,230))});
 await p.route("**/*",r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await p.goto(origin+'/videos/first-llm-studio-promo/one-yuan/index.html?render&scale='+scale);
 await p.waitForFunction(()=>window.ready,{},{timeout:14000});
 async function frame(t,file,view=null){
   const {jpeg,visible,i}=await p.evaluate(([t,view])=>window.frame(t,.96,view),[t,view]);
   const bytes=Buffer.from(jpeg,'base64');
   if(file)await writeFile(path.join(work,file+'.jpg'),bytes);
   const bad=visible.filter(x=>x.left<0||x.right>1920||x.top<0||x.y>1080);
   assert.equal(bad.length,0,JSON.stringify(bad));
   return bytes;
 }
 if(process.argv.includes('--render')){
   const ff=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate',String(story.fps),'-vcodec','mjpeg','-i','-','-vf','scale=iw:ih:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-crf','14','-preset','veryfast','-movflags','+faststart',path.join(work,'silent.mp4')],{stdio:['pipe','inherit','inherit']});
   const end=once(ff,'close');
   try {
    const start=Date.now();
    for(let n=0;n<story.duration*story.fps;n++){
      const b=await frame(n/story.fps);
      if(!ff.stdin.write(b))await once(ff.stdin,'drain');
      if(n%90===0)console.log(n,((Date.now()-start)*.001).toFixed(1)+'s')
    }
   }finally{ff.stdin.end()}
   assert.equal((await end)[0],0);
 } else {
   const probes=[0,.4,.82,1.72,2.28,3.95,4.57,5.45,10.58,11.94,13.29,16.87,27.01,28.55,30.89,31.77];
   for(let i=0;i<probes.length;i++)await frame(probes[i],'probe'+i);
   const samples=[2.88,8.26,13.36,18.5,22.96,25.33,29.72,34.47];
   for(let i=0;i<samples.length;i++)await frame(samples[i],'f'+i);
   for(let j=0;j<3;j++)await frame(2.88,'angle'+j,[[0,0,0],[.22,-.87,0],[1.36,-.05,0]][j]);
   for(let j=0;j<story.chapters.length;j++){
     const {start}=story.chapters[j]; await frame(start+.13,'cut'+j);
   }
   const first=await frame(2.88);
   assert(!first.equals(await frame(3.11)));await frame(17.03);
   assert(first.equals(await frame(2.88)),'render is not seek stable');
   await p.setViewportSize({width:390,height:844});
   for(let i=0;i<samples.length;i++){
     const box=await p.evaluate(t=>{
       window.draw(t);const rect=document.querySelector('canvas').getBoundingClientRect();
       return [rect.x,rect.y,rect.right,rect.bottom];
     },samples[i]);
     assert(box[0]>=0&&box[1]>=0&&box[2]<=390&&box[3]<=844);
     await p.locator('canvas').screenshot({path:path.join(work,'mobile'+i+'.jpg')});
   }
   const qa={chromium:browser.version(),samples,moving:true,seekStable:true,viewport:[1920,1080],letterbox:[390,844],scale};
   await writeFile(path.join(work,'checks.json'),JSON.stringify(qa,null,2));
   console.log(qa);
 }
 assert.deepEqual(errors,[]);
} finally {await browser.close();server.close()}
