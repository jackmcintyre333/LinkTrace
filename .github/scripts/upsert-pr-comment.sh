#!/usr/bin/env bash
# Create or update a single PR comment identified by a hidden marker, so each
# PR has one preview comment that is edited in place instead of piling up.
#
#   upsert-pr-comment.sh <pr-number> <marker> <body-file>
#
# Needs GH_TOKEN (pull-requests: write) and GITHUB_REPOSITORY.

set -euo pipefail

pr=$1
marker=$2
body_file=$3

body="$(printf '%s\n\n' "$marker"; cat "$body_file")"

# Only our own comment: anyone can post a comment that starts with the
# marker, and the bot would otherwise edit theirs instead of its own.
comment_id=$(gh api --paginate "repos/${GITHUB_REPOSITORY}/issues/${pr}/comments" \
  --jq ".[] | select(.user.login == \"github-actions[bot]\" and .user.type == \"Bot\")
            | select(.body | startswith(\"${marker}\")) | .id" | head -n1)

if [[ -n "$comment_id" ]]; then
  gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/comments/${comment_id}" -f body="$body" >/dev/null
else
  gh api -X POST "repos/${GITHUB_REPOSITORY}/issues/${pr}/comments" -f body="$body" >/dev/null
fi
