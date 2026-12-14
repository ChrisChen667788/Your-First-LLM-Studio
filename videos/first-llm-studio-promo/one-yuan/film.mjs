import {createObjects,ink,lime,paper,red,clamp,ease,out} from './objects.mjs';
const json=async path=>(await fetch(path)).json();
const story=await json('./story.json');
const data=story.case;
const [m,l]=await Promise.all(story.summaries.map(async name=>
  (await json('/docs/assets/decision-2026-12-13/'+name+'-summary.json')).data.scenarios[0]));
const s=m.accounting, count=s.baseline.rulePlanned;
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
  if(!short)type("Qwen3   /   4 张收据  ·  4 receipts",1824,1000,26,fg,'right');
}
function intro(t,last=false){
  const col=last?ink:paper;
  if(last){
    mark(91,92,106,ink);
    enter(t,.04,()=>text("First LLM",85,431,183,ink,{tracking:-10,max:900}));
    enter(t,.13,()=>text("Studio",83,630,220,ink,{tracking:-11,max:810}));
    enter(t,.46,()=>{
      text("用你的任务，选你的模型。",94,780,60,ink,{tracking:-1.6});
      text("Your tasks. Your choice of model.",98,848,40,ink,labelOpts);
      type("GitHub   ↗   ChrisChen667788 / Your-First-LLM-Studio",99,1000,26,ink);
    });
  }else{
    identity(true);
    enter(t,-.38,()=>text("新模型，",84,436,171,col,{tracking:-7}));
    enter(t,-.11,()=>text("值得换吗？",84,635,174,lime,{tracking:-8,max:900}),80);
    enter(t,-.04,()=>text("Should you switch models?",97,740,54,col,{weight:600,tracking:-1.3}),39);
    enter(t,1.64,()=>{
      line(98,865,66,6,lime);
      text("拿自己的题，测本地模型。",98,947,48,paper,{weight:600});
    });
  }
}
function receipt(t) {
  identity(false);
  enter(t,0,()=>{
    text("同一张收据",88,367,110,ink,{tracking:-4});
    text("One receipt. Two models.",97,434,44,ink,labelOpts);
  });
  enter(t,.37,()=>text('¥'+data.paid,87,689,197,ink,{tracking:-10}));
  enter(t,1.52,()=>text('− '+data.refund,459,689,197,ink,{tracking:-10}));
  enter(t,2.78,()=>{
    line(100,774,670,5,ink); text('实付多少？',91,904,88,ink,{tracking:-2});
    text("Net paid?",771,900,43,ink,{align:'right',weight:600});
  });
  footer(false,true);
}
const center={align:'center'};
function answers(t){
  identity(true);
  enter(t,.06,()=>text("一元之差",960,131,79,paper,center));
  enter(t,.13,()=>type("ONE YUAN APART",960,184,29,lime,'center'));
  for(const [i,x] of [0,1].map(i=>[i,960+(i?1:-1)*428])){
    enter(t,i*.34,()=>text(i?'Qwen3 4B':'Qwen3 0.6B',x,258,50,paper,center),5);
    enter(t,i*1.32+1.35,()=>text(i?"✓  金额正确   /   Correct":"×  少算一元   /   ¥1 short",x,897,48,i?lime:red,center));
  }
  footer(true);
}
function checks(t){
  identity(false);
  enter(t,-.05,()=>text("加上 LoRA 呢？",92,278,100,ink,{tracking:-4}));
  text("Qwen3 0.6B  +  LoRA",1820,121,34,ink,{align:'right'});
  for(let i=0;i<2;i++){
    const y=i?716:467, value=i?l.accounting.candidate.strictPassed:data.formatPasses;
    enter(t,i*1.52+.05,()=>{
      text(i?"金额正确":"格式合格",96,y-9,66,ink,{tracking:-2});
      text(i?"Correct amount":"Valid JSON",98,y+47,34,ink,labelOpts);
      text(value+'/'+count,512,y+30,135,ink,{tracking:-6,max:295});
    });
  }
  enter(t,2.66,()=>{
    text("格式全对，金额仍差一元。",96,914,59,ink,{tracking:-1.5});
    text("Valid JSON. Still ¥1 off.",1824,910,39,ink,{align:'right',weight:600});
  });
  footer(false);
}
function wait(t) {
  identity(true);
  const a=s.baseline,b=s.candidate;
  const diff=b.attemptedRequestMs-a.attemptedRequestMs;
  const finish=ease((t-4.20)/.29);
  enter(t,.01,()=>{
    c.save();c.globalAlpha=1-finish; c.translate(0,-72*finish);
    text('多答对一题',90,311,115,paper,{tracking:-6});
    enter(t,2.07,()=>text('四题共多等 '+diff+' ms',735,311,105,lime,{tracking:-5}),42);
    c.restore()
  });
  enter(t,4.50,()=>{
    text('这次，先不换。',88,308,115,lime,{tracking:-4});
    text("未达到预设换用条件",1818,259,51,paper,{align:'right',weight:600});
    text("Keep the current model for now.",1818,323,35,paper,{align:'right',weight:600});
  },56);
  for(const [i,row] of [a,b].entries()){
    const y=524+i*238, start=.08+i*.44;
    const fg=i?lime:paper;
    enter(t,start,()=>{
      text(i?'Qwen3 4B':'Qwen3 0.6B',96,y,59,paper,{tracking:-2});
      text(row.strictPassed+'/'+row.rulePlanned,692,y,96,fg,{align:'right',tracking:-4});
      text(row.attemptedRequestMs.toLocaleString('en-US')+' ms',1823,y,85,fg,{align:'right',tracking:-4});
    });
    const n=138, length=row.attemptedRequestMs/b.attemptedRequestMs*n;
    for(let k=0;k<n;k++){
      const x=97+12.55*k;line(x,y+45,8,58,'#303632');
      const f=out((t-start-.18-k*.009)/.57);
      if(k<length&&f)line(x,y+45+29*(1-f),8*Math.min(1,length-k),58*f,fg);
      const tick=clamp(1-Math.abs(t-1.34-.58*i-.013*k)/.25);
      if(tick>0&&k<length)line(x,y+45-16*tick,8*Math.min(1,length-k),58+32*tick,i?paper:lime);
    }
  }
  text("四题答对数  /  请求耗时合计",96,920,33,'#c4c9bf',labelOpts);
  text("Correct out of four   /   Total request time",1822,920,35,'#c4c9bf',{align:'right',weight:600});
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
  if(i===1)shadow(1406,628,531,1067,.42,-.13);
  if(i===3)for(let n=0;n<8;n++)shadow(1151+202*(n%4),517+(n<4?0:243),150,130,.27);
  if(i===5)shadow(1404,933,546,138,.34);
  c.drawImage(obj,0,0,W,H);
  if(i===0||i===6)intro(t,i===6);
  if(i===1)receipt(t);
  if(i===2)answers(t);
  if(i===3)checks(t);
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
