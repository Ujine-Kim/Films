#!/usr/bin/env bash
# Deploys a commit on the server and rolls back automatically if the site
# doesn't come up. Each release is kept as a Docker image tagged with its
# commit, so going back doesn't need a rebuild.
#
#   bash scripts/release.sh <commit-sha>   deploy that commit (GitHub Actions does this)
#   bash scripts/release.sh --rollback     go back to the previous release (run by hand over SSH)
#
# State lives in .release/ (git-ignored): `current` and `previous` commit ids.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/armenak-films}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
IMAGE="armenak-films-app"
KEEP_IMAGES=5

cd "$APP_DIR"
STATE_DIR="$APP_DIR/.release"
mkdir -p "$STATE_DIR"

log() { echo "[release] $*"; }

wait_healthy() {
  for _ in $(seq 1 45); do
    if curl -fsS -m 3 -o /dev/null "$HEALTH_URL"; then return 0; fi
    sleep 2
  done
  return 1
}

# Puts the code at commit $1 in place and starts the app from its image
# (built only if this commit has never been built here before).
start_release() {
  local sha="$1"
  git reset --hard -q "$sha" || return 1
  if docker image inspect "$IMAGE:$sha" >/dev/null 2>&1; then
    APP_TAG="$sha" docker compose up -d --no-build app
  else
    APP_TAG="$sha" docker compose up -d --build app
  fi
}

prune_images() {
  local keep
  keep="$(cat "$STATE_DIR/current" "$STATE_DIR/previous" 2>/dev/null || true)"
  docker image ls "$IMAGE" --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | tail -n +$((KEEP_IMAGES + 1)) |
    cut -d'|' -f2 | while read -r tag; do
      if ! grep -qx "$tag" <<<"$keep"; then
        docker image rm "$IMAGE:$tag" >/dev/null 2>&1 || true
      fi
    done
}

# What is live right now. On the very first run there's no record yet,
# so fall back to whatever commit is checked out.
current="$(cat "$STATE_DIR/current" 2>/dev/null || git rev-parse HEAD)"

if [[ "${1:-}" == "--rollback" ]]; then
  target="$(cat "$STATE_DIR/previous" 2>/dev/null || true)"
  if [[ -z "$target" ]]; then log "No previous release recorded"; exit 1; fi
  log "Rolling back from $current to $target"
  if start_release "$target" && wait_healthy; then
    echo "$current" > "$STATE_DIR/previous"   # a second --rollback goes forward again
    echo "$target" > "$STATE_DIR/current"
    log "Rolled back to $target"
    exit 0
  fi
  log "Previous release is not healthy either — check: docker compose logs app"
  exit 1
fi

target="${1:?usage: release.sh <commit-sha> | --rollback}"
log "Deploying $target (live now: $current)"

if start_release "$target" && wait_healthy; then
  if [[ "$current" != "$target" ]]; then
    echo "$current" > "$STATE_DIR/previous"
  fi
  echo "$target" > "$STATE_DIR/current"
  prune_images
  log "Release $target is live"
  exit 0
fi

log "Release $target did not pass the health check ($HEALTH_URL). Last app logs:"
docker compose logs --tail 40 app || true

if [[ "$current" == "$target" ]]; then exit 1; fi
log "Rolling back to $current"
if start_release "$current" && wait_healthy; then
  log "Rolled back to $current — the site is up, the new release was NOT deployed"
else
  log "Rollback is unhealthy too — check the server by hand"
fi
exit 1
