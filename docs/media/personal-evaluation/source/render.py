"""Rebuild the 16:9 explainer from editable narration cues, source frames and local WAVs."""
import argparse
from array import array
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import wave

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT.parent
DATA = json.loads((ROOT / "evidence.json").read_text())
CUES = json.loads((ROOT / "narration.json").read_text())
W, H, FPS, RATE = 1280, 720, 24, 24000
PAPER, INK, MUTED = "#f3efe6", "#182a25", "#52665c"
DEEP, LEAF, LIME, GOLD = "#0b3029", "#0c6f55", "#cafa8b", "#f5bd77"
CHINESE = os.environ.get("FILM_CJK_FONT") or str(next(Path("/System/Library/AssetsV2/com_apple_MobileAsset_Font8").glob("*/AssetData/PingFang.ttc")))
SERIF = os.environ.get("FILM_SERIF_FONT", "/System/Library/Fonts/Supplemental/Songti.ttc")
MONO = os.environ.get("FILM_MONO_FONT", "/System/Library/Fonts/SFNSMono.ttf")

@lru_cache(maxsize=100)
def font(size, style):
    if style == "mono":
        return ImageFont.truetype(MONO, size)
    if style == "serif":
        return ImageFont.truetype(SERIF, size, index=int(os.environ.get("FILM_SERIF_INDEX", 1)))
    key, fallback = ("FILM_BOLD_INDEX", 11) if style == "bold" else ("FILM_REGULAR_INDEX", 3)
    return ImageFont.truetype(CHINESE, size, index=int(os.environ.get(key, fallback)))

def text(im, xy, label, size=26, color=INK, style="ui", anchor="lt"):
    ImageDraw.Draw(im).text(xy, str(label), font=font(size, style), fill=color, anchor=anchor)

def line(im, points, color, width=2):
    ImageDraw.Draw(im).line(points, fill=color, width=width)

def box(im, points, color, radius=0):
    ImageDraw.Draw(im).rounded_rectangle(points, radius=radius, fill=color)

def page(dark=False):
    bg, fg, sub = (DEEP, PAPER, "#c2d6c7") if dark else (PAPER, INK, MUTED)
    im = Image.new("RGB", (W, H), bg)
    for i, height in enumerate([12, 23, 17]):
        box(im, (68+i*8, 58-height, 73+i*8, 58), LIME if dark else LEAF, 1)
    text(im,(109,34),"LOCAL LLM LAB",25,fg,"bold")
    text(im,(1212,42),"个人换模评测  /  "+DATA["date"],19,sub,anchor="rt")
    line(im,[(68,80),(1212,80)],"#537368" if dark else "#c7d1c4",1)
    return im

def tag(im, value, dark=False):
    text(im,(68,117),value,24,LIME if dark else LEAF,"bold")

def title(im,row1,row2=None,dark=False,size=68):
    fg=PAPER if dark else INK
    text(im,(68,170),row1,size,fg,"serif")
    if row2: text(im,(68,170+size+20),row2,size,fg,"serif")

def paper_art(im):
    # Draw and rotate a single typeset task card. This is an editorial illustration.
    card = Image.new("RGBA",(356,390),PAPER)
    text(card,(29,26),"采购收据",44,INK,"serif")
    line(card,[(30,92),(325,92)],MUTED,2)
    text(card,(30,119),"每盒 12 元  ×  3 盒",25,INK)
    text(card,(30,195),"实付金额",23,MUTED)
    text(card,(27,245),"¥36",83,INK,"bold")
    line(card,[(31,352),(324,352)],LEAF,2)
    for offset, angle, color in [((794,163),8,"#638d73"),((785,147),-5,"#b9d6af")]:
        sheet=Image.new("RGBA",card.size,color).rotate(angle,Image.Resampling.BICUBIC,expand=True)
        im.paste(sheet,offset,sheet)
    sheet=card.rotate(-9,Image.Resampling.BICUBIC,expand=True)
    im.paste(sheet,(766,126),sheet)

