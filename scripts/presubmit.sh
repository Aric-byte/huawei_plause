#!/usr/bin/env bash
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

failures=0

pass() { printf 'PASSED: %s\n' "$1"; }
fail() { printf 'FAILED: %s\n' "$1"; failures=$((failures + 1)); }
section() { printf '\n===== %s =====\n' "$1"; }

section 'Secrets Guard'

EXCLUDES=(
  --exclude-dir=node_modules
  --exclude-dir=.git
  --exclude-dir=dist
  --exclude-dir=coverage
  --exclude-dir=.auto-deploy
  --exclude-dir=.security
  --exclude-dir=.codeartsdoer
  --exclude=.env
  --exclude=.env.local
  --exclude=package-lock.json
)

PATTERNS=(
  '-----BEGIN (RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----'
  '(hw_access_key|hw_secret_key|access_key_id|secret_access_key)[[:space:]]*[:=][[:space:]]*["'"'"']?[A-Za-z0-9/+]{16,}'
  'MAAS_API_KEY[[:space:]]*=[[:space:]]*[^<$[:space:]"'"'"']{8,}'
  'postgres(ql)?://[^:/[:space:]]+:[^<@$[:space:]]{3,}@'
  '(MAIL_PASS|MAIL_PASSWORD|SMTP_PASSWORD)[[:space:]]*=[[:space:]]*[^<$[:space:]"'"'"']{6,}'
  'REDIS_PASSWORD[[:space:]]*=[[:space:]]*[^<$[:space:]"'"'"']{6,}'
  'sk-[A-Za-z0-9]{20,}'
)

secret_found=0
for pattern in "${PATTERNS[@]}"; do
  matched_files=$(grep -rIilE "${EXCLUDES[@]}" -- "$pattern" "$ROOT" 2>/dev/null || true)
  if [ -n "$matched_files" ]; then
    secret_found=1
    while IFS= read -r file; do
      printf '  suspicious file (content hidden): %s\n' "${file#"$ROOT"/}"
    done <<< "$matched_files"
  fi
done

if [ "$secret_found" -ne 0 ]; then
  fail 'Secrets Guard'
else
  pass 'Secrets Guard'
fi

run_gate() {
  local name="$1"
  shift
  section "$name"
  if "$@"; then
    pass "$name"
  else
    fail "$name"
  fi
}

run_gate 'Server Typecheck' npm run typecheck --workspace @huaweipulse/server
run_gate 'Server Lint' npm run lint --workspace @huaweipulse/server
run_gate 'Server Tests' npm run test --workspace @huaweipulse/server
run_gate 'Web Typecheck' npm run typecheck --workspace @huaweipulse/web
run_gate 'Web Lint' npm run lint --workspace @huaweipulse/web
run_gate 'Web Build' npm run build --workspace @huaweipulse/web

section 'Gate Summary'
if [ "$failures" -ne 0 ]; then
  printf '%s gate(s) FAILED\n' "$failures"
  exit 1
fi

printf 'ALL GATES PASSED\n'
exit 0