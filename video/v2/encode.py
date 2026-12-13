#!/usr/bin/env python3
"""Turns a take's screencast frames into one 30 fps master clip, then deletes the JPEGs.

    python3 -I encode.py TAKE_DIR [--keep]

Writes TAKE_DIR/master.mp4 (full 2x resolution, CRF 15) and TAKE_DIR/events.json: the events of
events.jsonl with t in seconds from the first frame (the master's clock)."""
import json
import os
import shutil
import subprocess
import sys

d = sys.argv[1]
keep = "--keep" in sys.argv
rows = [line.split() for line in open(os.path.join(d, "frames.txt")) if line.strip()]
ts = [float(r[1]) for r in rows]
events = [json.loads(line) for line in open(os.path.join(d, "events.jsonl"))]
stop = next(e["t"] for e in events if e["type"] == "stop")
t0 = ts[0]
lst = os.path.join(d, "list.txt")
with open(lst, "w") as f:
    for i, (r, t) in enumerate(zip(rows, ts)):
        nxt = ts[i + 1] if i + 1 < len(ts) else max(stop, t + 0.04)
        f.write(f"file 'frames/{r[0]}'\nduration {max(nxt - t, 0.001):.6f}\n")
    f.write(f"file 'frames/{rows[-1][0]}'\n")
out = os.path.join(d, "master.mp4")
subprocess.run(["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=200%", "-p", "MemoryMax=3G", "nice", "-n", "19",
                "ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst,
                "-vf", "fps=30,pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-preset", "medium", "-crf", "15",
                "-g", "30", "-pix_fmt", "yuv420p", out], check=True)
for e in events:
    e["t"] = round(e["t"] - t0, 3)
json.dump(events, open(os.path.join(d, "events.json"), "w"), indent=1)
dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout.strip()
print(f"{out}: {dur} s, {os.path.getsize(out) / 1e6:.1f} MB")
for e in events:
    if e["type"] in ("mark", "press", "call"):
        print(f"  {e['t']:7.2f} {e['type']} {e.get('id') or e.get('label') or e.get('q', '')}")
if not keep:
    shutil.rmtree(os.path.join(d, "frames"))
    os.remove(lst)