def symbol(im,x,y,passed):
    d = ImageDraw.Draw(im)
    if passed:
        d.ellipse((x-19,y-19,x+19,y+19),fill=LEAF)
        line(im,[(x-8,y),(x-2,y+6),(x+10,y-8)],PAPER,3)
    else:
        d.ellipse((x-19,y-19,x+19,y+19),outline="#a58c7c",width=2)
        line(im,[(x-6,y-6),(x+6,y+6)],"#8b6150",3)
        line(im,[(x+6,y-6),(x-6,y+6)],"#8b6150",3)

@lru_cache(maxsize=32)
def frame_art(scene,step=0):
    if scene == "title":
        im=page(True); tag(im,"本机中文任务实测",True)
        title(im,"换模型，","值得吗？",True,92)
        text(im,(72,438),"让自己的任务替你作决定。",34,PAPER)
        text(im,(73,507),"模型更换   /   量化比较   /   LoRA 复测",23,"#bed4c5")
        paper_art(im)
    elif scene == "plan":
        im=page();tag(im,"从自己的材料开始")
        title(im,"先定题，再运行。",size=68)
        for i,(name,desc,sub) in enumerate([
            ("选择配置","基线  +  候选","比较模型、量化或适配器"),
            ("冻结题单","材料  +  规则","保留题目来源和输出要求"),
            ("打开报告","原答  +  决定行","检查哪些样本影响了判断"),
        ]):
            x=69+i*390
            line(im,[(x,312),(x+344,312)],LEAF if i<=step else "#b7c1b8",4)
            text(im,(x,337),name,32,LEAF,"bold")
            text(im,(x,407),desc,34,INK)
            text(im,(x,476),sub,22,MUTED)
    elif scene == "quote":
        q=DATA["quote"];im=page();tag(im,"01   中文长文引用")
        title(im,"哪组配置能", "找到原句？",size=57)
        text(im,(70,365),"每份 12 段，4 份独立材料",23,MUTED)
        if step>=4:
            box(im,(68,442,351,501),LEAF,4);text(im,(90,458),"判定　采用候选",27,PAPER,"bold")
        cols=[667,811,955,1099]
        for j,word in enumerate(q["places"]): text(im,(cols[j],220),word,23,MUTED,anchor="mt")
        for y,model,passed in [(338,"0.6B",False),(445,"4B",True)]:
            line(im,[(500,y-49),(1212,y-49)],"#b4c1b7",1)
            text(im,(505,y-18),model,28,INK,"bold")
            for j,x in enumerate(cols):
                if j<step: symbol(im,x,y,passed)
        line(im,[(500,501),(1212,501)],"#b4c1b7",1)
        text(im,(502,526),"绿勾表示严格通过，叉号表示未通过",20,MUTED)
    elif scene == "raw":
        im=page(True);tag(im,"02   打开影响判定的样本",True)
        text(im,(68,175),"字段名和原句，两侧原答放在一起看。",48,PAPER,"serif")
        crop=Image.open(ROOT/"ui-detail.png").convert("RGB").resize((1016,344),Image.Resampling.LANCZOS)
        im.paste(crop,(132,260))
    elif scene == "receipt":
        r=DATA["receipt"];im=page();tag(im,"03   回到上次的采购错例")
        title(im,"新增一张收据，上次的错例也会回来。",size=51)
        for x,amount,desc,color in [(74,r["old"],"历史错例 · 1 份",MUTED),(481,r["new"],"新留出材料 · 1 份",LEAF)]:
            text(im,(x,299),"¥"+str(amount),78,color,"bold")
            text(im,(x+3,418),desc,26,INK)
        text(im,(366,320),"+",52,MUTED,"mono")
        line(im,[(814,289),(814,513)],"#c2c9bd",2)
        text(im,(856,300),"候选",24,MUTED)
        text(im,(854,353),"2 / 2",54,LEAF,"bold")
        text(im,(856,439),"两题均通过",24,INK)
        box(im,(75,528,375,579),INK,4)
        text(im,(92,540),"总体判定　证据不足",24,PAPER,"bold")
    elif scene == "lora":
        r=DATA["lora"];im=page(True);tag(im,"04   对比同一基座与 LoRA",True)
        title(im,"能解析，还要查金额。",dark=True,size=62)
        text(im,(72,315),"实付记录",23,"#bfcebf")
        text(im,(68,365),"¥"+str(r["expected"]),71,PAPER,"bold")
        line(im,[(457,312),(457,472)],"#537368",2)
        text(im,(493,315),"适配器原答",23,"#bfcebf")
        text(im,(492,370),r["raw"],42,GOLD,"mono")
        text(im,(493,446),"数值和字段类型都错了",25,PAPER)
        text(im,(72,541),"严格规则　　基座 0 / 3　　适配器 0 / 3",27,LIME,"bold")
    elif scene == "archive":
        r=DATA["replay"];im=page();tag(im,"把这次评测带到下一次")
        title(im,"原答存下来，规则可以重判。",size=57)
        for x,val,word in [(69,r["reports"],"份归档报告"),(465,r["answers"],"份原答逐字一致"),(875,r["newCalls"],"次新增模型推理")]:
            line(im,[(x,296),(x+305,296)],"#aabbb1",2)
            text(im,(x,319),str(val),86,LEAF if val==0 else INK,"bold")
            text(im,(x+3,445),word,29,INK)
        text(im,(72,552),"从 Benchmarks 进入「比较一次升级」",26,LEAF,"bold")
    return im

