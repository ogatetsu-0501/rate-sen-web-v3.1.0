#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${FIRESTORE_EMULATOR_JAR:?Point to Cloud Firestore emulator v1.22.0 jar}"
: "${CHROME_BIN:?Point to a local Chromium executable}"
test -z "${PYTHONOPTIMIZE:-}"
expected=9b6498b7f62714d67f48f59b3818883cd682dbcd46b9f59511de81c97bb5166c
printf '%s  %s\n' "$expected" "$FIRESTORE_EMULATOR_JAR" | sha256sum --check --status
tmp=$(mktemp -d)
export E2E_SITE_DIR="$tmp/site"
auth_pid=""
db_pid=""
cleanup() {
  code=$?
  trap - EXIT
  if test -n "$auth_pid"; then kill "$auth_pid" 2>/dev/null || true; fi
  if test -n "$db_pid"; then kill "$db_pid" 2>/dev/null || true; fi
  wait 2>/dev/null || true
  if ((code)); then echo "Local emulator diagnostic logs: $tmp"; else rm -rf -- "$tmp"; fi
  exit "$code"
}
trap cleanup EXIT
node scripts/admin-browser-e2e/build.mjs
java -jar "$FIRESTORE_EMULATOR_JAR" --host 127.0.0.1 --port 18089 --project_id demo-beyrate-isolated --single_project_mode true --rules "$PWD/firestore.rules" >"$tmp/firestore.log" 2>&1 &
db_pid=$!
# Use the pinned firebase-tools emulator directly; no CLI telemetry, downloads or credentials.
node -e 'const {AuthEmulator,SingleProjectMode}=require("./node_modules/firebase-tools/lib/emulator/auth/index.js"); const emu=new AuthEmulator({host:"127.0.0.1",port:19099,projectId:"demo-beyrate-isolated",singleProjectMode:SingleProjectMode.ERROR}); emu.start().catch(e=>{console.error(e.message);process.exitCode=1})' >"$tmp/auth.log" 2>&1 &
auth_pid=$!
for _ in $(seq 1 150); do
  kill -0 "$db_pid"
  kill -0 "$auth_pid"
  if grep -q 'Dev App Server is now running' "$tmp/firestore.log" && curl -s --noproxy '*' --max-time 1 -o /dev/null http://127.0.0.1:19099/; then break; fi
  sleep 0.2
done
grep -q 'Dev App Server is now running' "$tmp/firestore.log"
for case in success lost-reply calculation-refused; do
  python -u scripts/admin-browser-e2e/flow.py "$case"
done
