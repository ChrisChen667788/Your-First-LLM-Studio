import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const dir=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(dir,'../../..');
const local='videos/first-llm-studio-promo/everyday/';
const media='docs/assets/product-tour/everyday/';
const bytes=file=>readFile(path.join(root,file));
const json=async f=>JSON.parse(await bytes(f));
const story=await json(local+'story.json');
const read=async file=>{
  const b=await bytes(file);
  return {file,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')};
};
const trial=local+'trial.json', d=await json(trial);
const [a,b]=d.results;
assert.equal(d.cases.length,6);
assert.equal(new Set(d.cases.map(t=>t.caseId)).size,6);
assert.deepEqual([a.modelIdentity.repository,b.modelIdentity.repository],
 ['Qwen/Qwen3-0.6B-MLX-6bit','mlx-community/Qwen3-4B-Instruct-2507-4bit']);
for(const row of d.results) {
  assert.equal(row.execution,'local');
  assert.equal(row.scoredSamples,0);
  assert.deepEqual(row.samples.map(s=>s.caseId).sort(),d.cases.map(t=>t.caseId).sort());
  assert(row.samples.every(s=>s.ok&&!s.outputTruncated&&!s.inputTruncated));
  assert.equal(row.avgLatencyMs,Number((row.samples.reduce((v,s)=>v+s.latencyMs,0)/6).toFixed(2)));
}
assert.deepEqual([a.avgLatencyMs,b.avgLatencyMs],[334.33,492]);
const delta=Number((b.avgLatencyMs-a.avgLatencyMs).toFixed(2));
assert.equal((delta/1000).toFixed(2),'0.16');
assert.equal(d.scenarios.length,6);
assert(d.scenarios.every(s=>s.verdict==='insufficient'));
const answers=id=>d.results.map(row=>row.samples.find(s=>s.caseId===id).outputText);
assert.deepEqual(answers('chat'),['周三上午十点','周三下午三点']);
assert(d.cases.find(s=>s.caseId==='chat').prompt.includes('改到周四上午十点吧？小林：可以。'));
const body='    return sum(xs) / len(xs)';
assert.deepEqual(answers('code'),['def mean(xs):\n'+body,'def mean(xs):\n    if not xs:\n        return 0\n'+body]);
for(const lang of ['zh','en']){
  const cues=(await bytes(local+lang+'.srt')).toString().trim().split(/\n\n/);
  assert.equal(cues.length,13);
  assert(cues.some(s=>s.includes('0.16')));
}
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
    assert(info.bytes<10*1024*1024);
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
const sources=await Promise.all([story.report,trial,'videos/first-llm-studio-promo/package-lock.json',
 ...['story.json','index.html','film.mjs','objects.mjs','render.mjs','package-film.mjs','mix.mjs','soundtrack.mjs','capture-review.mjs','zh.srt','en.srt',
 ...Array.from({length:7},(_,i)=>'voice/'+i+'.flac')].map(f=>local+f)].map(read));
const evidence={kind:'local',date:d.date,hardware:d.device,runtime:d.runtime,
  models:d.results.map(r=>r.modelIdentity.repository),taskCount:d.cases.length,requestsPerTaskPerModel:1,
  meanRequestMs:d.results.map(r=>r.avgLatencyMs),deltaMs:delta,verdict:'insufficient',
  scope:'Six prompts on one Mac. No ranking. The narrator makes a personal choice. The keyboard, consoles, calendar and file are illustrations. review.gif shows actual anonymous comparisons with edited holds.'};
const contract={schema:'first-llm-studio.everyday.v1',title:story.title,story:story.chapters,evidence,
  soundtrack:'Original procedural stereo score and foley. Mandarin narration synthesized using MiniMax speech-2.8-hd, system voice Chinese (Mandarin)_Wise_Women. No voice cloning.',
  artifacts,sources};
const manifest=media+'manifest.json';
if(process.argv.includes('--record')){
 const qa=await json('output/everyday/checks.json');
 assert(qa.moving && qa.seekStable && qa.samples.length>=7);
 const ffmpeg=execFileSync('ffmpeg',['-version'],{encoding:'utf8'}).split(' ')[2];
 await writeFile(path.join(root,manifest),JSON.stringify({...contract,render:{node:process.version,ffmpeg,...qa}},null,2)+'\n');
}else{
 const {render,...saved}=await json(manifest);
 assert.deepEqual(saved,contract);
 assert(render.moving&&render.seekStable);
}
console.log('Your Daily Model verified: '+artifacts.length+' exports, '+sources.length+' inputs, two optional subtitle tracks.');
