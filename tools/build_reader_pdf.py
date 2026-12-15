#!/usr/bin/env python3
"""Build pdf/ivrit-reader.pdf: every reading, story and dialogue in course order, with glossary,
questions and translation. Usage: python3 tools/build_reader_pdf.py /path/to/FrankRuhlLibre.ttf
Needs google-chrome (headless) for HTML -> PDF."""
import json, sys, os, re, html, subprocess, tempfile, random
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
font = os.path.abspath(sys.argv[1])
course = json.load(open(f"{ROOT}/lessons/course.json"))
e = html.escape
def md(s): s = e(s); s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s); return re.sub(r"\*(.+?)\*", r"<i>\1</i>", s)
parts, toc = [], []
for u in course["units"]:
    for l in u["lessons"]:
        if not l.get("file"): continue
        L = json.load(open(f"{ROOT}/lessons/{l['file']}"))
        blocks = [b for b in L["blocks"] if b["type"] in ("reading", "dialogue")]
        if not blocks: continue
        lvl = u["label"].split(" ")[0]
        aid = f"p{len(toc)}"; toc.append((lvl, l["title"], L.get("he", ""), aid))
        out = [f'<section class="piece" id="{aid}"><div class="lvl">{e(u["label"])}</div><h2><span class="he">{e(L.get("he",""))}</span> <span class="en">{e(l["title"])}</span></h2>']
        for b in blocks:
            if b["type"] == "reading":
                if b.get("title"): out.append(f'<h3 class="he">{e(b["title"])}</h3>')
                out.append("".join(f'<p class="he txt">{e(p)}</p>' for p in b["text"].split("\n") if p.strip()))
            else:
                if b.get("setting"): out.append(f'<p class="setting">{md(b["setting"])}</p>')
                out.append('<table class="dl">' + "".join(f'<tr><td class="who he">{e(x["who"])}</td><td class="he txt">{e(x["he"])}</td></tr>' for x in b["lines"]) + "</table>")
            if b.get("gloss"):
                g = list(b["gloss"].items())
                out.append('<h4>Words</h4><table class="gl">' + "".join(f'<tr><td class="he">{e(k)}</td><td>{e(v)}</td></tr>' for k, v in g) + "</table>")
            if b.get("questions"):
                out.append("<h4>Questions</h4><ol class=q>" + "".join(f'<li>{md(q["prompt"])}<br><span class=opts>{" · ".join(e(o) for o in random.Random(q["prompt"]).sample(q["options"], len(q["options"])))}</span></li>' for q in b["questions"]) + "</ol>")
            en = b.get("en") or "\n".join(f'{x["who"]}: {x["en"]}' for x in b.get("lines", []))
            if en: out.append('<h4>Translation</h4>' + "".join(f'<p class="tr">{e(p)}</p>' for p in en.split("\n") if p.strip()))
            if b.get("questions"):
                out.append('<p class="ans">Answers: ' + "; ".join(f"{i+1}. {e(q['answer'])}" for i, q in enumerate(b["questions"])) + "</p>")
        out.append("</section>"); parts.append("".join(out))
tochtml = "".join(f'<li><a href="#{a}"><span class=lv>{e(lv)}</span> {e(t)} <span class="he">{e(h)}</span></a></li>' for lv, t, h, a in toc)
doc = f"""<!doctype html><html><head><meta charset=utf-8><style>
@font-face{{font-family:FRL;src:url('file://{font}');font-weight:300 900}}
@page{{size:A4;margin:16mm 16mm 18mm}}
body{{font-family:FRL,serif;font-size:11pt;color:#1b2a3a;line-height:1.45}}
.he{{direction:rtl;unicode-bidi:isolate}}
h1{{font-size:30pt;margin:0 0 4mm}} .cover{{height:250mm;display:flex;flex-direction:column;justify-content:center;border-bottom:3px double #b08a3e}}
.piece{{break-before:page}} .lvl{{color:#a0522d;font-size:9pt;letter-spacing:.08em;text-transform:uppercase}}
h2{{margin:1mm 0 4mm;font-size:17pt;display:flex;justify-content:space-between;gap:8mm;border-bottom:1px solid #b08a3e;padding-bottom:2mm}}
h2 .he{{font-size:20pt}} h3{{font-size:15pt;text-align:right}} h4{{margin:5mm 0 1mm;font-size:10pt;color:#a0522d;text-transform:uppercase;letter-spacing:.06em}}
p.txt{{font-size:15pt;line-height:1.9;text-align:justify;text-align-last:right;margin:0 0 3mm}}
.setting{{font-style:italic;color:#555}} table{{border-collapse:collapse;width:100%}}
table.dl td{{vertical-align:top;padding:1.2mm 2mm;border-bottom:1px solid #eee}} table.dl .who{{width:22mm;color:#a0522d;font-weight:600;text-align:right}}
table.dl td.txt{{font-size:14pt;text-align:right}} table.dl{{direction:rtl}}
table.gl{{columns:2;font-size:10pt}} table.gl td{{padding:.6mm 2mm;border-bottom:1px dotted #ddd}} table.gl td.he{{font-size:12.5pt;text-align:right;width:40%}}
.q{{font-size:10.5pt}} .opts{{color:#666}} .tr{{font-size:10pt;color:#333;margin:0 0 2mm}} .ans{{font-size:9pt;color:#777;transform:rotate(180deg);text-align:right}}
.toc li{{list-style:none;font-size:10.5pt;margin:.6mm 0}} .toc a{{color:inherit;text-decoration:none}} .lv{{display:inline-block;width:22mm;color:#a0522d;font-size:9pt}}
</style></head><body>
<div class=cover><div class="he" style="font-size:42pt">עִבְרִית</div><h1>The Ivrit Reader</h1><p>Every reading, story and dialogue from the course, from A1 to C1: the pointed text, a word list, comprehension questions and an English translation. Answers are printed upside down. Course: devja0717.github.io/ivrit</p></div>
<section class=piece><h2><span class=en>Contents</span></h2><ul class=toc>{tochtml}</ul></section>
{''.join(parts)}</body></html>"""
with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False) as f: f.write(doc); tmp = f.name
os.makedirs(f"{ROOT}/pdf", exist_ok=True)
subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={ROOT}/pdf/ivrit-reader.pdf", f"file://{tmp}"], check=True, capture_output=True)
print(len(toc), "pieces")
