"""Generate one mono WAV for each narration cue using the offline Kokoro v1.0 model."""
import argparse
import json
from pathlib import Path

import soundfile
from kokoro_onnx import Kokoro
from misaki.zh import ZHG2P

here = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("model", type=Path)
parser.add_argument("voices", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
voice = Kokoro(str(args.model), str(args.voices))
pronounce = ZHG2P()
for index, cue in enumerate(json.loads((here / "narration.json").read_text())):
    phonemes, _ = pronounce(cue["voice"])
    sound, rate = voice.create(phonemes, "zf_xiaobei", speed=1.03, is_phonemes=True)
    soundfile.write(args.output / f"{index:02}.wav", sound, rate, subtype="PCM_16")
    print(index, round(len(sound) / rate, 2), flush=True)
