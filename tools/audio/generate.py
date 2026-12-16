"""Generate the recorded Hebrew audio for the app (run by .github/workflows/audio.yml).

Voice: Phonikud "shaul" VITS model (thewh1teagle/phonikud-tts-checkpoints, packaged as
OpenVoiceOS-Model-Exports/vits-he_il-shaul-phonikud) through phoonnx; Hebrew text front end
by Phonikud. Upstream licence: non-commercial (CC BY-NC); this course is free and non-commercial.

Only texts without a clip are synthesised, so a run after new lessons is quick.
Output: audio/he/<id>.mp3 and audio/index.json.
"""
import json, os, subprocess, sys, tempfile, time, wave

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collect  # noqa: E402

OUT = os.path.join(ROOT, "audio", "he")
INDEX = os.path.join(ROOT, "audio", "index.json")
VOICE = os.environ.get("IVRIT_VOICE", "phonikud/shaul")
LIMIT = int(os.environ.get("IVRIT_AUDIO_LIMIT", "0"))


def main():
    os.makedirs(OUT, exist_ok=True)
    texts_file = os.path.join(tempfile.gettempdir(), "audio-texts.json")
    collect.main(texts_file)
    texts = json.load(open(texts_file, encoding="utf-8"))
    todo = [t for t in texts if not os.path.exists(os.path.join(OUT, t["id"] + ".mp3"))]
    if LIMIT:
        todo = todo[:LIMIT]
    print(f"{len(texts)} texts, {len(todo)} to synthesise with {VOICE}", flush=True)
    if todo:
        from phoonnx.model_manager import TTSModelManager
        m = TTSModelManager(); m.load(); m.merge_default_voices()
        print("Hebrew voices:", [k for k in m.voices if k.startswith("phonikud") or "he" in k.lower()][:40], flush=True)
        voice = m.voices[VOICE].load()
        t0 = time.time()
        for n, t in enumerate(todo):
            wav = os.path.join(tempfile.gettempdir(), "clip.wav")
            try:
                with wave.open(wav, "wb") as w:
                    voice.synthesize_wav(t["text"], w)
            except Exception as e:  # one bad text must not stop the run
                print("FAILED", t["id"], t["text"][:60], e, flush=True)
                continue
            # Mono MP3 at 40 kb/s, with a short fade so clips do not click, and the gaps trimmed.
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, "-af",
                            "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,apad=pad_dur=0.12,afade=t=in:d=0.02",
                            "-ac", "1", "-ar", "22050", "-b:a", "40k", os.path.join(OUT, t["id"] + ".mp3")], check=True)
            if n % 100 == 0:
                print(f"{n}/{len(todo)} {time.time() - t0:.0f}s {t['text'][:40]}", flush=True)
    have = {t["id"] for t in texts if os.path.exists(os.path.join(OUT, t["id"] + ".mp3"))}
    # Clips whose text is gone from the course are removed.
    for f in os.listdir(OUT):
        if f.endswith(".mp3") and f[:-4] not in have:
            os.remove(os.path.join(OUT, f))
    json.dump({
        "voice": "Phonikud TTS, voice “Shaul” (VITS)",
        "license": "Generated with the Phonikud text-to-speech models (thewh1teagle/phonikud-tts-checkpoints on Hugging Face, non-commercial licence; ONNX export OpenVoiceOS-Model-Exports/vits-he_il-shaul-phonikud). For free, non-commercial study use.",
        "ids": sorted(have),
    }, open(INDEX, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("index:", len(have), "clips")


if __name__ == "__main__":
    main()
