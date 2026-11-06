#!/usr/bin/env bash
# Downloads the official public documents and extracts their text.
# Output goes to corpus/public/raw/, which is gitignored: we index these documents but do not redistribute them.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RAW="$ROOT/corpus/public/raw"
mkdir -p "$RAW"

node -e '
  const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  for (const d of s.documents) console.log(d.id + " " + d.url);
' "$ROOT/corpus/public/sources.json" | while read -r id url; do
  mkdir -p "$RAW/$id"
  echo "Downloading $id"
  curl -sSL --fail -A "Mozilla/5.0 (copilot-prototype corpus fetch)" -o "$RAW/$id/source.pdf" "$url"
  # Run from outside the download folder, in isolated mode, so nothing in that folder can be imported.
  (cd "$ROOT/scripts" && uv run --quiet --no-project --with pypdf --with fonttools --with cryptography \
    python -I "$ROOT/scripts/extract_pdf.py" "$RAW/$id/source.pdf" "$RAW/$id/pages.json" 2>/dev/null)
done
