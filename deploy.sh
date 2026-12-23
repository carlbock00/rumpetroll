#!/bin/bash
# Tests the game, commits everything in this folder and pushes it: a few minutes later it is online
cd "$(dirname "$0")" || exit 1

echo "Testing..."
npm test --silent || { echo "Not deployed: a test failed."; exit 1; }

git add .
git status --short
read -r -p "Commit message (Enter for a default one): " message
git commit -m "${message:-Update game - $(date '+%Y-%m-%d %H:%M')}"
git push origin main && echo "Pushed. The new version is online in a few minutes."