# Reveal each fact at its place in the narration. The underlying scores never change.
REVEALS = {
    "receipt": [(1.0,(476,280,795,490)),(3.5,(60,280,393,495)),(5.3,(815,270,1214,516)),(9.6,(65,514,382,596))],
    "lora": [(1.8,(480,303,1172,490)),(5.1,(480,432,1172,506)),(7.0,(65,515,900,590))],
    "archive": [(1.2,(67,291,379,497)),(2.5,(460,291,778,497)),(5.1,(866,291,1213,497))],
}

def reveal_facts(im, scene, elapsed):
    bg=DEEP if scene in ("raw","lora") else PAPER
    for start, region in REVEALS.get(scene, []):
        if elapsed>=start+0.52:
            continue
        x0,y0,x1,y1=region
        visible=max(0,min(1,(elapsed-start)/0.52))
        edge=x0+int((x1-x0)*(1-(1-visible)**3))
        if edge<x1:
            ImageDraw.Draw(im).rectangle((edge,y0,x1,y1),fill=bg)
    if scene=="raw":
        active=(143,629) if elapsed<4.9 else (635,1138)
        start=0.2 if elapsed<4.9 else 4.9
        length=(active[1]-active[0])*max(0,min(1,(elapsed-start)/0.6))
        line(im,[(active[0],607),(active[0]+int(length),607)],LIME,4)

def subtitle_lines(value,max_width=1120):
    lines=[""]
    for c in value:
        if font(26,"ui").getlength(lines[-1]+c)>max_width: lines.append("")
        lines[-1]+=c
    return lines

def timecode(sec):
    ms=round(sec*1000);return f"{ms//3600000:02d}:{ms//60000%60:02d}:{ms//1000%60:02d},{ms%1000:03d}"

