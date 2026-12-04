#!/usr/bin/env bash
# Builds a skills-only ChatGPT plugin archive from the Claude plugin's skills.
# The MCP server is not bundled: in ChatGPT a plugin that declares an MCP server
# becomes "Desktop only", so the wiki MCP is connected separately in ChatGPT.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/dist}"
name="ewk-wiki-chatgpt"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

mkdir -p "$stage/$name" "$out"
out="$(cd "$out" && pwd)"
cp "$root/chatgpt/plugin.json" "$stage/$name/plugin.json"
cp -r "$root/plugins/ewk-wiki/skills" "$stage/$name/skills"

rm -f "$out/$name.zip"
if command -v zip >/dev/null; then
  (cd "$stage/$name" && zip -qr "$out/$name.zip" .)
else
  python3 - "$stage/$name" "$out/$name.zip" <<'PY'
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for base, _, files in os.walk(src):
        for f in files:
            p = os.path.join(base, f)
            z.write(p, os.path.relpath(p, src))
PY
fi
echo "$out/$name.zip"
