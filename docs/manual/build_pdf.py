"""Builds Trevo-Manual.pdf from the chapters in this folder.
Needs: python 'markdown' package, and Chromium via e2e/node_modules/playwright-core.
Run:  python3 docs/manual/build_pdf.py
"""
import glob, html, os, re, subprocess, datetime
import markdown

here = os.path.dirname(os.path.abspath(__file__))
files = sorted(glob.glob(os.path.join(here, "[0-9][0-9]*-*.md")))
try:
    rev = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=here).decode().strip()
except Exception:
    rev = "dev"
today = datetime.date.today().strftime("%-d %B %Y")

md = markdown.Markdown(extensions=["tables", "fenced_code", "toc"], extension_configs={"toc": {"toc_depth": "2-3"}})
toc, body = [], []
for f in files:
    text = open(f, encoding="utf-8").read()
    # links between chapters become in-page links
    text = re.sub(r"\]\((\d\d[a-z]?)-[a-z0-9-]+\.md\)", r"](#ch\1)", text)
    n = os.path.basename(f).split("-")[0]
    md.reset()
    h = md.convert(text)
    title = re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S).group(1)
    h = re.sub(r"<h1[^>]*>", f'<h1 id="ch{n}">', h, count=1)
    toc.append(f'<li><a href="#ch{n}">{title}</a></li>')
    body.append(f'<section class="chapter">{h}</section>')

page = f"""<!doctype html><html><head><meta charset="utf-8"><title>Trevo Restaurant: the manual</title>
<style>
@page {{ size: A4; margin: 18mm 16mm 18mm 16mm; }}
body {{ font: 10.5pt/1.5 -apple-system, "Helvetica Neue", Arial, sans-serif; color:#1f2937; }}
.cover {{ height: 235mm; display:flex; flex-direction:column; justify-content:center; page-break-after:always; }}
.cover h1 {{ font-size: 34pt; color:#065f46; margin:0 0 8px; border:0; }}
.cover p {{ font-size: 13pt; color:#4b5563; margin:4px 0; }}
.toc {{ page-break-after:always; }} .toc li {{ margin:6px 0; font-size:12pt; }} .toc a {{ color:#065f46; text-decoration:none; }}
.chapter {{ page-break-before: always; }}
h1 {{ font-size:22pt; color:#065f46; border-bottom:3px solid #10b981; padding-bottom:6px; margin-top:0; }}
h2 {{ font-size:14.5pt; color:#064e3b; margin-top:22px; page-break-after:avoid; }}
h3 {{ font-size:12pt; color:#047857; page-break-after:avoid; }}
table {{ border-collapse:collapse; width:100%; margin:10px 0; font-size:9.3pt; page-break-inside:auto; }}
tr {{ page-break-inside:avoid; }}
th {{ background:#ecfdf5; color:#064e3b; text-align:left; }}
th,td {{ border:1px solid #d1d5db; padding:4px 7px; vertical-align:top; }}
code {{ background:#f3f4f6; padding:1px 4px; border-radius:3px; font-size:9pt; }}
pre {{ background:#f3f4f6; padding:9px; border-radius:6px; overflow:hidden; white-space:pre-wrap; page-break-inside:avoid; }}
pre code {{ background:none; padding:0; font-size:8.6pt; }}
blockquote {{ border-left:4px solid #10b981; margin:10px 0; padding:2px 12px; background:#f0fdf4; }}
a {{ color:#047857; }}
</style></head><body>
<div class="cover"><h1>Trevo Restaurant</h1><p><b>The manual</b></p>
<p>How it works, what has been done, and what can be done next.</p>
<p>Trevo 3.0.0-beta.1 on Frappe 16 and ERPNext 16</p><p>{today} &middot; version {rev}</p></div>
<div class="toc"><h1 style="border:0">Contents</h1><ul style="list-style:none;padding-left:0">{''.join(toc)}</ul>
<p>Pictures of every screen are in the separate training PDF (<code>docs/training/Trevo-Training.pdf</code>).</p></div>
{''.join(body)}
</body></html>"""

out_html = os.path.join(here, "Trevo-Manual.html")
open(out_html, "w", encoding="utf-8").write(page)

js = f"""
import {{ chromium }} from '{os.path.join(here, "../../e2e/node_modules/playwright-core/index.mjs")}';
const b = await chromium.launch(); const p = await b.newPage();
await p.goto('file://{out_html}');
await p.pdf({{ path: '{os.path.join(here, "Trevo-Manual.pdf")}', format: 'A4', printBackground: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#6b7280">Trevo Restaurant manual &middot; page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: {{ top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }} }});
await b.close();
"""
tmp = os.path.join(here, ".render.mjs")
open(tmp, "w").write(js)
subprocess.check_call(["node", tmp])
os.remove(tmp); os.remove(out_html)
print("wrote", os.path.join(here, "Trevo-Manual.pdf"))
