#!/usr/bin/env bash
set -euo pipefail
# Never race a deployment or Docker retention; do not undo a clean intentional stop.
exec 9>/opt/imenu-migration/ops/application-build.lock
flock -n 9 || exit 0
state=$(docker inspect --format '{{.State.Status}} {{.State.ExitCode}}' imenu-stage-proxy)
read -r status code <<< "$state"
if [[ "$status" == exited && "$code" != 0 ]]; then
  echo "Recovering imenu-stage-proxy after exit $code"
  docker start imenu-stage-proxy
fi
