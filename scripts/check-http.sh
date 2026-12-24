#!/usr/bin/env bash
# Check a running server: health, page, security policy, and every script, style and model.
#   bash scripts/check-http.sh http://localhost:8080 [curl options…]
set -euo pipefail
base="${1:?usage: check-http.sh <url> [curl options]}"; shift
get() { curl -sSf -m 20 "$@"; }

for _ in $(seq 20); do curl -sf -m 2 "$@" -o /dev/null "$base/healthz" && break; sleep 0.5; done
get "$@" "$base/healthz" | grep -qx ok

page="$(get "$@" "$base/")"
grep -q 'id="root"' <<<"$page"
get "$@" -o /dev/null -D - "$base/" | grep -qi '^content-security-policy:'

# One line per file: its path, then its size if the manifest gives one.
files="$(grep -oE 'assets/[^"]+' <<<"$page"; get "$@" "$base/assets/manifest.json" | node -e '
  const { assets } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  for (const a of Object.values(assets)) console.log(`assets/${a.file} ${a.bytes}`);')"

# Four at a time. xargs fails if any of them does.
xargs -P 4 -L 1 bash -c '
  base=$1; n=$2; shift 2; opts=("${@:1:n}"); shift "$n"; file=$1; bytes=${2:-}
  size=$(curl -sSf -m 20 ${opts[@]+"${opts[@]}"} -o /dev/null -w "%{size_download}" "$base/$file") || { echo "FAIL $file"; exit 1; }
  [ -z "$bytes" ] || [ "$size" = "$bytes" ] || { echo "FAIL $file: $size bytes, the manifest says $bytes"; exit 1; }
  echo "ok   $file ($size bytes)"
' _ "$base" "$#" "$@" <<<"$files"
echo "ok   $base"
