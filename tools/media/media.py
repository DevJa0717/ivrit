"""Find and fetch Wikimedia Commons media for the course (run by .github/workflows/media.yml).

  candidates  search Commons for each line of tools/media/queries.txt (photos) and
              tools/media/video-queries.txt (videos); write tools/media/out/*.json and
              numbered contact sheets of the photos, for choosing by eye.
  photos      fetch the photos chosen in tools/media/photos.json, crop to 16:9, 1200 px wide;
              write img/<file>, img/manifest.json and img/CREDITS.md.
  transcribe  transcribe the Commons videos in tools/media/videos-pick.json with a Hebrew
              Whisper model; write tools/media/out/cues/<id>.json (timed Hebrew lines).

Only freely licensed files are kept: CC0, public domain, CC BY, CC BY-SA.
"""
import io, json, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, "tools", "media")
OUT = os.path.join(HERE, "out")
UA = {"User-Agent": "HebrewCourseMediaFetcher/1.0 (free educational course; GitHub Actions)"}
OK_LICENCE = re.compile(r"^(CC0|Public domain|PD|CC BY(-SA)? \d\.\d)", re.I)


def get(url, tries=12):
    for k in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120).read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                time.sleep(int(e.headers.get("retry-after") or 10) + 2 * k)
                continue
            raise
    raise RuntimeError("gave up on " + url)


def api(**p):
    p.update(format="json", formatversion=2)
    return json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(p)))


