#!/usr/bin/env python3
"""Cuts each beat's clip out of the take masters for the Remotion film (keeps render memory low).

    python3 -I prep.py

For every beat in film/src/timeline.json: the segments [from, to, rate] of takes/<take>.mp4 (2 px per CSS px)
(takes/<take>/master.mp4) are trimmed and joined, the beat's crop (CSS px) is cut and scaled to `px` pixels per CSS px, and written to
film/public/clips/<beat>.mp4. Nothing is drawn on the footage and nothing is sped up (all rates are 1)."""
import json
import os
import subprocess

here = os.path.dirname(os.path.abspath(__file__))
TL = json.load(open(os.path.join(here, "film", "src", "timeline.json")))
src_dir = os.path.join(here, "takes")
out_dir = os.path.join(here, "film", "public", "clips")
os.makedirs(out_dir, exist_ok=True)
LIMIT = ["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=200%", "-p", "MemoryMax=3G", "nice", "-n", "19"]
DPR = 2


def even(v):
    return int(round(v / 2.0)) * 2


for name, b in TL["beats"].items():
    x, y, w, h = [v * DPR for v in b["crop"]]
    ow, oh = even(b["crop"][2] * b["px"]), even(b["crop"][3] * b["px"])
    segs = b["segs"]
    parts = "".join(f"[s{i}]trim=start={a}:end={e},setpts=(PTS-STARTPTS)/{r}[t{i}];" for i, (a, e, r) in enumerate(segs))
    graph = (f"[0:v]crop={w}:{h}:{x}:{y},scale={ow}:{oh}:flags=lanczos,split={len(segs)}" + "".join(f"[s{i}]" for i in range(len(segs))) + ";"
             + parts + "".join(f"[t{i}]" for i in range(len(segs))) + f"concat=n={len(segs)}:v=1:a=0,fps=30[o]")
    out = os.path.join(out_dir, f"{name}.mp4")
    subprocess.run(LIMIT + ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", os.path.join(src_dir, b["take"], "master.mp4"),
                            "-filter_complex", graph, "-map", "[o]", "-an", "-c:v", "libx264", "-preset", "medium",
                            "-crf", "13", "-g", "15", "-pix_fmt", "yuv420p", out], check=True)
    d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout.strip()
    print(f"{name}: {ow}x{oh}, {d} s (planned {sum((e - a) / r for a, e, r in segs):.2f} s)")
