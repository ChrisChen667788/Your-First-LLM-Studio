import * as T from "three";
import { RoundedBoxGeometry } from "../node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js";

const tau = Math.PI*2, cos = Math.cos, sin = Math.sin;
export const clamp = n => Math.min(1, Math.max(n,0));
export const ease = n => { n=clamp(n); return n*n*(3-2*n) };
export const out = n => 1-(1-clamp(n))**4;
export const paper = "#f4f4ea", lime = "#c6ff54", ink = "#101311", red = "#ff593d";
const canvas = (w,h,paint) => {
  const c = document.createElement('canvas'); c.width=w; c.height=h;
  paint(c.getContext('2d'), w,h);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace=T.SRGBColorSpace; tex.anisotropy=8; return tex;
};
const mat=(color,metalness=0,roughness=.34, extra={}) =>
  new T.MeshStandardMaterial({color,metalness,roughness,...extra});
const black=mat('#1b201f',.62,.3), coated=mat('#353937',.64,.27),
  chrome=mat('#d0d5d3',.98,.2), edge=mat('#979f9c',.93,.29),
  obsidian=mat('#101312',.45,.36), green=mat(lime,.05,.34,{emissive:'#324008'}),
  vermilion=mat(red,.12,.32), ceramic=mat('#dddcd0',.08,.42);
