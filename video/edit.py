"""Cuts the demo video from the takes: python3 video/edit.py  ->  video/out/matchday-demo.mp4
Each clip is (take, from s, to s, speed, crop or None, caption or None) over the screencast timestamps; every clip is
rendered on its own (exact per-frame durations through the concat demuxer), then the clips are joined and the
voice-over lines are laid at their cue times. Heavy steps run under systemd-run with CPU and memory caps."""
import bisect, json, os, subprocess

V = os.path.dirname(os.path.abspath(__file__))
B, OUT = f"{V}/build", f"{V}/out"
WRAP = ["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=200%", "-p", "MemoryMax=2G", "nice", "-n", "19", "ionice", "-c3"]
FF = WRAP + ["ffmpeg", "-y", "-v", "error", "-threads", "2", "-filter_threads", "1"]
ZOOM = "crop=1280:720:220:360,scale=1920:1080:flags=lanczos"
ZOOM_PROGRAM = "crop=1280:720:200:150,scale=1920:1080:flags=lanczos"
CLIPS = [
    ("hook", 2.4, 5.6, 1, None, "hook"),
    ("hook", 60.4, 66.4, 1, ZOOM, "hook"),
    ("ask", 0.8, 3.45, 1, None, "ask"),
    ("ask", 3.45, 7.6, 1, None, "ask"),
    ("ask", 7.6, 13.0, 1, None, "data"),
    ("ask", 13.0, 18.2, 1, None, "edit"),
    ("ask", 18.2, 21.8, 1, None, "edit"),
    ("league", 1.4, 5.6, 1, None, "league"),
    ("league", 5.6, 10.9, 1, ZOOM_PROGRAM, "program"),
    ("league", 10.9, 16.6, 1, None, "chip"),
    ("league", 16.6, 24.3, 1, None, "pin"),
    ("endcard", 0, 5.0, 1, None, None),
]
# voice-over line -> (clip index, seconds after that clip starts)
VO = {"l1": (0, 2.6), "l2": (2, 0.3), "l3": (4, 0.2), "l4": (5, 1.4), "l5": (8, 0.4), "l6": (9, 0.6), "l7": (10, 1.4), "l8": (11, 0.5)}

os.makedirs(B, exist_ok=True)
os.makedirs(OUT, exist_ok=True)


def frames_list(take, a, b, speed, path):
    d = f"{V}/takes/{take}"
    fr = json.load(open(f"{d}/frames.json"))
    base = json.load(open(f"{d}/marks.json"))[0]["t"]
    ts = [f["t"] - base for f in fr]
    j = max(0, bisect.bisect_right(ts, a) - 1)
    lines, t, out = [], a, 0.0
    while t < b:
        nt = min(ts[j + 1], b) if j + 1 < len(ts) else b
        dur = (max(nt, t) - t) / speed
        if dur > 0:
            lines.append(f"file '{d}/{fr[j]['f']}'\nduration {dur:.5f}")
            out += dur
        t, j = max(nt, t), min(j + 1, len(fr) - 1)
        if nt == b:
            break
    lines.append(f"file '{d}/{fr[j]['f']}'")
    open(path, "w").write("\n".join(lines) + "\n")
    return out


starts, total, prev_cap = [], 0.0, None
for i, (take, a, b, speed, crop, cap) in enumerate(CLIPS):
    out = f"{B}/c{i:02d}.mp4"
    if take == "endcard":
        D = b - a
        cmd = FF + ["-loop", "1", "-framerate", "30", "-i", f"{V}/caps/endcard.png", "-vf", f"fade=in:st=0:d=0.4,format=yuv420p", "-t", str(D)]
    else:
        D = round(frames_list(take, a, b, speed, f"{B}/c{i:02d}.txt"), 3)
        v = "[0:v]fps=30,setsar=1" + (f",{crop}" if crop else "") + f",trim=duration={D}[b]"
        if cap:
            fade = ",fade=in:st=0.1:d=0.3:alpha=1" if cap != prev_cap else ""
            nxt = CLIPS[i + 1][5] if i + 1 < len(CLIPS) else None
            fade += f",fade=out:st={D - 0.25:.3f}:d=0.25:alpha=1" if nxt != cap else ""
            fc = f"{v};[1:v]format=rgba{fade}[c];[b][c]overlay=0:0:shortest=1,format=yuv420p[v]"
            cmd = FF + ["-f", "concat", "-safe", "0", "-i", f"{B}/c{i:02d}.txt", "-loop", "1", "-framerate", "30", "-i", f"{V}/caps/{cap}.png", "-filter_complex", fc, "-map", "[v]", "-t", str(D)]
        else:
            cmd = FF + ["-f", "concat", "-safe", "0", "-i", f"{B}/c{i:02d}.txt", "-filter_complex", v.replace("[b]", ",format=yuv420p[v]"), "-map", "[v]", "-t", str(D)]
    subprocess.run(cmd + ["-an", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30", "-video_track_timescale", "15360", out], check=True)
    starts.append(total)
    total += D
    prev_cap = cap
    print(f"clip {i:2d} {take:7s} {D:5.2f} s  at {starts[-1]:5.2f}", flush=True)

open(f"{B}/concat.txt", "w").write("".join(f"file '{B}/c{i:02d}.mp4'\n" for i in range(len(CLIPS))))
subprocess.run(FF + ["-f", "concat", "-safe", "0", "-i", f"{B}/concat.txt", "-c", "copy", f"{B}/video.mp4"], check=True)

inputs, mix = [], []
for n, (key, (ci, off)) in enumerate(VO.items()):
    ms = int((starts[ci] + off) * 1000)
    inputs += ["-i", f"{V}/vo/{key}.wav"]
    mix.append(f"[{n + 1}:a]aresample=48000,adelay={ms}|{ms}[a{n}]")
fc = ";".join(mix) + ";" + "".join(f"[a{n}]" for n in range(len(VO))) + f"amix=inputs={len(VO)}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad,atrim=0:{total:.3f}[a]"
subprocess.run(FF + ["-i", f"{B}/video.mp4"] + inputs + ["-filter_complex", fc, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", f"{OUT}/matchday-demo.mp4"], check=True)
print(f"total {total:.2f} s -> {OUT}/matchday-demo.mp4")
