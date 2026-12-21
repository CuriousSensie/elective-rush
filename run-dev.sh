#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

python_bin="${RUSH_PYTHON:-.venv/bin/python}"
api_port="${RUSH_API_PORT:-8000}"
web_port="${RUSH_WEB_PORT:-3000}"

if [[ ! -x "$python_bin" || ! -x web/node_modules/.bin/next ]]; then
  printf '%s\n' 'Run uv sync --python 3.15 and npm --prefix web ci first.' >&2
  exit 1
fi

export RUSH_API_URL="http://127.0.0.1:$api_port"
export NEXT_TELEMETRY_DISABLED=1
"$python_bin" -m uvicorn elective_rush.api:app --host 127.0.0.1 --port "$api_port" &
api_pid=$!
web_pid=
cleanup() {
  if [[ -n "$web_pid" ]]; then kill "$web_pid" 2>/dev/null || true; fi
  kill "$api_pid" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for _ in {1..30}; do
  kill -0 "$api_pid" 2>/dev/null || { wait "$api_pid"; exit 1; }
  if curl -fsS "${RUSH_API_URL}/api/health" >/dev/null 2>&1; then break; fi
  sleep .2
done
curl -fsS "${RUSH_API_URL}/api/health" >/dev/null
(cd web && exec ./node_modules/.bin/next dev --hostname 127.0.0.1 --port "$web_port") &
web_pid=$!
wait -n "$api_pid" "$web_pid"