const group = (parent,x=0,y=0,z=0) => {
  const g=new T.Group();parent.add(g);g.position.set(x,y,z);return g;
};
function mesh(p, geo, material,x=0,y=0,z=0) {
  const m=new T.Mesh(geo,material); m.position.set(x,y,z);p.add(m);return m;
}
function box(p,w,h,d,m,x,y,z,r=.04){
  if (![w,h,d,x,y,z,r].every(Number.isFinite)) throw Error("Invalid part dimensions");
  return mesh(p, r?new RoundedBoxGeometry(w,h,d,3,r):new T.BoxGeometry(w,h,d),m,x,y,z)
}
// HDR studio reflectors. A grazing strip reveals the tooling on the machined edges.
function studio(renderer,scene){
  const w=768,h=384,d=new Float32Array(w*h*4);
  const box=(x,c,r)=>ease(6*(1-Math.abs(x-c)/r));
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const u=i/w,v=j/h,k=(j*w+i)*4;
    const light= .042 + .24*v + 4.2*box(u,.14,.082)*box(v,.57,.33)
        + 5*box(u,.44,.036)*box(v,.42,.37) + 7*box(u,.75,.115)*box(v,.78,.08)
        + 4*box(u,.927,.012)*box(v,.4,.25) + 1.7*box(v,.18,.019)
        + 2.8*box(v,.96,.07);
    d[k]=light*.97;d[k+1]=light;d[k+2]=light*1.02;d[k+3]=1;
  }
  const source=new T.DataTexture(d,w,h,T.RGBAFormat,T.FloatType);
  source.mapping=T.EquirectangularReflectionMapping;source.needsUpdate=true;
  const gen=new T.PMREMGenerator(renderer);
  scene.environment=gen.fromEquirectangular(source).texture;scene.environmentIntensity=.68;
  gen.dispose(); source.dispose();
  const key=new T.DirectionalLight(0xfff7e7,1.88);key.position.set(-4,7,3.5);
  const rim=new T.DirectionalLight(0xd8f6ff,1.52);rim.position.set(3,2,-4);
  scene.add(key,rim,new T.HemisphereLight(0xfaffff,0x87795f,.33));
}
function barcode(c,x,y,w,h) {
  let a=0;
  for(let j=0;a<w;j++){
    const b=2+((j*157 ^ j*63+73)%5)*2;
    c.fillRect(x+a,y,b,h);a+=b+3+((j*57 ^ 23*j)%6);
  }
}
function print(c,str,x,y,size=42,style='500',font='Plex',align='left'){
  c.font=style+' '+size+'px '+font+', "PingFang SC", sans-serif';c.textAlign=align;c.fillText(str,x,y)
}
function paperStock(c,w,h,base) {
  c.fillStyle=base;c.fillRect(0,0,w,h);
  let seed=171;
  const r=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
  const b=c.getImageData(0,0,w,h);
  for(let i=0;i<b.data.length;i+=4){
    const v=(r()-.5)*18; for(let j=0;j<3;j++) b.data[i+j]+=v;
  }
  c.putImageData(b,0,0);
}
// The front of the device faces +Z. Keys travel on their own local axes.
function decal(g,w,h,z,paint,x=0,y=0,solid=false) {
  const tx=canvas(Math.round(w*340),Math.round(h*340),(c,W,H)=>{
    c.scale(W/w,H/h);c.translate(w/2,h/2);paint(c);
  });
  return mesh(g,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({
    map:tx,transparent:!solid,depthWrite:solid
  }),x,y,z);
}
function glyph(c,s,x,y,sz,col,font='Man',align='center'){
  c.fillStyle=col;
  print(c,s,x,y,sz,font==='Man'?800:500,font,align);
}
function screw(g,x,y,z) {
  mesh(g,new T.CylinderGeometry(.063,.066,.03,40),edge,x,y,z).rotation.x=Math.PI/2;
  box(g,.083,.016,.009,black,x,y,z+.016,.004).rotation.z=x;
}
function cap(g,x,y,w,h,label,sub,m,fg=ink){
  const slot=group(g,x,y);
  box(slot,w+.028,h+.028,.105,obsidian,0,0,.04,.052);
  box(slot,w-.13,h-.13,.17,coated,0,0,.114,.075);
  const button=group(slot);
  box(button,w-.34,h-.34,.3,black,0,0,.196,.099);
  box(button,w-.036,h-.036,.45,m,0,0,.457,.159);
  box(button,w-.19,h-.19,.25,m,0,0,.583,.122);
  decal(button,w-.26,h-.26,.71,c=>{
    glyph(c,label,0,sub?.137:.234,Math.min(w/(label.length*.88+1),h*.479),fg);
    if(sub)glyph(c,sub,0,h*.297,.145,fg,'Plex');
  });
  return button;
}
function press(t,at) {
  return ease((t-at+.14)/.14)*(1-ease((t-at-.059)/.16));
}
function hero(scene){
  const g=group(scene);
  box(g,4.69,5.13,.72,black,0,0,-.57,.23);
  for(let j=0;j<2;j++)box(g,4.71,5.15,.056,j?obsidian:edge,0,0,-.32+.092*j,.023);
  box(g,4.78,5.22,.41,coated,0,0,-.054,.194);
  box(g,4.49,4.93,.12,black,0,0,.12,.06);
  for(let j=0;j<32;j++)box(g,.058,.038,.35,obsidian,-1.87+.12*j,-2.566,-.57,.012);
  for(const s of [-1,1])for(const k of [-1,1])screw(g,2.167*s,2.363*k,.177);
  const plate=group(g,0,-.411,.18);
  box(plate,4.12,4.04,.081,obsidian,0,0,0,.04);
  const keys=[
    cap(plate,-1.01,.98,1.956,1.895,'0.6B','QWEN3',ceramic),
    cap(plate,1.01,.98,1.956,1.895,'4B','QWEN3',green),
    cap(plate,-1.295,-.98,1.34,1.892,'⇄','A/B',vermilion),
    cap(plate,.709,-.98,2.536,1.892,'↵','RETURN',coated,paper)
  ];
  const strip=group(g,-.52,1.973,.19);
  box(strip,3.04,.694,.126,obsidian,0,0,0,.054);
  decal(strip,2.94,.643,.067,c=>{
    glyph(c,'DEFAULT',-1.30,.09,.28,lime,'Plex','left');
    c.fillStyle=lime;
    for(let j=0;j<3;j++)c.fillRect(1+j*.074,-.167+.123*j,.31-.108*j,.075);
  });
  const leds=Array.from({length:8},(_,i)=>box(strip,.041,.12,.03,green,.103+i*.073,0,.089,.013));
  const knob=group(g,1.625,1.98,.19);
  for(const [r,height,z,m] of [[.439,.1,.05,black],[.399,.31,.22,chrome],[.355,.07,.38,coated],[.311,.038,.424,black]]){
    mesh(knob,new T.CylinderGeometry(r,r,height,80),m,0,0,z).rotation.x=Math.PI/2;
  }
  for(let i=0;i<56;i++){
    const a=i*tau/56;
    box(knob,.021,.024,.237,coated,.396*cos(a),.396*sin(a),.225,.006).rotation.z=a;
  }
  box(knob,.044,.169,.012,green,0,.222,.445,.006);
  return [g,(t,last,view)=>{
    const q=out(t/1.93),u=ease(t/4.8),big=last?.15:.86;
    g.scale.setScalar(1.006+big*(1-q)+.048*u);
    g.position.set(2.75+(last?1.2:2.21)*(1-q),.068+.134*sin(1.066*t),0);
    g.rotation.set(...(view||[-.68+.29*q-.22*u,.76-.53*q+.27*u,(last?.56:-.85)+(last?-.71:.69)*q+.297*u]));
    keys.forEach((b,i)=>b.position.z=.416*(1-q)*(i+1)-.2*(last?press(t,[.36,.71,1.24,2.38][i]):press(t,[1.19,3.61,2.42,.6][i])));
    knob.rotation.z=1.79-2.24*ease((t-.44)/1.31)+1.28*ease((t-2.13)/.57);
    leds.forEach((l,i)=>l.material=i<4+3*sin(t*4)?green:coated);
  }];
}
function shortcuts(scene) {
  const g=group(scene);
  const cells=['Aa','≡','</>'].map((s,i)=>{
    const f=group(g);
    box(f,2.39,2.39,.45,black,0,0,-.235,.16);
    box(f,2.34,2.34,.054,edge,0,0,-.074,.025);
    cap(f,0,0,2.245,2.245,s,['REPLY','NOTES','CODE'][i],[green,ceramic,vermilion][i]);
    return f;
  });
  return [g,t=>{
    cells.forEach((f,i)=>{
      const q=out((t-.589*i)/1.046);
      f.position.set(2.32+[.48,2.02,-.85][i]+5*(1-q),[1.925,-.356,-1.30][i]+.082*sin(t*1.9+i*2),-i*.8);
      f.rotation.set(-.47+.193*sin(t*1.52-i),.36*cos(t+i),.897*(1-q)+[-.19,-.1,.244][i]+.175*sin(t*.82+i));
      f.scale.setScalar(.98+.116*press(t,.56+i*.6));
    });
  }];
}
function consoles(scene,data) {
  const g=group(scene);
  const pair=data.results.map((row,i)=>{
    const m=group(g),accent=i?lime:red;
    box(m,5.26,3.48,.44,coated,0,0,-.2,.167);
    box(m,5.16,3.4,.12,edge,0,0,-.01,.06);
    box(m,5.11,3.346,.162,black,0,0,.056,.078);
    for(let j=0;j<25;j++)box(m,.075,.05,.133,obsidian,1.803-.151*j,-1.709,-.217,.012);
    const lines=row.samples.find(r=>r.caseId==='code').outputText.split('\n');
    decal(m,4.81,3.025,.143,c=>{
      c.fillStyle='#202320';c.fillRect(-2.5,-1.6,5,3.2);
      c.fillStyle='#363b35';c.fillRect(-2.5,-1.6,5,.54);
      for(let j=0;j<3;j++){
        c.fillStyle=j<2?'#90928b':accent;c.beginPath();c.arc(-2.142+j*.193,-1.26,.066,0,tau);c.fill();
      }
      glyph(c,'mean.py',2.19,-1.188,.218,paper,'Plex','right');
      lines.forEach((l,k)=>{
        const highlight=i&&(k===1||k===2);
        glyph(c,l,-2.243,-.59+k*.346,.25,highlight?lime:paper,'Plex','left');
      });
    },0,0,true);
    const badge=group(m,0,-1.102,.16);
    box(badge,4.49,.744,.126,i?green:vermilion,0,0,0,.061);
    decal(badge,4.45,.716,.065,c=>{
      glyph(c,i?'0':'ZeroDivisionError',0,i?.19:.125,i?.542:.368,ink,i?'Man':'Plex');
    });
    return [m,badge];
  });
  return [g,t=>pair.forEach(([m,b],i)=>{
    const d=i?1:-1,f=out((t-i*.286)/.966);
    m.position.set(d*(2.849+2.23*(1-f)),-.217-.317*(1-f),0);
    m.rotation.set(-.089+.051*sin(t*1.24),-d*(.102+.886*(1-f)+.067*sin(t)),d*(1-f)*.217);
    const q=out((t-.85-.767*i)/.504);
    b.visible=!!q;b.scale.y=q;b.position.z=.164+.222*(1-q);
  })];
}
function calendar(scene){
  const g=group(scene);
  box(g,4.28,4.67,.44,black,0,0,-.396,.187);
  for(let n=0;n<10;n++)box(g,4.145,4.432,.041,n%2?ceramic:edge,0,-.043+n*.008,-.151+.046*n,.018);
  const leaf=(obj,day,hr,changed)=>{
    box(obj,4.16,4.48,.086,ceramic,0,0,-.044,.041);
    decal(obj,4.09,4.37,.004,c=>{
      c.fillStyle=paper;c.fillRect(-2.1,-2.21,4.2,4.5);
      c.fillStyle=changed?lime:red;c.fillRect(-2.1,-2.24,4.2,1.408);
      glyph(c,'周会',-1.75,-1.108,.521,ink,'Man','left');
      glyph(c,changed?'THU':'WED',1.772,-1.099,.48,ink,'Plex','right');
      glyph(c,day,0,.568,1.343,ink);
      c.fillStyle=ink;c.fillRect(-1.72,.862,3.44,.018);
      glyph(c,hr,0,1.852,1.039,ink);
    },0,0,true);
  };
  leaf(group(g,0,.015,.378),'周四','10:00',true);
  const hinge=group(g,0,1.918,.51);
  leaf(group(hinge,0,-1.903,0),'周三','15:00',false);
  for(let i=0;i<8;i++){
    const x=(i-3.5)*.479;
    mesh(g,new T.TorusGeometry(.321,.064,20,72),chrome,x,2.28,.31).rotation.y=Math.PI/2;
    box(g,.156,.203,.044,black,x,1.985,.52,.021);
  }
  return [g,t=>{
    const f=out(t/.938),change=ease((t-.637)/.811);
    g.rotation.set(-.262+.233*f,-.417+.315*ease(t/4.8),-.23+.274*f+.07*sin(t));
    g.position.set(3.088+.72*(1-f),-.05-.126*sin(t),0);
    g.scale.setScalar(.897+.187*f+.067*sin(t*1.36));
    hinge.rotation.x=-Math.PI*change;hinge.visible=change<.89;
  }];
}
function savedTask(){
  return canvas(1200,1400,(c,w,h)=>{
    paperStock(c,w,h,paper);
    c.fillStyle=red;c.fillRect(0,0,w,157);
    c.fillStyle=ink;print(c,'RETEST  /  01',61,109,79);
    print(c,'群聊改期',70,378,141,'800','Man');
    print(c,'周四  10:00',66,603,165,'800','Man');
    c.fillRect(68,690,1055,9);
    print(c,'THU    /    WEEKLY MEETING',68,789,62);
  });
}
function archive(scene){
  const g=group(scene), sheets=[];
  const cover=group(g,0,-.84,1.13);
  box(cover,4.38,2.1,.17,black,0,0,0,.077);
  box(cover,4.25,1.97,.12,coated,0,0,.044,.055);
  const logo=canvas(1024,420,(c,w,h)=>{
    c.fillStyle='#242925';c.fillRect(0,0,w,h);
    c.fillStyle=lime;
    print(c,'RETEST',54,212,156,'800','Man');
    c.strokeStyle=lime;c.lineWidth=17;c.beginPath();c.arc(848,157,73,-1.7,3.45);c.stroke();
    c.beginPath();c.moveTo(734,166);c.lineTo(789,110);c.lineTo(835,176);c.fill();
    c.fillStyle=paper;print(c,'FIRST LLM STUDIO',61,347,51);
    barcode(c,694,298,244,53);
  });
  mesh(cover,new T.PlaneGeometry(4,1.64),mat('#ffffff',.25,.53,{map:logo}),0,0,.109);
  box(g,4.35,.19,2.34,black,0,-1.91,0,.09);
  for(const side of [-1,1]){
    box(g,.173,2.1,2.22,black,2.1*side,-.84,0,.075);
    box(g,.197,.106,2.21,green,2.1*side,.17,0,.046);
  }
  const sheetMaterial=mat('#ffffff',0,.69,{map:savedTask()});
  for(let i=0;i<14;i++){
    const focus=i===11,s=group(g,0,-.32,-1.03+.157*i);
    const h=focus?4.47:3.13;
    box(s,3.97,h,.092,focus?vermilion:(i%4===0?green:ceramic),0,0,0,.04);
    if(focus)mesh(s,new T.PlaneGeometry(3.88,h-.06),sheetMaterial,0,0,.047);
    else{
      box(s,1.045,.21,.063,i%3?ceramic:green,-1.387+(i%3)*1.42,1.65,0,.03);
      for(let j=0;j<3;j++)box(s,3.45,.026,.008,coated,0,1.37-.18*j,.051,0);
    }
    sheets.push(s);
  }
  return [g,t=>{
    const f=out(t/1.04);
    g.position.set(2.84,-.68+.2*ease((t-3.27)/1.03),.05);g.scale.setScalar(1.03+.045*ease(t/4.4));
    g.rotation.set(.33+.16*f,-.61+.4*ease(t/4.8),-.13+.17*f);
    sheets.forEach((s,i)=>{
      const k=ease((t-.026*i)/.74);
      s.rotation.x=(i-7)*.012-.036; s.position.y=.28-.029*i+.38*(1-k);
      if(i===11){
        const drop=out((t-.12)/1.18);
        s.position.y=1.59+2.27*(1-drop)-1.13*ease((t-3.27)/1.03);
        s.rotation.z=.28*(1-drop);
      }
    });
  }]
}
export function createObjects(width,height,data) {
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(width,height);
  const scene=new T.Scene();
  studio(renderer,scene);
  const camera=new T.OrthographicCamera(-6.4,6.4,3.6,-3.6,.1,45);
  camera.position.z=17;
  const items=[hero(scene),shortcuts(scene),consoles(scene,data),calendar(scene),null,archive(scene)];
  return (beat,t,view)=>{
    const idx=beat===6?0:beat;
    for(let i=0;i<items.length;i++){
      if(!items[i])continue;
      const [root,set]=items[i];
      root.visible=i===idx;
      if(root.visible)set(t,beat===6,view);
    }
    renderer.render(scene,camera);
    return renderer.domElement;
  }
}
