#!/usr/bin/env bash
# Tests the extension in a real VS Code with its own settings, against a throwaway Crescode.
# Needs VS Code, Docker, xvfb, and the Crescode sources (CRESCODE_DIR, by default ../crescode).
set -euo pipefail
cd "$(dirname "$0")/.."
crescode=$(realpath "${CRESCODE_DIR:-../crescode}")
export CRESCODE_PORT=8092 CRESCODE_URL=http://127.0.0.1:8092
compose() { docker compose -p crescode-vscode-test --project-directory "$crescode" "$@"; }
temp=$(mktemp -d)
cleanup() { compose down -v --rmi local >/dev/null 2>&1 || true; rm -rf "$temp"; }
trap cleanup EXIT

cp -r test/workspace "$temp/workspace"
compose up -d --build --wait >/dev/null 2>&1
for locale in ${LOCALES:-en}; do
  timeout 90 xvfb-run -a -s '-screen 0 1280x800x24' "${VSCODE:-/usr/share/code/code}" "$temp/workspace" \
    --extensionDevelopmentPath="$PWD" --extensionTestsPath="$PWD/test/integration" \
    --user-data-dir="$temp/user-$locale" --extensions-dir="${EXTENSIONS:-$temp/extensions}" --locale="$locale" \
    --disable-workspace-trust --skip-welcome --skip-release-notes --disable-updates --disable-telemetry \
    --disable-gpu --no-sandbox >"$temp/log" 2>&1 || { cat "$temp/log"; exit 1; }
  grep 'INTEGRATION PASSED' "$temp/log"
done
