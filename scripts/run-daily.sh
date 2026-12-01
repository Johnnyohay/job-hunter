#!/bin/bash
# Runs the daily job search through Claude Code (your subscription; no API key). Called by launchd several
# times a day: the first run that gets through does the work, later ones exit. A run interrupted by sleep or
# a dropped network resumes from the last finished step instead of starting over.
#   1. npm run fetch      new positions -> .state/triage.json (code; drops jobs needing citizenship/clearance)
#   2. claude /triage     quick screen -> .state/triage-results.json, then npm run shortlist -> candidates.json
#   3. claude /daily      full review, hiring managers, materials, npm run record
cd "$(dirname "$0")/.." || exit 1
mkdir -p logs
log="logs/daily-$(date +%F).log"
today="$(date +%F)"
fresh() { [[ -f "$1" ]] && grep -q "\"date\": \"$today\"" .state/run.json 2>/dev/null; }

if fresh .state/results.recorded.json; then
  echo "=== $(date) today's run is already recorded; nothing to do" >> "$log"
  exit 0
fi
# One run at a time: a retry that fires while a long run is still going leaves it alone.
lock=".state.lock"
if ! mkdir "$lock" 2>/dev/null; then
  if [[ -n "$(find "$lock" -maxdepth 0 -mmin -180 2>/dev/null)" ]]; then
    echo "=== $(date) a run is already in progress; skipping" >> "$log"; exit 0
  fi
  rm -rf "$lock"; mkdir "$lock"   # stale lock from a run that died
fi
trap 'rm -rf "$lock"' EXIT

# A long-lived token from `claude setup-token`, if saved in .env, so the run survives sign-in expiry.
token="$(grep -E '^CLAUDE_CODE_OAUTH_TOKEN=' .env 2>/dev/null | cut -d= -f2-)"
[[ -n "$token" ]] && export CLAUDE_CODE_OAUTH_TOKEN="$token"

claude_run() {
  # Permissions are passed here (not only in .claude/settings.json) so an unattended run never waits for approval.
  claude -p "$1" --permission-mode acceptEdits \
    --allowedTools "Bash(npm run fetch:*)" "Bash(npm run shortlist:*)" "Bash(npm run record:*)" "Read" "Edit(./.state/**)" "WebSearch" \
    --disallowedTools "WebFetch(domain:linkedin.com)" "WebFetch(domain:www.linkedin.com)"
}

{
  echo "=== $(date)"
  # launchd may start this in a brief wake from sleep; keep the Mac awake until the run ends.
  caffeinate -is -w $$ &
  # Wait up to 15 minutes for the network after waking: Google (the bridge) and the Claude API both.
  for _ in $(seq 90); do
    curl -so /dev/null -m 10 https://script.google.com && curl -so /dev/null -m 10 https://api.anthropic.com && break
    sleep 10
  done

  if ! [[ -f .state/run.json ]] || ! grep -q "\"date\": \"$today\"" .state/run.json; then
    echo "--- step 1: fetch"
    npm run --silent fetch || { echo "fetch failed; a later retry will try again"; exit 1; }
  fi
  if ! fresh .state/candidates.json; then
    echo "--- step 2: quick screen"
    claude_run "/triage"
    fresh .state/candidates.json || { echo "quick screen didn't finish; a later retry will resume here"; exit 1; }
  fi
  echo "--- step 3: full review"
  claude_run "/daily"
  fresh .state/results.recorded.json || { echo "full review didn't finish; a later retry will resume here"; exit 1; }
} >> "$log" 2>&1
