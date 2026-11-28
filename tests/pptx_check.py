"""Ouvre un .pptx avec python-pptx (lecteur indépendant de pptxgenjs) et renvoie le texte de chaque page."""
import json, sys
from pptx import Presentation

prs = Presentation(sys.argv[1])
texts, shapes = [], []
for s in prs.slides:
    parts = []
    for sh in s.shapes:
        if sh.has_text_frame:
            parts.append(sh.text_frame.text)
        if getattr(sh, "has_table", False) and sh.has_table:
            for row in sh.table.rows:
                for c in row.cells:
                    parts.append(c.text)
    texts.append("\n".join(parts))
    shapes.append(len(s.shapes))
print(json.dumps({"slides": len(prs.slides), "texts": texts, "shapes": shapes}, ensure_ascii=False))
