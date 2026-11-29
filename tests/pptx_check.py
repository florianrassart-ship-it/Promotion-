"""Ouvre un .pptx avec python-pptx (lecteur indépendant de pptxgenjs) et renvoie le texte de chaque page."""
import json, sys
from pptx import Presentation

prs = Presentation(sys.argv[1])
texts, shapes, charts = [], [], []
for s in prs.slides:
    parts, cs = [], []
    for sh in s.shapes:
        if sh.has_text_frame:
            parts.append(sh.text_frame.text)
        if getattr(sh, "has_table", False) and sh.has_table:
            for row in sh.table.rows:
                for c in row.cells:
                    parts.append(c.text)
        if getattr(sh, "has_chart", False) and sh.has_chart:
            ch = sh.chart
            cs.append({"type": str(ch.chart_type), "series": [{"nom": se.name, "valeurs": list(se.values)} for se in ch.plots[0].series], "categories": [str(c) for c in ch.plots[0].categories]})
    texts.append("\n".join(parts))
    shapes.append(len(s.shapes))
    charts.append(cs)
print(json.dumps({"slides": len(prs.slides), "texts": texts, "shapes": shapes, "charts": charts}, ensure_ascii=False))
