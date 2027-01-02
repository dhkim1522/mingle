#!/usr/bin/env bash
# Starts this container's own Docker, waits until runners.sh has registered the runner, then takes jobs.
set -euo pipefail

rm -f /var/run/docker.pid /run/docker/containerd/containerd.pid
dockerd > /var/log/dockerd.log 2>&1 &
for _ in $(seq 60); do
  docker info > /dev/null 2>&1 && break
  sleep 1
done
docker info > /dev/null

# Without a registration, a command can be run in the same environment to try it.
if [ $# -gt 0 ]; then exec sudo --user runner --set-home --preserve-env=CI "$@"; fi

cd /opt/runner
until [ -f .runner ]; do sleep 1; done
exec sudo --user runner --set-home ./run.sh