def strip_html(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()


def info(pages, width=None):
    out = []
    for p in pages:
        if "imageinfo" not in p:
            continue
        ii = p["imageinfo"][0]
        m = ii.get("extmetadata", {})
        lic = strip_html(m.get("LicenseShortName", {}).get("value"))
        if not OK_LICENCE.match(lic):
            continue
        out.append({
            "title": p["title"], "w": ii["width"], "h": ii["height"], "mime": ii.get("mime"),
            "duration": ii.get("duration"), "license": lic,
            "license_url": m.get("LicenseUrl", {}).get("value", ""),
            "artist": strip_html(m.get("Artist", {}).get("value"))[:120],
            "desc": strip_html(m.get("ImageDescription", {}).get("value"))[:200],
            "url": ii["url"], "thumb": ii.get("thumburl"), "page": ii["descriptionurl"],
        })
    return out


def search(q, filetype, limit, width=None):
    p = dict(action="query", generator="search", gsrsearch=f"{q} filetype:{filetype}", gsrnamespace=6, gsrlimit=limit,
             prop="imageinfo", iiprop="url|size|mime|extmetadata", iiextmetadatafilter="LicenseShortName|LicenseUrl|Artist|ImageDescription")
    if width:
        p["iiurlwidth"] = width
    r = api(**p)
    pages = sorted(r.get("query", {}).get("pages", []), key=lambda p: p.get("index", 0))
    return info(pages)


def candidates():
    from PIL import Image, ImageDraw
    os.makedirs(OUT, exist_ok=True)
    photos, seen = [], set()
    for q in open(os.path.join(HERE, "queries.txt"), encoding="utf-8").read().splitlines():
        if not q.strip() or q.startswith("#"):
            continue
        for c in search(q, "bitmap", 14, 360):
            if c["title"] in seen or c["w"] < 1600 or c["w"] < 1.2 * c["h"]:
                continue
            seen.add(c["title"]); c["query"] = q; photos.append(c)
        print(q, len(photos), flush=True)
        time.sleep(1)
    for i, c in enumerate(photos):
        c["n"] = i
    json.dump(photos, open(os.path.join(OUT, "photos.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    # Contact sheets: 4 x 5 numbered thumbnails each.
    tw, th, per = 360, 220, 20
    for s in range(0, len(photos), per):
        sheet = Image.new("RGB", (4 * tw, 5 * th), "white")
        d = ImageDraw.Draw(sheet)
        for j, c in enumerate(photos[s:s + per]):
            try:
                im = Image.open(io.BytesIO(get(c["thumb"]))).convert("RGB")
                im.thumbnail((tw - 6, th - 6))
                x, y = (j % 4) * tw, (j // 4) * th
                sheet.paste(im, (x + 3, y + 3))
                d.rectangle([x + 3, y + 3, x + 50, y + 30], fill="black")
                d.text((x + 8, y + 8), str(c["n"]), fill="yellow")
            except Exception as e:
                print("thumb failed", c["title"], e)
        sheet.save(os.path.join(OUT, f"sheet-{s // per:02d}.jpg"), quality=80)
    vids = []
    vq = os.path.join(HERE, "video-queries.txt")
    if os.path.exists(vq):
        for q in open(vq, encoding="utf-8").read().splitlines():
            if q.strip() and not q.startswith("#"):
                for c in search(q, "video", 40):
                    if c["title"] not in {v["title"] for v in vids}:
                        c["query"] = q; vids.append(c)
        json.dump(vids, open(os.path.join(OUT, "videos.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(len(photos), "photos,", len(vids), "videos")


def photos():
    from PIL import Image
    pick = json.load(open(os.path.join(HERE, "photos.json"), encoding="utf-8"))
    img = os.path.join(ROOT, "img")
    os.makedirs(img, exist_ok=True)
    manifest, rows = [], []
    titles = [p["title"] for p in pick]
    meta, norm = {}, {}
    for i in range(0, len(titles), 40):
        r = api(action="query", titles="|".join(titles[i:i + 40]), prop="imageinfo", iiprop="url|size|mime|extmetadata", iiurlwidth=1600,
                iiextmetadatafilter="LicenseShortName|LicenseUrl|Artist|ImageDescription")
        norm.update({n["from"]: n["to"] for n in r["query"].get("normalized", [])})
        for c in info(r["query"]["pages"]):
            meta[c["title"]] = c
    for p in pick:
        c = meta.get(norm.get(p["title"], p["title"]))
        if not c:
            print("SKIPPED (missing or not a free licence):", p["title"]); continue
        dest = os.path.join(img, p["file"])
        if not os.path.exists(dest):
            im = Image.open(io.BytesIO(get(c["thumb"] or c["url"]))).convert("RGB")
            w, h = im.size
            fy = p.get("focus", 0.5)  # vertical focus 0 (top) .. 1 (bottom)
            if w / h > 16 / 9:
                nw = int(h * 16 / 9); x = int((w - nw) * p.get("focus_x", 0.5)); im = im.crop((x, 0, x + nw, h))
            else:
                nh = int(w * 9 / 16); y = int((h - nh) * fy); im = im.crop((0, y, w, y + nh))
            im = im.resize((1200, 675), Image.LANCZOS)
            im.save(dest, quality=80, optimize=True, progressive=True)
            time.sleep(0.5)
        artist = p.get("artist") or c["artist"] or "unknown"
        manifest.append({"file": p["file"], "caption": p["he"], "caption_en": p["en"], "theme": p.get("theme", ""),
                         "credit": artist, "license": c["license"], "source": c["page"]})
        lic = f"[{c['license']}]({c['license_url']})" if c["license_url"] else c["license"]
        rows.append(f"| {p['file']} | {p['he']} ({p['en']}) | {artist} | {lic} | [{p['title']}]({c['page']}) |")
    json.dump({"photos": manifest}, open(os.path.join(img, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(os.path.join(img, "CREDITS.md"), "w", encoding="utf-8").write(
        "# Photo credits\n\nAll photos are from Wikimedia Commons, center-cropped to 16:9 and resized to 1200 px wide for mobile. "
        "Adapted CC BY-SA photos remain under the same license.\n\n| File | Subject | Author | License | Source |\n|---|---|---|---|---|\n"
        + "\n".join(rows) + "\n")
    print(len(manifest), "photos")


def transcribe():
    from faster_whisper import WhisperModel
    pick = json.load(open(os.path.join(HERE, "videos-pick.json"), encoding="utf-8"))
    os.makedirs(os.path.join(OUT, "cues"), exist_ok=True)
    model = WhisperModel(os.environ.get("WHISPER_MODEL", "ivrit-ai/whisper-large-v3-turbo-ct2"), device="cpu", compute_type="int8")
    for v in pick:
        dest = os.path.join(OUT, "cues", v["id"] + ".json")
        if os.path.exists(dest):
            continue
        src = "/tmp/" + v["id"] + os.path.splitext(urllib.parse.urlparse(v["url"]).path)[1]
        open(src, "wb").write(get(v["url"]))
        start, end = v.get("start", 0), v.get("end") or v.get("duration") or 600
        wav = "/tmp/" + v["id"] + ".wav"
        import subprocess
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-ss", str(start), "-t", str(end - start), "-i", src, "-vn", "-ac", "1", "-ar", "16000", wav], check=True)
        import numpy as np, wave
        with wave.open(wav) as w:
            pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
        segs, _ = model.transcribe(pcm, language="he", beam_size=5, vad_filter=True)
        cues = [{"t": round(s.start + start, 2), "d": round(s.end + start, 2), "he": s.text.strip()} for s in segs]
        json.dump({"id": v["id"], "url": v["url"], "cues": cues}, open(dest, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(v["id"], len(cues), "cues", flush=True)


def audiocheck():
    """Round-trip check of the generated audio: transcribe a sample of clips and compare with their text."""
    import random, subprocess, unicodedata, difflib
    import numpy as np
    from faster_whisper import WhisperModel
    sys.path.insert(0, os.path.join(ROOT, "tools", "audio"))
    import collect
    collect.main("/tmp/at.json")
    texts = [t for t in json.load(open("/tmp/at.json", encoding="utf-8")) if os.path.exists(os.path.join(ROOT, "audio", "he", t["id"] + ".mp3"))]
    random.seed(7)
    sample = random.sample([t for t in texts if t["kind"] != "word"], 30) + random.sample([t for t in texts if t["kind"] == "word"], 30)
    model = WhisperModel(os.environ.get("WHISPER_MODEL", "ivrit-ai/whisper-large-v3-turbo-ct2"), device="cpu", compute_type="int8")
    bare = lambda x: re.sub(r"[^\u05d0-\u05ea ]", "", unicodedata.normalize("NFD", x)).strip()
    rows = []
    for t in sample:
        pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", os.path.join(ROOT, "audio", "he", t["id"] + ".mp3"), "-f", "s16le", "-ac", "1", "-ar", "16000", "-"], capture_output=True, check=True).stdout
        a = np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
        heard = " ".join(s.text for s in model.transcribe(a, language="he", beam_size=5)[0]).strip()
        r = difflib.SequenceMatcher(None, bare(t["text"]), bare(heard)).ratio()
        rows.append({"kind": t["kind"], "text": t["text"], "heard": heard, "match": round(r, 2)})
        print(round(r, 2), t["text"][:50], "|", heard[:50], flush=True)
    os.makedirs(OUT, exist_ok=True)
    json.dump({"mean": round(sum(r["match"] for r in rows) / len(rows), 3), "rows": rows}, open(os.path.join(OUT, "audiocheck.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    {"candidates": candidates, "photos": photos, "transcribe": transcribe, "audiocheck": audiocheck}[sys.argv[1]]()
