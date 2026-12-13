"""Speaks lines.json with Kokoro-82M (local, Apache-2.0) into <key>.wav next to this file. Delete a wav to re-speak it.
    python make_vo.py MODEL_DIR [VOICE]   # MODEL_DIR holds kokoro-v1.0.onnx and voices-v1.0.bin"""
import json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

here = os.path.dirname(os.path.abspath(__file__))
k = Kokoro(os.path.join(sys.argv[1], "kokoro-v1.0.onnx"), os.path.join(sys.argv[1], "voices-v1.0.bin"))
voice = sys.argv[2] if len(sys.argv) > 2 else "af_heart"
for key, text in json.load(open(os.path.join(here, "lines.json"))).items():
    out = os.path.join(here, f"{key}.wav")
    if os.path.exists(out):
        continue
    samples, rate = k.create(text, voice=voice, speed=1.05, lang="en-us")
    sf.write(out, samples, rate)
    print(f"{key}: {len(samples) / rate:.2f} s", flush=True)