def render(audio_dir):
    cues=[]; voice=array("h"); cursor=0
    for i,cue in enumerate(CUES):
        with wave.open(str(audio_dir/f"{i:02}.wav"),"rb") as inp:
            assert (inp.getframerate(),inp.getnchannels(),inp.getsampwidth())==(RATE,1,2)
            segment=array("h",inp.readframes(inp.getnframes()))
        n=math.ceil((len(segment)/RATE+0.47+(0.7 if i==len(CUES)-1 else 0))*FPS)
        pre=round(0.19*RATE);padding=n*(RATE//FPS)-pre-len(segment)
        voice.extend([0]*pre);voice.extend(segment);voice.extend([0]*padding)
        cues.append({**cue,"start":cursor,"length":n,"voiceEnd":cursor/FPS+pre/RATE+len(segment)/RATE})
        cursor+=n
    total=cursor
    srt=[];transcript=["# 换模型，值得吗？","", "Local LLM Lab 中文讲解 · Apple Silicon 本机实测 · 作者自拟材料。",""]
    for i,c in enumerate(cues):
        a=c["start"]/FPS
        srt.append(f"{i+1}\n{timecode(a)} --> {timecode(c['voiceEnd'])}\n{c['subtitle']}\n")
        transcript.append(f"- **{int(a)//60:02d}:{int(a)%60:02d}**　{c['subtitle']}")
    (OUT/"film.zh-CN.srt").write_text("\n".join(srt))
    transcript.extend(["","片中数据来自同一工作区三份实机归档。长文短档使用 4 份独立材料；采购复测分别计数旧错例和新留出；LoRA 对照双方均回答 3 份材料。归档验证在同机空目录进行。","","旁白由 Kokoro-82M 合成，使用普通话声音 zf_xiaobei。画面中的采购收据为依据实测题面绘制的示意，答卷特写截自真实归档界面。[画面数据与归档指纹](source/evidence.json) · [语音模型](https://huggingface.co/hexgrad/Kokoro-82M)"])
    (OUT/"transcript.md").write_text("\n".join(transcript)+"\n")
    with tempfile.TemporaryDirectory() as tmp:
        audio=Path(tmp)/"voice.wav"
        with wave.open(str(audio),"wb") as dst:
            dst.setparams((1,2,RATE,0,"NONE","not compressed"));dst.writeframes(voice.tobytes())
        args=["ffmpeg","-y","-hide_banner","-loglevel","error","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-","-i",str(audio),"-c:v","libx264","-preset","veryfast","-crf","18","-threads","4","-pix_fmt","yuv420p","-c:a","aac","-b:a","112k","-ar","48000","-ac","2","-af","loudnorm=I=-16:TP=-1.5:LRA=7","-movflags","+faststart","-shortest",str(OUT/"film.mp4")]
        encoder=subprocess.Popen(args,stdin=subprocess.PIPE)
        previous=None;scene_start=0;last_scene=None
        for c in cues:
            scene=c["scene"]
            if scene!=last_scene: scene_start=c["start"]
            lines=subtitle_lines(c["subtitle"])
            for n in range(c["length"]):
                t=(c["start"]+n-scene_start)/FPS
                step=min(4,int(t/1.05)) if scene=="quote" else min(3,int(t/1.15)) if scene=="plan" else 0
                im=frame_art(scene,step).copy()
                reveal_facts(im,scene,t)
                if scene!=last_scene and previous is not None and n<8:
                    im=Image.blend(previous,im,(n+1)/8)
                if n==c["length"]-1: previous=im.copy()
                box(im,(0,627,W,H),"#162720")
                for idx,label in enumerate(lines):
                    text(im,(W//2,655+(idx-(len(lines)-1)/2)*35),label,26,"#ffffff",anchor="mt")
                bar=round(W*(c["start"]+n+1)/total)
                box(im,(0,716,bar,719),LIME)
                encoder.stdin.write(im.tobytes())
            last_scene=scene
        encoder.stdin.close()
        if encoder.wait()!=0:raise RuntimeError("FFmpeg failed")
    poster=frame_art("title").copy()
    box(poster,(0,631,W,H),"#162720")
    ImageDraw.Draw(poster).polygon([(72,653),(72,688),(101,670)],fill=LIME)
    text(poster,(127,649),"中文讲解",30,PAPER,"bold")
    text(poster,(301,655),f"{total//FPS//60:02d}:{round(total/FPS)%60:02d}",23,LIME,"mono")
    poster.save(OUT/"poster.jpg",quality=92,subsampling=0,optimize=True)
    print(f"{total} frames · {total/FPS:.3f} s")
if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("audio",type=Path)
    render(parser.parse_args().audio)
