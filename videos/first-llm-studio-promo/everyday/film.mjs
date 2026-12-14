import {createObjects,ink,lime,paper,red,clamp,ease,out} from './objects.mjs';
const json=async path=>(await fetch(path)).json();
const story=await json('./story.json');
const data=await json('./trial.json');
const stage=document.querySelector('canvas');
const W=1920,H=1080;
const scale=Number(new URLSearchParams(location.search).get('scale')||1);
stage.width=W*scale;stage.height=H*scale;
const c=stage.getContext('2d',{alpha:false});
c.scale(scale,scale);
await Promise.all(['800 82px Man','600 60px Man','500 32px Plex','600 60px "PingFang SC"'].map(k=>document.fonts.load(k)));
const render=createObjects(stage.width,stage.height,data);
const warm='#f2f1e9';
const line=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
const visible=[];
function text(str,x,y,size,color,opts={}){
  const {font='Man',weight=font==='Man'?800:500,align='left',tracking=0,max=1850}=opts;
  c.font=weight+' '+size+'px '+font+', "PingFang SC","Noto Sans CJK SC","Microsoft Yahei",sans-serif';
  c.letterSpacing=tracking+'px';c.textAlign=align;c.fillStyle=color;
  const metrics=c.measureText(str), w=metrics.width;
  if (w>max+1) throw Error('Type too wide: '+str+' '+w+' > '+max);
  const left=x-(align==='left'?0:align==='center'?w/2:w);
  visible.push({str,left,right:left+w,y,top:y-metrics.actualBoundingBoxAscent});
  c.fillText(str,x,y);return w
}
const type=(str,x,y,h,fg,align='left',max=1800)=>text(str,x,y,h,fg,{font:'Plex',align,max});
function mark(x,y,sz,fg){
  c.save();c.translate(x,y);c.scale(sz/68,sz/68);
  c.transform(1,0,-.27,1,11,0);
  [[0,0,58],[0,20,44],[0,40,25]].forEach(([x,y,w])=>line(x,y,w,13,fg));c.restore();
}
function bg(color,spot,x,y,w,h) {
  line(0,0,W,H,color);
  c.save();c.translate(x,y);c.scale(w,h);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,spot);g.addColorStop(1,spot+'00');
  c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
}
function shadow(x,y,rx,ry,alpha=.51,angle=0){
  c.save();c.translate(x,y);c.rotate(angle);c.scale(rx,ry);
  const g=c.createRadialGradient(0,0,.04,0,0,1);
  g.addColorStop(0,'rgba(0,0,0,'+alpha+')');g.addColorStop(.45,'rgba(5,9,5,'+alpha*.5+')');g.addColorStop(1,'rgba(10,11,8,0)');
  c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore()
}
function enter(t,delay,fn,dy=46,duration=.69) {
  const q=out((t-delay)/duration);
  if(q===0)return;
  c.save();c.translate(0,dy*(1-q));c.globalAlpha*=1-(1-q)**2;fn(q);c.restore();
}
const labelOpts={weight:600,tracking:-.6};
function identity(dark,highlight=true){
  const col=dark?paper:ink;
  mark(94,78,57,highlight&&dark?lime:col);
  text("First LLM Studio",164,119,43,col,{tracking:-1.65});
}
function footer(dark,short=false){
  const fg=dark?'#bdc2bb':'#444940';
  type(data.date+'   /   M1 Max   /   MLX',96,1000,26,fg);
  if(!short)type("Qwen3   /   六道日常题  /  6 tasks",1824,1000,26,fg,'right');
}
function intro(t,last=false){
  const col=last?ink:paper;
  if(last){
    mark(91,92,106,ink);
    enter(t,.04,()=>text("First LLM",85,431,183,ink,{tracking:-10,max:900}));
    enter(t,.13,()=>text("Studio",83,630,220,ink,{tracking:-11,max:810}));
    enter(t,.46,()=>{
      text("选你每天用的模型。",94,780,60,ink,{tracking:-1.6});
      text("Find your everyday model.",98,848,40,ink,labelOpts);
      type("GitHub   ↗   ChrisChen667788 / Your-First-LLM-Studio",99,1000,26,ink);
    });
  }else{
    identity(true);
    enter(t,-.38,()=>text("新模型，",84,436,171,col,{tracking:-7}));
    enter(t,-.11,()=>text("设成默认？",84,635,174,lime,{tracking:-8,max:900}),80);
    enter(t,-.04,()=>text("Make it your default?",97,740,54,col,{weight:600,tracking:-1.3}),39);
    enter(t,1.64,()=>{
      line(98,865,66,6,lime);
      text("用每天的任务，测本地模型。",98,947,48,paper,{weight:600});
    });
  }
}
function tasks(t) {
  identity(false);
  ['回消息','整理纪要','改代码'].forEach((v,i)=>{
    enter(t,.025+i*.64,()=>{
      const y=336+155*i;
      type('0'+(i+1),99,y-19,43,'#535952');
      text(v,189,y,110,ink,{tracking:-5});
      line(99,y+27,692,3,ink);
    });
  });
  enter(t,2.05,()=>{
    text('两套模型，同样六道题。',95,835,65,ink,{tracking:-3});
    text('Two local models. Six everyday tasks.',99,901,38,ink,labelOpts);
  });
  footer(false,true);
}
const center={align:'center'};
function code(t){
  identity(true);
  enter(t,-.11,()=>text("空列表，还报错吗？",960,128,76,paper,center));
  enter(t,.05,()=>type("PYTHON    /    mean([]) → 0",960,192,35,lime,'center'));
  for(let i=0;i<2;i++){
    const x=960+(i?1:-1)*427;
    enter(t,i*.28,()=>text(i?'Qwen3 4B':'Qwen3 0.6B',x,276,50,paper,center),5);
    enter(t,.98+i*.754,()=>text(i?"✓  返回 0   /   Fixed":"×  仍报错   /   Error",x,938,49,i?lime:red,center));
  }
  footer(true);
}
function chat(t){
  identity(false);
  enter(t,-.07,()=>text("周会改到周四。",86,318,112,ink,{tracking:-5}));
  enter(t,.12,()=>text('The meeting moved to Thursday.',97,395,44,ink,labelOpts));
  for(let i=0;i<2;i++){
    const y=553+187*i;
    enter(t,1.06+i*.506,()=>{
      type(i?'Qwen3 4B':'Qwen3 0.6B',99,y-13,37,ink);
      const str=data.results[i].samples.find(r=>r.caseId==='chat').outputText;
      text(str,390,y,78,ink,{tracking:-2});
      line(391,y+18,148,9,red);
    });
  }
  enter(t,2.15,()=>{
    text('都答成了周三。',90,908,77,ink,{tracking:-3});
    text('Both said Wednesday.',659,905,33,ink,labelOpts);
  });
  footer(false,true);
}
function wait(t) {
  identity(true);
  const [a,b]=data.results;
  const diff=(b.avgLatencyMs-a.avgLatencyMs)/1000;
  const finish=ease((t-3.77)/.29);
  enter(t,.01,()=>{
    c.save();c.globalAlpha=1-finish;c.translate(0,-72*finish);
    text('4B 每题平均',90,311,115,paper,{tracking:-5});
    enter(t,.98,()=>text('多等约 '+diff.toFixed(2)+' 秒',800,311,115,lime,{tracking:-5}),42);
    c.restore();
  });
  enter(t,4.07,()=>{
    text('我先不换。',88,308,123,lime,{tracking:-5});
    text('只测了六题，证据不足',1818,259,51,paper,{align:'right',weight:600});
    text('Six tasks. Too soon to switch.',1818,323,36,paper,{align:'right',weight:600});
  },56);
  for(const [i,row] of data.results.entries()){
    const y=524+i*238, start=.08+i*.44;
    const fg=i?lime:paper;
    enter(t,start,()=>{
      text(i?'Qwen3 4B':'Qwen3 0.6B',96,y,68,paper,{tracking:-2});
      type(row.modelIdentity.actualQuantization,610,y-9,42,'#bdc2bb');
      text(Math.round(row.avgLatencyMs)+' ms',1823,y,99,fg,{align:'right',tracking:-4});
    });
    const n=138, length=row.avgLatencyMs/b.avgLatencyMs*n;
    for(let k=0;k<n;k++){
      const x=97+12.55*k;line(x,y+45,8,58,'#303632');
      const f=out((t-start-.18-k*.009)/.57);
      if(k<length&&f)line(x,y+45+29*(1-f),8*Math.min(1,length-k),58*f,fg);
      const tick=clamp(1-Math.abs(t-1.34-.58*i-.013*k)/.25);
      if(tick>0&&k<length)line(x,y+45-16*tick,8*Math.min(1,length-k),58+32*tick,i?paper:lime);
    }
  }
  text("本机六题平均请求耗时，每题各跑一次",96,920,36,'#c4c9bf',labelOpts);
  text("Mean request time  /  One run per task",1822,920,35,'#c4c9bf',{align:'right',weight:600});
  footer(true);
}
function saveCase(t) {
  identity(false);
  enter(t,.01,()=>text("留下错题。",81,421,144,ink,{tracking:-5}));
  enter(t,.21,()=>text("Save the missed case.",97,499,48,ink,labelOpts));
  enter(t,1.22,()=>text("下次自动复测。",84,702,110,ink,{tracking:-4}));
  enter(t,1.45,()=>text("Retest on your next comparison.",97,777,46,ink,labelOpts));
  enter(t,2.4,()=>type("同一项目、题包系列与场景内  /  Same test series",99,988,29,ink));
}
function draw(time,view=null){
  const i=story.chapters.findLastIndex(scene=>time>=scene.start);
  const t=time-story.chapters[i].start;
  const duration=(story.chapters[i+1]?.start??story.duration)-story.chapters[i].start;
  visible.length=0;
  if(i===0||i===2||i===4)bg('#0e100f',i===4?'#16231a':'#354032',i===0?1460:1000,440,1100,850);
  else if(i===6)bg('#ccff5f','#eaff91',1190,460,930,720);
  else bg(warm,'#ffffff',580,440,1200,940);
  const obj=render(i,t,view);
  if(i===0||i===6)shadow(1410,996,532,90,i===6?.32:.65);
  if(i===1)shadow(1372,916,512,91,.22,-.02);
  if(i===3)shadow(1442,945,446,86,.34);
  if(i===5)shadow(1404,933,546,138,.34);
  c.drawImage(obj,0,0,W,H);
  if(i===0||i===6)intro(t,i===6);
  if(i===1)tasks(t);
  if(i===2)code(t);
  if(i===3)chat(t);
  if(i===4)wait(t);
  if(i===5)saveCase(t);
  const leave=ease((t-duration+.27)/.27);
  if([0,3,4,5].includes(i)&&leave){
    const d=leave*2190;
    c.save();c.transform(1,0,-.24,1,0,0);
    line(2180-d,0,2200,1080,i===5?lime:i%2===0?warm:ink);
    line(2180-d,0,57,1080,i===5?ink:lime);
    c.restore()
  }
  return {i,visible:visible.map(v=>({...v}))}
}
window.draw=draw;
window.frame=(t,quality=.95,view=null)=>{
  const meta=draw(t,view);
  return {...meta,jpeg:stage.toDataURL('image/jpeg',quality).split(',')[1]};
};
draw(0); window.ready=true;
if(!location.search.includes('render')){
  const start=performance.now();
  const next=now=>{draw(((now-start)/1000)%story.duration);requestAnimationFrame(next)};
  requestAnimationFrame(next);
}
