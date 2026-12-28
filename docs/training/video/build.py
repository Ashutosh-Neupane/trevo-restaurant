"""Joins the recorded clips of one training video into an mp4 (after record.mjs; needs ffmpeg).

    python3 build.py 1        -> docs/training/Trevo-1-A-day-in-Trevo.mp4    (same for 2 and 3)

What it does, so the sound never drops and nobody waits on a loading page:
  * each chapter's voice clips are laid on its timeline where they were spoken, and the sound is padded to the
    exact length of the picture (a part whose sound ends early is what made players drop the sound later on);
  * the waiting time between steps (pages loading, the server answering) is cut down to a short pause: only
    what is spoken, what is tapped and the second after a tap are kept;
  * all chapters are joined in ONE encode (no stream copying), with chapter markers you can jump to;
  * at the end it listens to the result: a silence longer than MAX_SILENCE seconds fails the build.
A chapter that failed to record (its check did not pass) fails the build too, unless ALLOW_MISSING=1.
"""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
VIDEOS = {
	"1": ("Trevo-1-A-day-in-Trevo.mp4", "Trevo 1: A day in Trevo"),
	"2": ("Trevo-2-Settings.mp4", "Trevo 2: Settings, what you can change"),
	"3": ("Trevo-3-Reports-and-tax.mp4", "Trevo 3: Reports, stock and the tax office"),
}
W, H, BG, FPS, SR = 1280, 720, "0x064e3b", 30, 44100
GAP = 0.45  # the longest pause left between two steps
QUIET_EDGE = 0.55  # an action without voice keeps this much of its start and of its end
MAX_SILENCE = 3.5  # a tap and its result between two sentences is a natural pause of up to about 3 s


def run(cmd):
	subprocess.run(cmd, check=True)


def probe(path, entry="format=duration"):
	out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", entry, "-of", "csv=p=0", path], capture_output=True, text=True).stdout
	return float(out.strip().split("\n")[0] or 0)


def keep_ranges(c, length):
	"""The parts of a clip worth watching: every spoken caption, every tap and the moment after it."""
	start = float(c.get("start") or 0)
	spans = [(v["at"] - 0.25, v["at"] + v["secs"] + 0.45) for v in c["voice"]]
	spans += [(m["at"] - 0.2, m["at"] + min(m.get("dur", 1.3), 1.6)) for m in c.get("marks", [])]  # "Processing..." is shown, not waited out
	spans = sorted((max(start, a), min(length, b)) for a, b in spans if b > start)
	merged = []
	for a, b in spans:
		if merged and a <= merged[-1][1] + GAP:  # a short gap is kept as it is
			merged[-1][1] = max(merged[-1][1], b)
		elif merged:  # a long gap: keep only its last GAP seconds, so the new screen is seen settling
			merged.append([a - GAP, b])
		else:
			merged.append([a, b])
	# inside what is kept, a stretch with no voice (taps one after the other, a page loading) is cut down to its
	# first and last QUIET_EDGE seconds: the tap and its result stay, the waiting goes
	voiced = sorted((v["at"] - 0.25, v["at"] + v["secs"] + 0.45) for v in c["voice"])
	out = []
	for a, b in merged:
		t = a
		for va, vb in voiced + [(b, b)]:
			if vb <= t or va >= b and (va, vb) != (b, b):
				continue
			gap_end = min(max(va, t), b)
			if gap_end - t > 2 * QUIET_EDGE + 0.3:
				out += [(t, t + QUIET_EDGE), (gap_end - QUIET_EDGE, gap_end)]
			elif gap_end > t:
				out.append((t, gap_end))
			if va >= b:
				break
			out.append((max(va, t, a), min(vb, b)))
			t = max(t, min(vb, b))
		if t < b:
			out.append((t, b) if b - t <= 2 * QUIET_EDGE + 0.3 else (t, t + QUIET_EDGE))
	out = sorted((x, y) for x, y in out if y - x > 0.05)
	joined = []
	for x, y in out:
		if joined and x <= joined[-1][1] + 0.01:
			joined[-1][1] = max(joined[-1][1], y)
		else:
			joined.append([x, y])
	return [(round(a, 3), round(b, 3)) for a, b in squeeze_quiet(joined, voiced)]


