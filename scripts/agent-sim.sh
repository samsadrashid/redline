#!/bin/sh
# Simulates an AI agent rewriting a doc several times (for testing change highlights).
# Usage: scripts/agent-sim.sh path/to/doc.md [rounds] [delay]
f="$1"; n="${2:-4}"; d="${3:-3}"
i=1
while [ "$i" -le "$n" ]; do
  sleep "$d"
  case $((i % 4)) in
    1) printf '\n## Round %s addendum\n\nThe agent appended a new section in round %s.\n' "$i" "$i" >> "$f" ;;
    2) perl -0pi -e 's/(## [^\n]+\n\n)([^\n]+)/$1Edited by the agent in round '"$i"'. $2/' "$f" ;;
    3) perl -0pi -e 's/\n- [^\n]*\n/\n/' "$f" ;;
    0) perl -0pi -e 's/the/THE/' "$f" ;;
  esac
  echo "round $i written"
  i=$((i + 1))
done
