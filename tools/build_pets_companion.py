#!/usr/bin/env python3
"""Build pdf/ivrit-pets-companion.pdf from the three A2 Pets lessons (vt-pets, vt-pet-commands, dlg-a2-vet).
Usage: python3 tools/build_pets_companion.py /path/to/FrankRuhlLibre.ttf
Needs google-chrome (headless) for HTML -> PDF."""
import json, sys, os, re, html, subprocess, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
font = os.path.abspath(sys.argv[1])
e = html.escape
def md(s): s = e(s); s = re.sub(r"\*\*(.+?)\*\*", r'<b class="he">\1</b>', s); return re.sub(r"\*(.+?)\*", r"<i>\1</i>", s)
def lesson(f): return json.load(open(f"{ROOT}/lessons/{f}"))
P, C, V = lesson("vt-pets.json"), lesson("vt-pet-commands.json"), lesson("dlg-a2-vet.json")
def tables(L): return [b for b in L["blocks"] if b["type"] == "table"]
def tbl(b, cls=""):
    head = "".join(f"<th>{e(h)}</th>" for h in b["head"])
    body = "".join("<tr>" + "".join(f'<td class="{"he" if "**" in c else ""}">{md(c)}</td>' for c in r) + "</tr>" for r in b["rows"])
    return f'<div><h3>{e(b["title"])}</h3><table class="{cls}"><tr>{head}</tr>{body}</table></div>'
ct = tables(C)
dlg = next(b for b in V["blocks"] if b["type"] == "dialogue")
ex = [x for b in C["blocks"] if b["type"] == "examples" for x in b["items"]]
page1 = f"""<section><div class="lvl">Ivrit · A2 · Pets companion</div>
<h1><span class="he">{e(C["he"])}</span><span>Commands for pets</span></h1>
<p class="intro">To a male dog use the first column, to a female dog the second, to two or more dogs the third. Many owners just use the masculine word for every dog: the dog learns the sound.</p>
{tbl(ct[0], "cmd")}
<div class="two">{tbl(ct[1])}{tbl(ct[2])}</div></section>"""
pt = tables(P)
page2 = f"""<section class="pb"><div class="lvl">Ivrit · A2 · Pets companion</div>
<h1><span class="he">{e(P["he"])}</span><span>Pets and pet care</span></h1>
<div class="two">{tbl(pt[0])}{tbl(pt[1])}</div>
<div class="two">{tbl(pt[2])}{tbl(tables(V)[0])}</div></section>"""
lines = "".join(f'<tr><td class="who he">{e(x["who"])}</td><td class="he txt">{e(x["he"])}</td><td class="en">{e(x["en"])}</td></tr>' for x in dlg["lines"])
page3 = f"""<section class="pb"><div class="lvl">Ivrit · A2 · Pets companion</div>
<h1><span class="he">{e(V["he"])}</span><span>At the vet</span></h1>
<p class="intro">{md(dlg["setting"])}</p><table class="dl">{lines}</table>
<h3>Words</h3><div class="gl">{"".join(f'<div><span class="he">{e(k)}</span> {e(v)}</div>' for k, v in dlg["gloss"].items())}</div>
<p class="foot">From the Ivrit course: devja0717.github.io/ivrit · lessons <i>Pets and pet care</i>, <i>Commands for pets</i>, <i>At the vet</i>.</p></section>"""
doc = f"""<!doctype html><html><head><meta charset=utf-8><style>
@font-face{{font-family:FRL;src:url('file://{font}');font-weight:300 900}}
@page{{size:A4;margin:12mm 13mm 13mm}}
body{{font-family:FRL,serif;font-size:9.6pt;color:#1b2a3a;line-height:1.3;margin:0}}
.he{{direction:rtl;unicode-bidi:isolate}} b.he{{font-weight:600}}
.pb{{break-before:page}} .lvl{{color:#a0522d;font-size:8pt;letter-spacing:.08em;text-transform:uppercase}}
h1{{margin:1mm 0 2mm;font-size:17pt;display:flex;justify-content:space-between;border-bottom:2px solid #b08a3e;padding-bottom:1.5mm}}
h1 .he{{font-size:21pt}}
h3{{margin:3mm 0 1mm;font-size:9pt;color:#a0522d;text-transform:uppercase;letter-spacing:.06em}}
.intro{{margin:0 0 1mm;font-style:italic;color:#444}}
table{{border-collapse:collapse;width:100%}} th{{text-align:left;font-size:8pt;color:#777;font-weight:400;border-bottom:1px solid #b08a3e;padding:.6mm 1.5mm}}
td{{padding:.7mm 1.5mm;border-bottom:1px solid #eee;vertical-align:top}} td.he{{font-size:12pt;text-align:right}}
table.cmd td{{font-size:10pt;padding:.4mm 1.5mm}} table.cmd td.he{{font-size:14pt}} table.cmd tr:nth-child(even){{background:#faf6ee}}
.two{{display:grid;grid-template-columns:1fr 1fr;gap:6mm}}
table.dl td.txt{{font-size:12.5pt;width:52%;text-align:right}} table.dl .who{{width:16mm;color:#a0522d;font-size:10pt}} table.dl .en{{color:#444;font-size:9pt}}
.gl{{display:grid;grid-template-columns:repeat(4,1fr);gap:1mm 4mm}} .gl .he{{font-size:12pt;display:inline-block;min-width:16mm;text-align:right;margin-right:2mm}} .foot{{margin-top:5mm;color:#888;font-size:8pt}}
</style></head><body>{page1}{page2}{page3}</body></html>"""
with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False) as f: f.write(doc); tmp = f.name
out = f"{ROOT}/pdf/ivrit-pets-companion.pdf"
chrome = os.environ.get("CHROME", "google-chrome")
subprocess.run([chrome, "--headless", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={out}", f"file://{tmp}"], check=True, capture_output=True)
print(out)