def squeeze_quiet(ranges, voiced, longest=2.4, edge=0.9):
	"""Across the kept pieces, a run of moments without voice longer than `longest` keeps only its first and
	last `edge` seconds (two silent taps in a row, a page loading after a tap): the voice never pauses long."""
	pieces = []  # (start, end, spoken)
	for a, b in ranges:
		cuts = sorted({a, b, *[x for va, vb in voiced for x in (va, vb) if a < x < b]})
		for x, y in zip(cuts, cuts[1:]):
			mid = (x + y) / 2
			pieces.append((x, y, any(va <= mid <= vb for va, vb in voiced)))
	out, run = [], []
	def flush():
		total = sum(y - x for x, y in run)
		if total <= longest:
			out.extend(run)
		else:  # keep the first `edge` and the last `edge` seconds of the quiet run
			head, left = [], edge
			for x, y in run:
				if left <= 0:
					break
				head.append((x, min(y, x + left))); left -= min(y, x + left) - x
			tail, left = [], edge
			for x, y in reversed(run):
				if left <= 0:
					break
				tail.insert(0, (max(x, y - left), y)); left -= y - max(x, y - left)
			out.extend(head + tail)
		run.clear()
	for x, y, spoken in pieces:
		if spoken:
			flush(); out.append((x, y))
		else:
			run.append((x, y))
	flush()
	merged = []
	for x, y in sorted(out):
		if merged and x <= merged[-1][1] + 0.01:
			merged[-1][1] = max(merged[-1][1], y)
		elif y - x > 0.05:
			merged.append([x, y])
	return merged


