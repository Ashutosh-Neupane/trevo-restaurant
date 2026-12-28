"""Joins the recorded clips into Trevo-Training.mp4: the spoken captions are laid on each clip at the moment they were
shown, phone clips are centred on a 16:9 frame, and the chapters follow each other in order.
    python3 build.py        (after record.mjs; needs ffmpeg)"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CLIPS = os.path.join(HERE, "clips")
OUT = os.path.join(HERE, "..", "Trevo-Training.mp4")
W, H, BG = 1280, 720, "0x064e3b"

clips = [c for c in json.load(open(os.path.join(CLIPS, "_clips.json"))) if c["ok"] and c["file"]]
if not clips:
	sys.exit("no clips recorded")
parts = []
for i, c in enumerate(clips):
	part = os.path.join(CLIPS, f"part{i:02d}.mp4")
	start = float(c.get("start") or 0)  # the clip begins at its title card, not on the page still loading
	cmd = ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start:.2f}", "-i", c["file"]]
	for v in c["voice"]:
		cmd += ["-i", v["file"]]
		v["at"] = max(0.0, v["at"] - start)
	vw, vh = c["viewport"]["width"], c["viewport"]["height"]
	if vw / vh < W / H:  # a phone: fit the height, centre it on a coloured frame
		vf = f"scale=-2:{H},pad={W}:{H}:(ow-iw)/2:0:color={BG}"
	else:
		vf = f"scale={W}:{H}"
	vf += ",fps=30,format=yuv420p"
	if c["voice"]:
		delays = "".join(f"[{k + 1}:a]adelay={int(v['at'] * 1000)}:all=1[a{k}];" for k, v in enumerate(c["voice"]))
		mix = "".join(f"[a{k}]" for k in range(len(c["voice"])))
		af = f"{delays}{mix}amix=inputs={len(c['voice'])}:normalize=0:duration=longest,aresample=44100[a]"
		cmd += ["-filter_complex", f"[0:v]{vf}[v];{af}", "-map", "[v]", "-map", "[a]"]
	else:
		cmd += ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-vf", vf, "-map", "0:v", "-map", "1:a", "-shortest"]
	cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "21", "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2", "-shortest", part]
	# -shortest would cut the video at the last word; keep the full clip instead
	cmd.remove("-shortest") if cmd.count("-shortest") > (0 if c["voice"] else 1) else None
	subprocess.run(cmd, check=True)
	parts.append(part)
	print("part", i, c["id"])

lst = os.path.join(CLIPS, "parts.txt")
with open(lst, "w") as f:
	for p in parts:
		f.write(f"file '{p}'\n")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", OUT], check=True)
dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", OUT], capture_output=True, text=True).stdout.strip()
print("video:", os.path.abspath(OUT), f"{float(dur) / 60:.1f} min,", len(parts), "chapters")
