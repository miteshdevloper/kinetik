"""Build offline Boxing sounds. Add --voice for cached Gemini referee calls."""
import argparse
import base64
import getpass
import json
import math
import os
from pathlib import Path
import random
import struct
import urllib.request
import wave

OUT = Path(__file__).resolve().parents[1] / "src" / "boxing-audio"
RATE = 24000
CALLS = {"ready": "Get ready!", "fight": "Fight!", "ko": "Knockout!",
         "timeout": "Time!", "end": "We have a winner!"}


def save(name, samples):
    peak = max(map(abs, samples))
    if not peak:
        raise ValueError("Silent audio")
    data = [round(29000 * x / peak * min(1, i / 24, (len(samples)-1-i) / 120))
            for i, x in enumerate(samples)]
    path = OUT / (name + ".wav")
    with wave.open(str(path.with_suffix(".tmp")), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "NONE"))
        wav.writeframes(struct.pack(f"<{len(data)}h", *data))
    path.with_suffix(".tmp").replace(path)


def effect(name, seconds, pitch):
    rng = random.Random(name)
    low = mid = phase = 0
    samples = []
    for i in range(round(seconds * RATE)):
        t = i / RATE
        noise = rng.uniform(-1, 1)
        low += .065 * (noise - low)
        mid += .38 * (noise - mid)
        if name == "bell":
            x = sum(math.sin(math.tau * f * t) * math.exp(-d*t) * a
                    for f, d, a in [(810, 3, .6), (815, 4, .4), (1732, 6, .38),
                                    (2922, 9, .27), (4610, 15, .2)])
            x += noise * math.exp(-180*t)
        elif name == "swing":
            x = (low*3 + mid*.35) * math.sin(math.pi*t/seconds)**3
        else:
            phase += math.tau * pitch * (1 + 2.8 * math.exp(-80*t)) / RATE
            body = (math.sin(phase) + 1.8*low) * math.exp(-6*t/seconds)
            snap = (noise-mid)*math.exp(-145*t) + mid*math.exp(-42*t)
            x = math.tanh(body + (1.9 if name == "block" else 1.15)*snap)
        samples.append(x)
    save(name, samples)


def voice(key, name, line):
    prompt = ("Natural live boxing referee, confident, clear and brisk. One short "
              "call, dry studio voice, no crowd or music. Say only:\n" + line)
    body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {
        "responseModalities": ["AUDIO"], "speechConfig": {
            "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Fenrir"}}}}}
    req = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-tts-preview:generateContent",
        json.dumps(body).encode(), {"Content-Type": "application/json", "x-goog-api-key": key})
    with urllib.request.urlopen(req, timeout=45) as response:
        parts = json.load(response)["candidates"][0]["content"]["parts"]
    audio = next(p["inlineData"] for p in parts if "inlineData" in p)
    mime = audio["mimeType"].lower()
    if not mime.startswith(("audio/l16", "audio/pcm")) or ("rate=" in mime and "rate=24000" not in mime):
        raise ValueError("Expected 24 kHz PCM")
    pcm = base64.b64decode(audio["data"], validate=True)
    samples = [x for x, in struct.iter_unpack("<h", pcm)]
    active = [i for i, x in enumerate(samples) if abs(x) > 180]
    if not active:
        raise ValueError("No voice detected")
    samples = samples[max(0, active[0]-480):active[-1]+2400]
    if len(samples) > 2.4 * RATE:
        raise ValueError("Call exceeds round transition time")
    save(name, samples)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--voice", action="store_true")
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    for spec in [("punch", .24, 97), ("kick", .37, 69), ("block", .16, 195),
                 ("swing", .19, 0), ("bell", 1.6, 0), ("land", .22, 59)]:
        effect(*spec)
    print("Built six offline Boxing effects.")
    if args.voice:
        missing = [n for n in CALLS if not (OUT / (n+".wav")).exists()]
        if missing:
            key = os.getenv("GEMINI_API_KEY") or getpass.getpass("Gemini API key (hidden): ").strip()
            if not key:
                raise SystemExit("No key provided.")
            for name in missing:
                try:
                    voice(key, name, CALLS[name])
                    print("Saved", name)
                except Exception as error:
                    raise SystemExit(f"{name} failed: {type(error).__name__} {getattr(error,'code','')}. Check key and quota, then retry.") from None
