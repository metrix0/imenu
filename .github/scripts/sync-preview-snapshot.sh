set -euo pipefail
MAIN_SHA="$(git rev-parse HEAD)"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
for attempt in 1 2 3 4 5; do
  git fetch origin +refs/heads/main:refs/remotes/origin/main +refs/heads/preview:refs/remotes/origin/preview
  if [ "$(git rev-parse refs/remotes/origin/main)" != "$MAIN_SHA" ]; then
    echo "Main advanced during synchronization; refusing to use an outdated snapshot."
    exit 1
  fi
  PREVIEW_SHA="$(git rev-parse refs/remotes/origin/preview)"
  if git merge-base --is-ancestor "$MAIN_SHA" "$PREVIEW_SHA"; then
    echo "Preview already contains main."
    exit 0
  fi
  if ! git merge-base --is-ancestor "$SNAPSHOT_SHA" "$PREVIEW_SHA"; then
    echo "Snapshot is not an ancestor of preview; refusing to overwrite newer work."
    exit 1
  fi
  if [ "$PREVIEW_SHA" != "$SNAPSHOT_SHA" ]; then
    git checkout -B snapshot-preview "$PREVIEW_SHA"
    git rebase --onto "$MAIN_SHA" "$SNAPSHOT_SHA" snapshot-preview
  else
    git checkout -B snapshot-preview "$MAIN_SHA"
  fi
  if git push origin HEAD:preview --force-with-lease="refs/heads/preview:$PREVIEW_SHA"; then
    exit 0
  fi
  git fetch origin +refs/heads/preview:refs/remotes/origin/preview
  if [ "$(git rev-parse refs/remotes/origin/preview)" = "$PREVIEW_SHA" ]; then
    echo "Push failed without a concurrent preview update."
    exit 1
  fi
  if [ "$attempt" -lt 5 ]; then
    echo "Preview advanced; retrying synchronization ($attempt/5)."
    sleep "$attempt"
  fi
done
echo "Could not synchronize preview after 5 attempts; no unleased overwrite attempted."
exit 1
