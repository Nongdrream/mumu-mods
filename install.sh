#!/bin/bash
# Installs the same Claude Code mods Dream uses. For macOS and Linux. Safe to run again.
# Works with the old bash 3.2 that comes with macOS.
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
failed=0

step() {
  local label="$1" out; shift
  if out=$("$@" 2>&1 </dev/null); then echo "ok      $label"
  else echo "FAILED  $label"; echo "$out" | head -5; failed=$((failed + 1)); return 1; fi
}

add() { # add <owner/repo> <marketplace name> <plugin>...
  local repo="$1" market="$2" p; shift 2
  step "marketplace $repo" claude plugin marketplace add "$repo" || return
  for p in "$@"; do step "$p" claude plugin install "$p@$market"; done
}

main() {
  command -v claude >/dev/null || { echo 'Claude Code was not found. Install it and sign in first.'; exit 1; }
  git --version >/dev/null 2>&1 || { echo 'Git was not found. On a Mac, run: xcode-select --install'; exit 1; }
  echo "Claude Code $(claude --version </dev/null)"; echo

  add Nongdrream/mumu-mods mumu-mods prismantis show-your-work deck-under live-file
  if options | claude plugin configure prismantis@mumu-mods --values-stdin >/dev/null 2>&1; then echo 'ok      prismantis look'
  else echo 'FAILED  prismantis look'; failed=$((failed + 1)); fi

  # These come from their own authors, so they keep getting updates.
  add arasovic/claude-code-mods claude-code-mods turn-footer secret-guard
  add pvjbuilds/crab-buddy crab-buddy crab-buddy
  add dev-elph/clickable-paths dev-elph clickable-paths
  add heydamir/unslop heydamir unslop
  add nvk/llm-wiki llm-wiki wiki

  echo
  if [ "$failed" -gt 0 ]; then echo "$failed step(s) failed. Run this again, or send the lines above to Dream."; exit 1; fi
  echo 'All installed. Close Claude Code and open it again.'
}

options() {
  cat <<'JSON'
{
  "theme": "catppuccin-mocha",
  "promptStyle": "wide",
  "replyStyle": "off",
  "tableStyle": "box",
  "codeStyle": "plain",
  "toolOutput": "full",
  "diffStyle": "full",
  "toolStyle": "tree-bold",
  "headingStyle": "banner",
  "tableLayout": "auto",
  "taskStyle": "progress",
  "listMarker": "dash",
  "copyButtonStyle": "inline",
  "bubbleLabels": "large",
  "promptAlign": "left",
  "promptWidth": "fit",
  "clock": "12h",
  "pieStyle": "round",
  "statusMatrix": "summary",
  "testMatrix": "report",
  "benchTable": "color",
  "schemaTable": "full",
  "compareTable": "full",
  "apiTable": "full",
  "kvTable": "full",
  "groupTable": "full",
  "heatTable": "bars",
  "treeTable": "full",
  "pivotTable": "transpose",
  "planStyle": "card",
  "runningDot": "blink",
  "messageNav": "true",
  "unreadPrompts": "true",
  "desktopColors": "match"
}
JSON
}

main
