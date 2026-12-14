import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(dir,'../../..');
const local='videos/first-llm-studio-promo/one-yuan/';
const media='docs/assets/product-tour/one-yuan/';
const bytes=file=>readFile(path.join(root,file));
const json=async f=>JSON.parse(await bytes(f));
const story=await json(local+'story.json');
const read=async file=>{
  const b=await bytes(file);
  return {file,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
};
const [model,adapter]=story.summaries.map(n=>'docs/assets/decision-2026-12-13/'+n+'-summary.json');
const m=(await json(model)).data.scenarios[0],l=(await json(adapter)).data.scenarios[0],d=story.case;
const article=(await bytes(story.report)).toString();
const audit=article.split('## 一次调用失败')[0];
assert(audit.includes('原支付 '+d.paid+' 元，已退款 '+d.refund+' 元'));
assert(audit.includes('{"amount":'+d.wrong+'}') && audit.includes('答案变成了 `'+d.right+'`'));
assert.equal(d.paid-d.refund,d.right);
assert.equal(d.right-d.wrong,1);
assert(article.includes('回答格式都是 '+d.formatPasses+'/4'));
assert.equal(l.accounting.candidate.strictPassed,3);
assert.equal(l.accounting.baseline.strictPassed,3);
assert.equal(l.bothFailed,1);
assert.equal(m.verdict,'retain');
assert.equal(m.sources,4);
const {baseline:a,candidate:b}=m.accounting;
assert.deepEqual([a.rulePlanned,b.rulePlanned,a.strictPassed,b.strictPassed],[4,4,3,4]);
assert.deepEqual([a.attemptedRequestMs,b.attemptedRequestMs],[565,1564]);
const delta=b.attemptedRequestMs-a.attemptedRequestMs;
assert.equal(delta,999);
const probe=f=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_name,width,height,pix_fmt,nb_frames,channels,sample_rate,avg_frame_rate:stream_tags=language','-of','json',path.join(root,f)],{encoding:'utf8'}));
const files=['first-llm-studio.mp4','poster.jpg','first-llm-studio.gif','review.gif'];
const artifacts=await Promise.all(files.map(async f=>{
  const file=media+f;
  const {streams,format}=probe(file);
  const info=await read(file);
  const [v,s,zh,en]=streams;
  if(f.endsWith('.mp4')){
    assert.deepEqual([v.codec_name,v.width,v.height,v.pix_fmt,Number(v.nb_frames),v.avg_frame_rate,Number(format.duration)],['h264',1920,1080,'yuv420p',story.duration*story.fps,story.fps+'/1',story.duration]);
    assert.deepEqual([s.codec_name,s.channels,s.sample_rate,zh.codec_name,zh.tags.language,en.codec_name,en.tags.language],['aac',2,'48000','mov_text','zho','mov_text','eng']);
    assert(info.bytes<25*1024*1024);
  } else if(f==='poster.jpg')assert(v.width>=1920&&v.width*9===v.height*16);
  else{
    const dur=Number(format.duration);
    assert(v.codec_name==='gif'&&v.width>=760&&Number(v.nb_frames)>50);
    assert(f==='review.gif'?dur>=6&&dur<12:dur>=13&&dur<15);
    assert(info.bytes<6*1024*1024);
  }
  execFileSync('ffmpeg',['-v','error','-xerror','-i',path.join(root,file),'-f','null','-']);
  return {...info,width:v.width,height:v.height,...((f==='poster.jpg')?{frames:1}:{durationSeconds:Number(format.duration),frames:Number(v.nb_frames)})};
}));
const sources=await Promise.all([story.report,model,adapter,'videos/first-llm-studio-promo/package-lock.json',
 ...['story.json','index.html','film.mjs','objects.mjs','render.mjs','package-film.mjs','mix.mjs','soundtrack.mjs','capture-review.mjs','zh.srt','en.srt',
 ...Array.from({length:7},(_,i)=>'voice/'+i+'.flac')].map(f=>local+f)].map(read));
const evidence={kind:'historical-local',date:d.date,hardware:d.hardware,runtime:'MLX',independentReceipts:m.sources,
  amount:{paid:d.paid,refunded:d.refund,baseAndLora:d.wrong,candidate:d.right},
  baseline:'Qwen3-0.6B-MLX-6bit',candidate:'Qwen3-4B-Instruct-2507-4bit',
  correct:[a.strictPassed,b.strictPassed],requestTotalsMs:[a.attemptedRequestMs,b.attemptedRequestMs],deltaMs:delta,
  lora:{validJSON:d.formatPasses,correct:l.accounting.candidate.strictPassed},decision:m.verdict,
  scope:'Four tasks on one Mac. No model ranking. The rollers, counters and file are original illustrations. review.gif replays the saved UI report with edited holds.'};
const contract={schema:'first-llm-studio.one-yuan.v1',title:story.title,story:story.chapters,evidence,
  soundtrack:'Original procedural stereo score and foley. Mandarin narration synthesized using MiniMax speech-2.8-hd, system voice Chinese (Mandarin)_Wise_Women. No voice cloning.',
  artifacts,sources};
const receipt=media+'manifest.json';
if(process.argv.includes('--record')){
 const qa=await json('output/one-yuan/checks.json');
 assert(qa.moving && qa.seekStable && qa.samples.length>=7);
 const ffmpeg=execFileSync('ffmpeg',['-version'],{encoding:'utf8'}).split(' ')[2];
 await writeFile(path.join(root,receipt),JSON.stringify({...contract,render:{node:process.version,ffmpeg,...qa}},null,2)+'\n');
}else{
 const {render,...saved}=await json(receipt);
 assert.deepEqual(saved,contract);
 assert(render.moving&&render.seekStable);
}
console.log('One Yuan Apart verified: '+artifacts.length+' exports, '+sources.length+' inputs, two optional subtitle tracks.');
