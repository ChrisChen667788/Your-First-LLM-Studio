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
  return mesh(p, r?new RoundedBoxGeometry(w,h,d,3,r):new T.BoxGeometry(w,h,d),m,x,y,z)
}
function axle(p,r,l,x,y,z,m){
  const a=mesh(p,new T.CylinderGeometry(r,r,l,112),m,x,y,z);a.rotation.z=Math.PI/2;return a;
}
function ring(p,x,r,w,m){
  const a=mesh(p,new T.TorusGeometry(r,w,10,100),m,x);
  a.rotation.y=Math.PI/2;return a;
}
// HDR studio reflectors. A grazing strip reveals the tooling on the roller edge.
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
function ticketTexture(data,kind) {
  return canvas(1200,1800,(c,w,h)=>{
    const archive=kind==='archive',roll=kind==='roll';
    paperStock(c,w,h,archive?'#eff0ea':'#fffdf4');
    c.fillStyle=archive?red:lime;c.fillRect(0,0,w,146);
    c.fillStyle=ink;
    print(c,archive?'RETEST    /    01':'FIRST LLM STUDIO',78,97,60,'800','Man');
    print(c,archive?'旧错复测':'LOCAL',1125,96,49,'500','Plex','right');
    c.fillRect(76,223,1040,5);
    c.save(); c.translate(80,275);
    for(let i=0;i<3;i++)c.fillRect(16*i,32*i,118-32*i,21);
    c.restore();
    print(c,'QWEN3    /    MLX',1118,334,48,'500','Plex','right');
    if(archive){
      print(c,'原答',80,587,103,'600','Man');print(c,'应付',690,587,103,'600','Man');
      c.fillStyle='#ce351e';print(c,'¥'+data.wrong,67,850,216,'800','Man');c.fillStyle=ink;
      print(c,'¥'+data.right,664,850,216,'800','Man');
      c.fillRect(573,465,6,409);
      c.fillRect(76,964,1040,5);
      print(c,'退款    /    REFUND',76,1122,70);
      print(c,'¥'+data.paid+'   −   ¥'+data.refund,67,1387,179,'800','Man');
      barcode(c,80,1500,1038,148);
      return;
    }
    print(c,'退款收据',68,529,115,'700','"PingFang SC"');
    print(c,'REFUND',1118,517,50,'500','Plex','right');
    c.fillRect(76,595,1040,5);
    const amounts=[['原付  PAID',data.paid],['退款  REFUND',data.refund]];
    for (let i=0;i<2;i++){
      const y=757+155*i;
      print(c,amounts[i][0],83,y,63);
      print(c,(i?'− ':'')+'¥ '+amounts[i][1]+'.00',1118,y,87,'500','Plex','right');
    }
    for(let j=0;j<29;j++)c.fillRect(80+36*j,1000,21,5);
    print(c,'实付',78,1162,72,'600','Man'); print(c,'TOTAL',80,1235,48);
    print(c,'¥  ?',1121,1244,218,'800','Man','right');
    c.fillRect(76,1320,1040,6); barcode(c,80,1386,1038,141);
    print(c,'01    2026  12  13',80,1614,50);
    print(c,'CN    /    RMB',1112,1614,50,'500','Plex','right');
    if(roll){for(let j=0;j<38;j++) c.fillRect(32*j,1742,18,3)}
  })
}
function shadeTex(tex,flip=false){
  return mat('#eeeede',0,.68,{side:T.DoubleSide,map:tex,vertexColors:true,
      emissive:flip?'#070704':'#030302'});
}
// A continuous strip with distance-based UVs, not a displaced flat card.
function strip(p,points,width,material,torn=false) {
  const geo=new T.BufferGeometry(),pos=[],uv=[],colors=[],indices=[];
  let dist=0,prev;
  for(const [i,[y,z,ao]] of points.entries()){
    if(prev)dist+=Math.hypot(prev[0]-y,prev[1]-z);
    prev=[y,z];
    for(let n=0;n<2;n++){
      pos.push((n-.5)*width,y,z);uv.push(n,1-dist/(width*1.5));
      colors.push(ao,ao,ao);
    }
    const j=2*i;if(i)indices.push(j-2,j,j-1,j-1,j,j+1);
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(indices);
  geo.computeVertexNormals();
  if(torn){
    material.map.repeat.y=width*1.5/dist;
    material.map.offset.y=1-material.map.repeat.y;
  }
  else {material.map.wrapT=T.RepeatWrapping;material.map.needsUpdate=true}
  return mesh(p,geo,material);
}
function roller(p,y,z,shaft,bright){
  const g=group(p,0,y,z);
  axle(g,.865,3.72,0,0,0,shaft);
  for(let sign of [-1,1]){
    const side=group(g);side.rotation.y=sign===1?0:Math.PI;
    axle(side,.91,.115,1.785,0,0,black);ring(side,1.827,.882,.024,chrome);
    axle(side,.858,.115,1.86,0,0,edge);
    ring(side,1.923,.837,.024,chrome);
    axle(side,.82,.048,1.929,0,0,obsidian);
    ring(side,1.95,.732,.021,bright?green:chrome);
    for(let i=0;i<13;i++)ring(side,1.956,.315+i*.026,.008,i%3?coated:black);
    axle(side,.307,.052,1.964,0,0,chrome);
    axle(side,.24,.045,2.006,0,0,black);
    ring(side,2.027,.205,.01,edge);
    axle(side,.134,.014,2.035,0,0,bright?green:coated);
    box(side,.032,.04,.162,obsidian,2.04,0,0,.009);
    for(let j=0;j<48;j++){
      const t=tau*j/48;
      const m=mesh(side,new T.BoxGeometry(.012,j%4?.036:.09,.017),j===0?green:edge,1.959,.694*cos(t),.694*sin(t));
      m.rotation.x=t;
    }
  }
  return g;
}
function hero(scene,data){
  const g=group(scene), top=roller(g,.91,.39,black,false), bottom=roller(g,-.91,-.39,coated,true);
  const face=ticketTexture(data,'roll');
  const path=[];
  for(let i=0;i<35;i++)path.push([1.81+.0019*(34-i)**2,.39-(35-i)*.09,.96]);
  for(let i=0;i<=96;i++){
    const a=i*Math.PI/96;
    path.push([.91+.9*cos(a),.39+.9*sin(a),1-.73*ease((i-60)/36)]);
  }
  for(let i=1;i<22;i++) path.push([.01-.02*i/22,.39-.78*i/22,.19]);
  for(let i=0;i<=96;i++){
    const a=i*Math.PI/96;
    path.push([-.91+.9*cos(a),-.39-.9*sin(a),.28+.66*ease(i/50)]);
  }
  for(let i=1;i<=65;i++){
    const t=i/65;
    path.push([-1.81-1.3*t**4,-.39+3.65*t,.22+.77*ease(t*1.6)]);
  }
  strip(g,path,3.38,shadeTex(face));
  for(let j=0;j<108;j++){
    const a=tau*j/108;const m=mesh(bottom,new T.BoxGeometry(3.38,.03,.021),j%9?black:edge,0,.858*cos(a),.858*sin(a));
    m.rotation.x=a;
  }
  for(const side of [-1,1])for(let i=0;i<4;i++) {
    axle(bottom,.877,.033,side*(1.55-i*.058),0,0,i===2?green:edge);
  }
  const id=canvas(1536,240,(c,w,h)=>{
    c.fillStyle=lime;c.fillRect(0,0,w,h);c.fillStyle=ink;
    print(c,"FIRST LLM STUDIO",60,166,140,'800','Man');
    print(c,"↗",1466,174,148,'600','Man','right');
  });
  const decal = [];
  for (let j=0;j<=36;j++){
    const angle=.231-.462*j/36;
    decal.push([.892*sin(angle),.892*cos(angle),1]);
  }
  strip(bottom,decal,2.63,shadeTex(id),true);
  return [g,(t,last,view)=>{
    const f=out(t/1.52);
    const rot=last?.17:0;
    g.rotation.set(.32+.14*(1-f)+.047*sin(t*.94)+rot,-.64+.43*(1-f)+.14*cos(t*.7)-(last?.21:0),-.24-.34*(1-f)+.055*t,'YXZ');
    if(view)g.rotation.set(...view);
    const s=1+.86*(1-f) + .07*sin(t*.83) + (last?0:.5*ease((t-4.25)/.62));
    g.scale.setScalar(s);g.position.set(2.67+1.65*(1-f)+.6*ease((t-4.24)/.62),.04+.5*(1-f),0);
    const shift=(.83*ease(t/2.2)+.045*t +.33*ease((t-3.92)/.9));
    face.offset.y=shift+.17;
    top.rotation.x=shift*5.07/.9;bottom.rotation.x=-1.40+1.04*shift-.055*t;
  }]
}

// Paper exits a curved feed slot. The occlusion band follows the aperture.
function thermal(scene,data){
  const g=group(scene), sheet=group(g);
  const m=shadeTex(ticketTexture(data,'single'));
  const path=[];
  for(let i=0;i<=130;i++){
    const t=i/130;
    path.push([2.82-t*5.73, .19+.05*sin(t*9)+.44*ease((t-.79)/.29),.96]);
  }
  strip(sheet,path,3.87,m,true);
  box(g,4.83,7.85,.3,coated,0,.48,-.09,.14);
  for(const s of [-1,1]){
    box(g,.135,7.71,.14,black,2.162*s,.48,.06);
    box(g,.065,7.63,.075,edge,2.27*s,.48,.043);
  }
  box(g,4.98,2.62,1.36,black,0,4.21,.24,.21);
  box(g,4.85,.22,.62,obsidian,0,2.92,.41,.08);
  box(g,4.26,.09,.17,edge,0,2.96,.72,.03);
  box(g,.56,.055,.13,green,1.8,3.31,.913,.024);
  for(let i=0;i<24;i++)box(g,.025,.41,.046,coated,-2+i*.079,3.44,.92);
  return [g,t=>{
    const f=out(t/1.47);
    sheet.position.y=(1-f)*5.98-.10*sin(t*1.2);
    g.rotation.set(.18-.16*f,-.23+.06*t,.13-.12*(1-f)-.026*t);
    g.position.set(2.83,.02-(1-f)*1.65,.1);
    g.scale.setScalar(.975+.067*t/4.8);
  }];
}
function flap(scene,data){
  const g=group(scene), digits=[];
  const plane=(parent,w,h,z,m)=>mesh(parent,new T.PlaneGeometry(w,h),m,0,0,z);
  // Revolving digit faces share their pivot across the mechanical seam.
  const printed=(s,color,fg)=>{
    const texture=canvas(512,680,(c,w,h)=>{
      const grd=c.createLinearGradient(0,0,0,h);
      grd.addColorStop(0,color);grd.addColorStop(.499,color);grd.addColorStop(.50,'#101211');grd.addColorStop(.507,'#101211');grd.addColorStop(.508,color);grd.addColorStop(1,color);
      c.fillStyle=grd;c.fillRect(0,0,w,h);
      c.fillStyle=fg;
      print(c,s,255,536,557,'800','Man','center');
      c.fillStyle='#0e0e0e';c.fillRect(0,336,w,9); c.fillStyle='#ffffff45';c.fillRect(0,345,w,3);
      const shade=c.createLinearGradient(0,0,0,h);
      shade.addColorStop(0,'#ffffff10');shade.addColorStop(.488,'#06070018');
      shade.addColorStop(.51,'#06070035');shade.addColorStop(1,'#06070006');
      c.fillStyle=shade;c.fillRect(0,0,w,h);
    });
    return mat('#ffffff',.04,.62,{map:texture})
  }
  const empty=printed('–','#282d2b','#939894');
  for(let i=0;i<4;i++){
    const x=[-4.33,-1.85,1.85,4.33][i];
    if(i%2===0){
      box(g,5.12,3.59,.66,coated,x+1.24,0,-.45,.21);
      box(g,5.04,3.53,.65,obsidian,x+1.24,0,-.413,.16);
    }
    const pivot=group(g,x,0,0),color=i<2?red:lime;
    box(pivot,2.392,3.22,.14,i<2?vermilion:green,0,0,0,.065);
    const p=plane(pivot,2.33,3.14,.071,printed(String(i<2?data.wrong:data.right)[i%2],color,ink));
    const back=plane(pivot,2.34,3.15,-.072,empty);back.rotation.x=Math.PI;
    for(let dir of [-1,1]){
      box(g,.115,.344,.15,black,x+dir*1.173,0,.084,.036);
      box(g,.065,.236,.072,edge,x+dir*1.186,0,.156,.028);
    }
    digits.push(pivot);
  }
  return [g,t=>{
    digits.forEach((pivot,i)=>{
      const delay=(i<2?.73:2.02)+.092*(i%2);
      pivot.rotation.x=(1-ease((t-delay)/.62))*Math.PI;
    });
    g.position.set(0,-.02-.28*(1-out(t/1.1)),0);g.scale.setScalar(.898+.028*t/4.8+.02*(1-out(t/.92)));
    g.rotation.set(.22*(1-out(t/1.28))-.02,-.1*(1-out(t/1.37)),0);
  }];
}
function testStack(scene) {
  const g=group(scene), tiles=[];
  const marks=[true,false].map(ok=>mat('#ffffff',0,.55,{map:canvas(384,384,(c,w,h)=>{
    c.fillStyle=ok?lime:red;c.fillRect(0,0,w,h);c.lineWidth=38;c.strokeStyle=ink;c.beginPath();
    if(ok){c.moveTo(83,187);c.lineTo(159,263);c.lineTo(303,117)}
    else{c.moveTo(101,101);c.lineTo(283,283);c.moveTo(283,101);c.lineTo(101,283)}
    c.stroke();
  })}));
  for(let i=0;i<8;i++){
    const top=i<4,x=-.445+1.346*(i%4),y=top?.63:-1.03;
    const tile=group(g,x,y,0);
    box(g,1.294,1.318,.54,black,x,y,-.379,.12);
    box(tile,1.219,1.219,.445,i===7?vermilion:green,0,0,0,.125);
    mesh(tile,new T.PlaneGeometry(1.087,1.087),marks[+(i===7)],0,0,.224);
    box(tile,1.074,1.074,.046,ceramic,0,0,-.226,.025);
    tiles.push(tile);
  }
  return [g,t=>{
    g.position.set(1.56,.17,0);
    g.rotation.set(.32-.075*ease(t/4),-.22+.22*ease(t/4),.01*(1-ease(t/3)));
    tiles.forEach((tile,i)=>{
      const f=ease((t-.1-(i>=4?1.52:0)-.148*(i%4)-(i===7?.36:0))/.61);
      tile.position.z=.43*sin(f*Math.PI)+(i===7?.19*f:0);
      tile.rotation.x=(1-f)*Math.PI;
    });
  }]
}
function archive(scene,data){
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
  const receipt=mat('#ffffff',0,.69,{map:ticketTexture(data,'archive')});
  for(let i=0;i<14;i++){
    const focus=i===11,s=group(g,0,-.32,-1.03+.157*i);
    const h=focus?4.47:3.13;
    box(s,3.97,h,.092,focus?vermilion:(i%4===0?green:ceramic),0,0,0,.04);
    if(focus)mesh(s,new T.PlaneGeometry(3.88,h-.06),receipt,0,0,.047);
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
  const items=[hero(scene,data),thermal(scene,data),flap(scene,data),testStack(scene),null,archive(scene,data)];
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
