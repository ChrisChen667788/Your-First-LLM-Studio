import {execFileSync as run} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdir,stat} from 'node:fs/promises';
import path from 'node:path';

const dir=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(dir,'../../..');
const work=path.join(root,'output/one-yuan'),pub=path.join(root,'docs/assets/product-tour/one-yuan');
await mkdir(pub,{recursive:true});await mkdir(work,{recursive:true});
const video=path.join(work,'silent.mp4'), mix=path.join(work,'final.wav');
const call=(...args)=>run('ffmpeg',['-loglevel','error','-y',...args],{stdio:'inherit'});
const mp4=path.join(pub,'first-llm-studio.mp4'), gif=path.join(pub,'first-llm-studio.gif');
if(!process.argv.includes('--gif-only')){
  run(process.execPath,[path.join(dir,'mix.mjs'),mix],{stdio:'inherit'});
  const exportFilm=(dest,encode)=>{
    call('-i',video,'-i',mix,'-i',path.join(dir,'zh.srt'),'-i',path.join(dir,'en.srt'),
      '-map','0:v','-map','1:a','-map','2:s','-map','3:s',...encode,
      '-c:a','aac','-ar','48000','-ac','2','-b:a','224k','-c:s','mov_text',
      '-metadata','title=First LLM Studio · 一元之差 / One Yuan Apart',
      '-metadata:s:a:0','language=zho','-metadata:s:s:0','language=zho','-metadata:s:s:1','language=eng',
      '-disposition:s:0','0','-disposition:s:1','0','-movflags','+faststart','-t','36',dest);
  };
  exportFilm(path.join(work,'First-LLM-Studio-master.mp4'),['-c:v','copy']);
  exportFilm(mp4,['-vf','scale=1920:1080:flags=lanczos,format=yuv420p',
    '-c:v','libx264','-crf','16','-preset','medium','-g','60','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709']);
  call('-ss','2.7','-i',video,'-frames:v','1','-pix_fmt','yuvj444p','-q:v','2',path.join(pub,'poster.jpg'));
}
// Cut on action. Opening frame stays legible in readers that disable GIF playback.
const shots=[[2.24,4.40],[7.41,9.57],[10.21,14.38],[27.64,30.70],[32.50,34.66]];
const pick=shots.map(([a,b])=>'between(t,'+a+','+b+')').join('+');
const length=shots.reduce((s,[a,b])=>s+b-a,0);
const clock=shots.map(([a,b],i)=>'if(between(T,'+a+','+b+'),T-'+a+'+'+
  shots.slice(0,i).reduce((s,[l,r])=>s+r-l,0).toFixed(3)+',').join('')+'T'+')'.repeat(shots.length);
for (const [width,fps,colors] of [[900,12,160],[864,10,144],[800,10,128],[768,9,120]]){
 const filter="select='"+pick+"',setpts='("+clock+")/TB',fps="+fps+",trim=duration="+length+",scale="+width+":-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors="+colors+"[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle";
 call('-i',mp4,'-vf',filter,'-loop','0',gif);
 const size=(await stat(gif)).size;
 console.log('Preview',width,fps,colors,size);
 if(size<6*1024*1024)break;
}
