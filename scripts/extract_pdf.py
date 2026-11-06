"""Extract per-page text and the outline (bookmarks) from a PDF into JSON. Usage: extract_pdf.py <input.pdf> <output.json>"""
import json
import sys

import pypdf

reader = pypdf.PdfReader(sys.argv[1])
pages = [{"page": i + 1, "text": page.extract_text() or ""} for i, page in enumerate(reader.pages)]


def flatten(items, depth=0):
    for item in items:
        if isinstance(item, list):
            yield from flatten(item, depth + 1)
        else:
            try:
                yield {"depth": depth, "title": str(item.title).strip(), "page": reader.get_destination_page_number(item) + 1}
            except Exception:
                continue


try:
    outline = list(flatten(reader.outline))
except Exception:
    outline = []

with open(sys.argv[2], "w", encoding="utf-8") as out:
    json.dump({"pages": pages, "outline": outline}, out, ensure_ascii=False)
print(f"{sys.argv[1]}: {len(pages)} pages, {len(outline)} outline entries")
