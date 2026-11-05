"""Extract per-page text from a PDF into JSON. Usage: extract_pdf.py <input.pdf> <output.json>"""
import json
import sys

import pypdf

reader = pypdf.PdfReader(sys.argv[1])
pages = [{"page": i + 1, "text": page.extract_text() or ""} for i, page in enumerate(reader.pages)]
with open(sys.argv[2], "w", encoding="utf-8") as out:
    json.dump({"pages": pages}, out, ensure_ascii=False)
print(f"{sys.argv[1]}: {len(pages)} pages")