def build_part(c, part):
	files = [f for f in (c.get("files") or [c["file"]]) if f]
	offsets = c.get("offsets") or [0.0] * len(files)
	length = max(probe(f) + o for f, o in zip(files, offsets))
	ranges = keep_ranges(c, length)
	if not ranges:
		raise SystemExit(f"{c['id']}: nothing to keep")
	sel = "+".join(f"between(t,{a},{b})" for a, b in ranges)
	cmd = ["ffmpeg", "-y", "-loglevel", "error"]
	for f, o in zip(files, offsets):
		cmd += ["-itsoffset", f"{o:.3f}", "-i", f]
	for v in c["voice"]:
		cmd += ["-i", v["file"]]
	if len(files) == 2:
		# two people at the same time: the desk screen on the left, the phone on the right, on the green frame
		kw, kh, ph = 896, 504, 688
		vf = (f"color=c={BG}:s={W}x{H}:r={FPS}:d={length:.3f}[bg];[0:v]fps={FPS},scale={kw}:{kh},setsar=1[k];"
			f"[1:v]fps={FPS},scale=-2:{ph},setsar=1[w];[bg][k]overlay=x=28:y=({H}-{kh})/2:eof_action=repeat[t];"
			f"[t][w]overlay=x=W-w-36:y=({H}-{ph})/2:eof_action=repeat,trim=0:{length:.3f},select='{sel}',setpts=N/{FPS}/TB,format=yuv420p[v]")
	else:
		vw, vh = c["viewport"]["width"], c["viewport"]["height"]
		fit = f"scale=-2:{H},pad={W}:{H}:(ow-iw)/2:0:color={BG}" if vw / vh < W / H else f"scale={W}:{H}"
		vf = f"[0:v]fps={FPS},{fit},setsar=1,select='{sel}',setpts=N/{FPS}/TB,format=yuv420p[v]"
	n = len(c["voice"])
	first = len(files)
	delays = "".join(f"[{k + first}:a]aresample={SR},aformat=channel_layouts=stereo,adelay={int(v['at'] * 1000)}:all=1[a{k}];" for k, v in enumerate(c["voice"]))
	mix = "".join(f"[a{k}]" for k in range(n))
	# the mixed sound is as long as the whole recording (apad + atrim), then the same ranges are kept as for the picture
	af = f"{delays}{mix}amix=inputs={n}:normalize=0:duration=longest,apad,atrim=0:{length:.3f},aselect='{sel}',asetpts=N/SR/TB[a]"
	cmd += ["-filter_complex", f"{vf};{af}", "-map", "[v]", "-map", "[a]",
		"-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "pcm_s16le", part.replace(".mp4", ".mov")]
	run(cmd)
	return part.replace(".mp4", ".mov")


def main(which):
	name, title = VIDEOS[which]
	clips_dir = os.path.join(HERE, "clips", f"v{which}")
	out = os.path.join(HERE, "..", name)
	clips = json.load(open(os.path.join(clips_dir, "_clips.json")))
	failed = [c for c in clips if not c["ok"]]
	if failed and not os.environ.get("ALLOW_MISSING"):
		for c in failed:
			print("FAILED", c["id"], c["error"])
		raise SystemExit("a chapter did not pass its checks: fix it and record again (or ALLOW_MISSING=1)")
	clips = [c for c in clips if c["ok"] and c["file"]]
	parts, marks, t = [], [], 0.0
	for i, c in enumerate(clips):
		p = build_part(c, os.path.join(clips_dir, f"part{i:02d}.mp4"))
		d = probe(p)
		marks.append((t, t + d, c["title"]))
		t += d
		parts.append(p)
		print(f"part {i:2d} {c['id']:24s} {d:6.1f}s", flush=True)
	meta = os.path.join(clips_dir, "chapters.txt")
	with open(meta, "w") as f:
		f.write(f";FFMETADATA1\ntitle={title}\n")
		for a, b, ttl in marks:
			f.write(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={int(a * 1000)}\nEND={int(b * 1000)}\ntitle={ttl}\n")
	# one encode for everything: every part's picture and sound are the same length, so nothing drifts
	cmd = ["ffmpeg", "-y", "-loglevel", "error"]
	for p in parts:
		cmd += ["-i", p]
	cmd += ["-i", meta]
	streams = "".join(f"[{k}:v][{k}:a]" for k in range(len(parts)))
	cmd += ["-filter_complex", f"{streams}concat=n={len(parts)}:v=1:a=1[v][a]", "-map", "[v]", "-map", "[a]",
		"-map_metadata", str(len(parts)), "-map_chapters", str(len(parts)),
		"-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-r", str(FPS),
		"-c:a", "aac", "-b:a", "160k", "-ar", str(SR), "-ac", "2", "-movflags", "+faststart", out]
	run(cmd)
	check(out)


def check(out):
	vd, ad = probe(out, "stream=duration"), None
	ad = float(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout.strip() or 0)
	vd = float(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "csv=p=0", out], capture_output=True, text=True).stdout.strip() or 0)
	log = subprocess.run(["ffmpeg", "-hide_banner", "-i", out, "-af", f"silencedetect=n=-45dB:d={MAX_SILENCE}", "-vn", "-f", "null", "-"], capture_output=True, text=True).stderr
	quiet = re.findall(r"silence_start: ([\d.]+)[\s\S]*?silence_duration: ([\d.]+)", log)
	print(f"video: {os.path.abspath(out)}  {vd / 60:.1f} min  (picture {vd:.1f}s, sound {ad:.1f}s)")
	if abs(vd - ad) > 0.5:
		raise SystemExit(f"sound and picture differ by {abs(vd - ad):.1f}s")
	if quiet:
		for s, d in quiet:
			print(f"  silent from {float(s):.1f}s for {float(d):.1f}s")
		raise SystemExit("long silences left in the video")
	print("sound check: the voice runs to the end, no silence longer than", MAX_SILENCE, "s")


if __name__ == "__main__":
	for w in sys.argv[1:] or ["1", "2", "3"]:
		main(w)
