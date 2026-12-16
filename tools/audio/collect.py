"""Collect every Hebrew text the app can read aloud, keyed the way app.js looks it up.

Key = first 12 hex digits of SHA-1 over the text after NFC normalisation and trimming
(app.js computes the same with crypto.subtle). Writes a JSON list of {id, text, kind}.
"""
import glob, hashlib, json, os, re, sys, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HEB = re.compile(r"[֐-׿]")


def key(text):
    t = unicodedata.normalize("NFC", text.strip())
    return hashlib.sha1(t.encode("utf-8")).hexdigest()[:12]


def clean(text):
    # Reading and dialogue text may carry light markdown; the voice should not see it.
    t = re.sub(r"[*_`#]", "", text)
    return unicodedata.normalize("NFC", t.strip())


def main(out):
    items = {}

    def add(text, kind, raw=None):
        if not text or not HEB.search(text):
            return
        k = key(raw if raw is not None else text)
        if k not in items:
            items[k] = {"id": k, "text": clean(text), "kind": kind}

    lex = json.load(open(os.path.join(ROOT, "data/lexicon/core.json"), encoding="utf-8"))["entries"]
    for e in lex:
        add(e.get("lemma"), "word")

    abc = json.load(open(os.path.join(ROOT, "data/grammar/alefbet.json"), encoding="utf-8"))
    for l in abc.get("letters", []):
        add(l.get("name"), "letter")

    for f in sorted(glob.glob(os.path.join(ROOT, "lessons/*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        if not isinstance(d, dict):
            continue
        for b in d.get("blocks", []):
            t = b.get("type")
            if t == "dialogue":
                for l in b.get("lines", []):
                    add(l.get("he"), "line")
            elif t == "examples":
                for x in b.get("items", []) or []:
                    if isinstance(x, dict):
                        add(x.get("he"), "example")
            elif t == "reading":
                # One clip per paragraph, as the reading player plays them in turn.
                for p in re.split(r"\n\s*\n", b.get("text", "")):
                    add(p, "paragraph")
        for p in d.get("practice", []):
            if p.get("gen") == "dictation":
                for q in p.get("items", []):
                    add(q.get("he"), "dictation")
    json.dump(sorted(items.values(), key=lambda x: x["id"]), open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    kinds = {}
    for v in items.values():
        kinds[v["kind"]] = kinds.get(v["kind"], 0) + 1
    print(len(items), "texts", kinds, "chars", sum(len(v["text"]) for v in items.values()))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/audio-texts.json")
