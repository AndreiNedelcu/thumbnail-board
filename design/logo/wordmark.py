"""Writes wordmark.svg: "Thumbnail Board" set like "Reel Studio" (Geist 500, -0.045em, the second word in grey), as outlines.
Run: python design/logo/wordmark.py   (needs fontTools and the Geist font installed on this Mac)"""
import os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

here = os.path.dirname(os.path.abspath(__file__))
f = instantiateVariableFont(TTFont(os.path.expanduser('~/Library/Fonts/Geist[wght].ttf')), {'wght': 500})
em, glyphs, cmap, hmtx = f['head'].unitsPerEm, f.getGlyphSet(), f.getBestCmap(), f['hmtx']
kern = {}
for t in f['GPOS'].table.LookupList.Lookup if 'GPOS' in f else []:
    for s in t.SubTable:
        s = getattr(s, 'ExtSubTable', s)
        if s.LookupType == 2 and s.Format == 2:
            for a in s.Coverage.glyphs: kern.setdefault(a, []).append(s)
def pair(a, b):
    for s in kern.get(a, []):
        v = s.Class1Record[s.ClassDef1.classDefs.get(a, 0)].Class2Record[s.ClassDef2.classDefs.get(b, 0)].Value1
        if v and getattr(v, 'XAdvance', 0): return v.XAdvance
    return 0
x, out = 0, []
for word, ink in (('Thumbnail', '#f7f8f8'), (' Board', '#8a8f98')):
    d = ''
    for n, c in enumerate(word):
        g = cmap[ord(c)]; pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.0f}'); glyphs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0))); d += pen.getCommands()
        x += hmtx[g][0] - .045 * em + (pair(g, cmap[ord(word[n + 1])]) if n + 1 < len(word) else 0)
    out.append(f'<path fill="{ink}" d="{d}"/>')
top = f['OS/2'].sCapHeight + 40
open(f'{here}/wordmark.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -{top} {x:.0f} {top + 20}">{"".join(out)}</svg>\n')
print(f'{x:.0f} x {top + 20}', os.path.getsize(f'{here}/wordmark.svg'))
