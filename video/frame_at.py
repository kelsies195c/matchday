# Copies the frame shown at second T of a take to a path: python3 video/frame_at.py <take> <T> <out.jpg>
import json, bisect, shutil, sys, os
here = os.path.dirname(os.path.abspath(__file__))
take, T, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
d = f"{here}/takes/{take}"
fr = json.load(open(f"{d}/frames.json")); base = json.load(open(f"{d}/marks.json"))[0]["t"]
ts = [f["t"] - base for f in fr]
shutil.copy(f"{d}/{fr[max(0, bisect.bisect_right(ts, T) - 1)]['f']}", out)
